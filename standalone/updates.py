"""Local Openwalla worker packages. Only the installer can change the updater."""
import base64
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import time

APP = Path('/opt/firewalla')
ROOT = Path('/var/lib/firewalla-updates')
KEY = Path('/etc/firewalla/update-public.pem')
LIMIT = 12 * 1024 * 1024
WORKERS = ['firewalla@'+name for name in ('router','main','monitor','speed','api')]
# Fixed destinations. No archive extraction, hooks, executable installers or routing changes.
FILES = (
    'api/local-server.js','api/routes/dashboard.js','api/public/dashboard/local.html',
    'api/public/dashboard/js/local.js','api/public/dashboard/css/local.css',
    'firerouter/core/standalone.js','firerouter/core/interface_queries.js',
    'firerouter/plugins/interface/link.js','firerouter/sensors/wan_probe.js',
    'standalone/main.js','standalone/sensors.js','standalone/monitor.js','standalone/speed.js',
    'standalone/alerts.js','standalone/system-log.js','standalone/identity.js',
    'standalone/zeek/history.js','standalone/zeek/flows.js','standalone/zeek/fingerprints.js',
    'net2/networkInfo.js','net2/InterfaceView.js','net2/SysManager.js','net2/flowStats.js',
    'sensor/retentionCore.js','sensor/linkRates.js','sensor/detectionCore.js','util/hostNames.js',
)


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def run(*args, data=None, timeout=10):
    return subprocess.run(args, input=data, check=True, timeout=timeout,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(',',':')).encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as f:
        st = os.fstat(fd)
        require(stat.S_ISREG(st.st_mode) and st.st_size <= LIMIT, 'invalid file')
        data = f.read(LIMIT+1)
        require(len(data) <= LIMIT, 'oversize file')
        return data


