'use strict';
const test=require('node:test');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const fs=require('node:fs');

function exercise(body) {
  execFileSync('python3',['-IB','-c',`
import runpy, tempfile, os, json, shutil, subprocess
from pathlib import Path
u=runpy.run_path('standalone/updates.py')
with tempfile.TemporaryDirectory() as tmp:
    root=Path(tmp).resolve()
    app=root/'app'
    source=Path.cwd()
    for name in (*u['FILES'],'scripts/NODE_MODULES_REVISION.gold'):
        (app/name).parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(source/name,app/name)
    (root/'private').mkdir()
    (root/'feed').mkdir()
    key=root/'public.pem'
    def updater(activate=lambda:None):
        return u['Updater'](app,root,key,activate,lambda files,app:None)
    def reject(f):
        try: f()
        except (ValueError,subprocess.CalledProcessError,RuntimeError): return
        raise AssertionError('unexpected success')
    manager=updater()
    manager.save('ready')
    item=app/'api/public/dashboard/local.html'
    before=item.read_bytes()+b'<!-- previous -->'
    blob=u['package'](app,1)
    approved=u['digest'](blob)
    item.write_bytes(before)
`+body],{timeout:30000});
}

test('approved package, successful restart, durable rollback and replay prevention',()=>exercise(`
    reject(lambda:manager.stage(blob,'0'*64))
    manager.stage(blob,approved)
    manager.apply()
    assert item.read_bytes()!=before
    manager=updater()
    assert manager.meta['previous']==0 and manager.meta['current']==1
    manager.apply(True)
    assert item.read_bytes()==before and not manager.meta['automatic']
    reject(lambda:manager.stage(blob,approved))
    reject(lambda:manager.apply(True))
`));

test('daily scheduler respects administrator pause, opt-in and health gate',()=>exercise(`
    manager.stage(blob,approved)
    probes=[]
    manager.daily(False,probes.append)
    manager.meta['automatic']=True
    manager.daily(True,probes.append)
    assert not probes and item.read_bytes()==before
    def unhealthy(_): raise RuntimeError('unhealthy')
    reject(lambda:manager.daily(False,unhealthy))
    assert item.read_bytes()==before
    manager.daily(False,probes.append)
    assert probes==[0] and item.read_bytes()!=before and manager.meta['current']==1
`));

test('failed candidate is restored, automation disabled and state kept private',()=>exercise(`
    calls=[]
    def fail_once():
        calls.append(1)
        if len(calls)==1: raise RuntimeError('probe')
    manager=updater(fail_once)
    manager.meta['automatic']=True
    manager.stage(blob,approved)
    reject(manager.apply)
    assert item.read_bytes()==before and len(calls)==2
    state=json.loads((root/'status.json').read_text())
    assert state['result']=='recovered' and not state['automatic']
    assert 'expected' not in state and not manager.pending.exists()
    reject(lambda:manager.stage(blob,approved))
`));

test('power loss leaves a boot checkpoint and manual rollback detects later changes',()=>exercise(`
    def interrupt(): raise KeyboardInterrupt()
    manager=updater(interrupt)
    manager.stage(blob,approved)
    try: manager.apply()
    except KeyboardInterrupt: pass
    assert manager.pending.exists() and item.read_bytes()!=before
    manager=updater()
    manager.recover(True)
    assert not manager.pending.exists() and item.read_bytes()==before
    blob=u['package'](source,2)
    manager.stage(blob,u['digest'](blob))
    manager.apply()
    item.write_bytes(b'newer')
    reject(lambda:manager.apply(True))
    assert item.read_bytes()==b'newer'
`));

test('signed local feed requires trusted signatures and fixed file paths',()=>exercise(`
    secret=root/'private.pem'
    run=u['run']
    run('openssl','genrsa','-out',secret,'2048')
    run('openssl','rsa','-in',secret,'-pubout','-out',key)
    signed=u['package'](source,4,secret)
    manager.feed.write_bytes(signed+b' ')
    reject(manager.scan)
    manager.feed.write_bytes(signed)
    manager.scan()
    assert manager.meta['available']==4
    key.unlink()
    reject(manager.apply)
    manager.queue.write_bytes(blob)
    reject(manager.apply)
    assert item.read_bytes()==before
    bad=json.loads(blob)
    bad['files']['../other']='x'
    wrong=b'\\n'+json.dumps(bad).encode()
    reject(lambda:manager.stage(wrong,u['digest'](wrong)))
    bad['files'].pop('../other')
    bad['pin']='other'
    wrong=b'\\n'+json.dumps(bad).encode()
    reject(lambda:manager.stage(wrong,u['digest'](wrong)))
`));

test('update service is serialized and recovers before worker startup',()=>{
  const unit=fs.readFileSync('standalone/firewalla-update@.service','utf8');
  assert.match(unit,/flock -n \/run\/firewalla-install.lock/);
  assert.match(unit,/ExecStopPost=.*recover/);
  assert.match(fs.readFileSync('standalone/firewalla-update-recover.service','utf8'),/Before=.*firewalla@api.service/);
});

test('only a fresh, unconfigured update service defaults to installing approved packages',()=>exercise(`
    from unittest.mock import patch
    (app/'.firewalla-managed').touch()
    main=u['main']
    manager.state.unlink()  # The shared fixture normally starts with saved preferences.
    with patch.dict(main.__globals__, APP=app, Updater=updater),patch('os.geteuid',return_value=0):
        main('init','clean')
        assert updater().meta['automatic']
        old=updater()
        old.meta['automatic']=False
        old.save('disabled')
        main('init','clean')
        assert not updater().meta['automatic']
        old.state.unlink()
        main('init','managed')
        assert not updater().meta['automatic']
`));