def write(path, data, mode=0o600):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temp:
        try:
            temp.write(data)
            temp.flush()
            os.fchmod(temp.fileno(), mode)
            os.fsync(temp.fileno())
            os.replace(temp.name, path)
            fd = os.open(path.parent, os.O_DIRECTORY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
        finally:
            Path(temp.name).unlink(missing_ok=True)


def inventory(app):
    result = {}
    for name in FILES:
        path = app/name
        require(path.resolve() == path, 'unexpected worker path')
        result[name] = read(path).decode()
    return result


def pin(app):
    return read(app/'scripts/NODE_MODULES_REVISION.gold').decode().strip()


def package(app, sequence, key=None):
    body = encode(dict(format=1, sequence=sequence, pin=pin(app), files=inventory(app)))
    signature = run('openssl','dgst','-sha256','-sign',key,data=body) if key else b''
    envelope = base64.b64encode(signature)+b'\n'+body
    require(len(envelope)<=LIMIT and 0<sequence<2**53, 'invalid package size or sequence')
    return envelope


def unpack(blob, app, key=None, approved=None):
    signature, body = blob.split(b'\n',1)
    if approved is not None:
        require(digest(blob)==approved, 'SHA-256 mismatch')
    else:
        require(key and signature, 'signature required')
        with tempfile.NamedTemporaryFile() as sig:
            sig.write(base64.b64decode(signature,validate=True))
            sig.flush()
            run('openssl','dgst','-sha256','-verify',key,'-signature',sig.name,data=body)
    obj = json.loads(body)
    require(obj['format']==1 and obj['pin']==pin(app), 'incompatible runtime')
    require(type(obj['sequence']) is int and 0<obj['sequence']<2**53,'invalid release sequence')
    require(set(obj['files'])==set(FILES) and all(isinstance(s,str) for s in obj['files'].values()),
            'unexpected worker files')
    require('id="softwareUpdates"' in obj['files']['api/public/dashboard/local.html'],'missing update controls')
    return obj


def validate(files, app):
    for name in FILES:
        if name.endswith('.js'):
            run(app/'bin/node','--no-addons','--check','-',data=files[name].encode())


def healthy(since):
    # Follow the standalone installer probes. Require a new observation after restart.
    for name in WORKERS+['firewalla-network','firewalla-hardening']:
        require(run('systemctl','is-active',name).strip()==b'active','inactive worker')
    def http(port, route):
        return run('curl','-q','--noproxy','*','--max-time','3','-fsS',f'http://127.0.0.1:{port}/{route}')
    for kind in ('wans','lans'):
        require(json.loads(http(8837,'v1/config/'+kind)),'missing network role')
    snapshot = json.loads(run('redis-cli','--raw','get','firewalla:standalone:network'))
    require(snapshot['platform']=='ubuntu' and snapshot.get('hostRecords') is True and
            since <= snapshot['observedAt'] and abs(time.time()*1000-snapshot['observedAt'])<45000,'stale snapshot')
    require(b'id="softwareUpdates"' in http(8838,'dashboard/'),'dashboard unavailable')
    require(run('curl','-q','--noproxy','*','--max-time','3','-s','-o','/dev/null','-w','%{http_code}',
                'http://127.0.0.1:8838/v1/system/diagnostics')==b'401','login check failed')


def restart():
    since=int(time.time()*1000)
    run('systemctl','restart',*WORKERS,timeout=60)
    deadline=time.monotonic()+45
    while True:
        try:
            healthy(since)
            return
        except (ValueError,KeyError,TypeError,subprocess.SubprocessError):
            if time.monotonic()>=deadline:
                raise
            time.sleep(2)


class Updater:
    def __init__(self, app=APP, root=ROOT, key=KEY, activate=restart, check=validate):
        self.app,self.root,self.key,self.activate,self.check=app,root,key,activate,check
        self.private=root/'private'
        self.state=self.private/'state.json'
        self.pending=self.private/'pending.json'
        self.queue=self.private/'queued.fwu'
        self.feed=root/'feed/latest.fwu'
        self.meta=json.loads(read(self.state)) if self.state.exists() else dict(
            automatic=False,high=0,current=0,previous=None,available=None,result='ready')

    def save(self, result):
        self.meta.update(result=result,checkedAt=int(time.time()*1000))
        write(self.state,encode(self.meta))
        status={k:self.meta[k] for k in ('automatic','current','previous','available','result','checkedAt')}
        status.update(trusted=self.key.is_file(),paused=Path('/etc/firewalla/.no_upgrade_check').exists())
        write(self.root/'status.json',encode(status),0o644)

    def install(self, files):
        require(set(files)==set(FILES),'incomplete worker copy')
        for name in FILES:
            path=self.app/name
            require(path.resolve()==path,'unexpected destination')
            data=files[name].encode()
            if read(path)!=data:
                write(path,data,0o644)

    def recover(self, boot=False):
        if not self.pending.exists():
            return
        journal=json.loads(read(self.pending))
        self.install(journal['files'])
        if not boot:
            self.activate()
        self.meta=journal['meta']
        self.meta.update(automatic=False,available=None)
        self.queue.unlink(missing_ok=True)
        self.save('recovered')
        self.pending.unlink()

    def stage(self, blob, approved=None):
        candidate=unpack(blob,self.app,self.key,approved)
        seq=candidate['sequence']
        require(seq>self.meta['high'] and seq>=(self.meta['available'] or 0),'release already processed')
        self.check(candidate['files'],self.app)
        write(self.queue,blob)
        self.meta.update(available=seq,expected=digest(blob),signed=approved is None,baseline=digest(encode(inventory(self.app))))
        self.save('queued')

    def scan(self):
        if self.feed.exists():
            blob=read(self.feed)
            obj=unpack(blob,self.app,self.key)
            if obj['sequence']>max(self.meta['high'],self.meta['available'] or 0):
                return self.stage(blob)
        self.save('checked')

    def daily(self, paused, probe=healthy):
        if paused:
            self.save('paused')
            return
        self.scan()
        if self.meta['automatic'] and self.meta['available']:
            probe(0)
            self.apply()

    def apply(self, rollback=False):
        old=inventory(self.app)
        if rollback:
            require(self.meta['previous'] is not None and digest(encode(old))==self.meta['installed'],
                    'previous version unavailable or active files changed')
            target=json.loads(read(self.private/self.meta['backup']))
            require(digest(encode(target))==self.meta['backupHash'],'damaged recovery copy')
            seq=self.meta['previous']
        else:
            require(self.meta.get('baseline')==digest(encode(old)),'worker files changed since staging')
            blob=read(self.queue)
            require(digest(blob)==self.meta['expected'],'queued package changed')
            candidate=unpack(blob,self.app,self.key,None if self.meta.get('signed') else self.meta['expected'])
            seq,target=candidate['sequence'],candidate['files']
            require(seq==self.meta['available'] and seq>self.meta['high'],'stale release')
        self.check(target,self.app)
        if target==old and not rollback:
            self.meta.update(high=seq,current=seq,available=None)
            self.queue.unlink()
            self.save('unchanged')
            return
        backup='copy-b' if self.meta.get('backup')=='copy-a' else 'copy-a'
        write(self.private/backup,encode(old))
        require(json.loads(read(self.private/backup))==old,'backup verification failed')
        if not rollback:
            self.meta['high']=seq
        write(self.pending,encode(dict(files=old,meta=self.meta)))
        try:
            self.save('restoring' if rollback else 'installing')
            self.install(target)
            self.activate()
            self.meta.update(current=seq,installed=digest(encode(target)),available=None,
                             previous=None if rollback else self.meta['current'],backup=backup,backupHash=digest(encode(old)))
            if rollback:
                self.meta['automatic']=False
            self.queue.unlink(missing_ok=True)
            self.save('rolled back' if rollback else 'installed')
            self.pending.unlink()
        except Exception:
            self.recover()
            raise


def main(action,*args):
    if action=='publish':
        require(len(args) in (2,3),'expected sequence, destination and optional signing key')
        blob=package(Path(__file__).resolve().parents[1],int(args[0]),args[2] if len(args)==3 else None)
        with open(args[1],'xb') as out:
            out.write(blob)
        print('SHA-256',digest(blob))
        return
    require(os.geteuid()==0 and (APP/'.firewalla-managed').is_file(),'managed installation required')
    u=Updater()
    if action in ('boot','recover'):
        u.recover(action=='boot')
        return
    require(not u.pending.exists(),'unfinished software update')
    if action=='init':
        if args==('clean',) and not u.state.exists():
            u.meta['automatic']=True
        fingerprint=digest(encode(inventory(APP)))
        if u.meta.get('installed') and fingerprint!=u.meta['installed']:
            u.meta.update(automatic=False,previous=None,current=0,available=None)
            u.queue.unlink(missing_ok=True)
        u.meta['installed']=fingerprint
        u.save('ready')
        return
    require(Path('/etc/firewalla/confirmed').is_file() and not Path('/etc/firewalla/safeguard-checkpoint').exists(),
            'complete router setup first')
    try:
        if action=='queue':
            u.stage(read(Path(args[0])),args[1].lower())
        elif action in ('enable','disable'):
            u.meta['automatic']=action=='enable'
            u.save('settings saved')
        elif action=='daily':
            u.daily(Path('/etc/firewalla/.no_upgrade_check').exists())
        elif action=='check':
            u.scan()
        elif action in ('apply','rollback'):
            if action=='apply':
                healthy(0)
            u.apply(action=='rollback')
        else:
            raise ValueError('unknown update action')
        print(u.meta['result'])
    except Exception:
        if u.pending.exists():
            u.save('recovery required')
        elif u.meta['result']!='recovered':
            u.save('failed')
        raise


if __name__=='__main__':
    try:
        main(*sys.argv[1:])
    except Exception as err:
        sys.exit('Software update: '+(str(err) if isinstance(err,ValueError) else type(err).__name__))
