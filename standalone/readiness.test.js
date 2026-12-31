'use strict';
const {test}=require('node:test');
const {execFileSync}=require('node:child_process');
function check(code) {
  execFileSync('python3',['-IB','-c',"import runpy\np=runpy.run_path('standalone/preflight.py')\n"+code]);
}

test('hardware checks use the wizard port selection and distinguish installed systems',()=>check(`
from pathlib import Path
import tempfile
with tempfile.TemporaryDirectory() as temp:
  root=Path(temp)
  for name in ['wan','lan','wifi','member']:
    (root/name/'device').mkdir(parents=True)
  (root/'wifi'/'wireless').mkdir()
  links=[dict(ifname=n,link_type='ether',addr_info=[]) for n in ['wan','lan','wifi','member','bridge']]
  links[0]['addr_info']=[dict(family='inet',dynamic=True)]
  links[3]['master']='br0'
  ports=runpy.run_path('standalone/wizard.py')['ethernet_ports'](links,root)
  assert set(ports)=={'wan','lan'}
  issues=p['hardware_issues']
  os=dict(ID='ubuntu',VERSION_ID='26.04')
  routes=[dict(dev='wan')]
  assert not issues(os,'x86_64',ports,routes,False)
  links[1]['addr_info']=[dict(family='inet')]
  assert issues(os,'x86_64',ports,routes,False)
  assert not issues(os,'x86_64',ports,routes,True)
  assert issues(os,'arm64',ports,routes,True)
  assert issues(os,'x86_64',{'wan':links[0]},routes,False)
`));

test('soak runs the full interval and fails on restarts, gaps or unhealthy samples',()=>check(`
def trial(changes=False,delay=0,errors=False):
  t=[0]
  def sleep(seconds): t[0]+=seconds+delay
  def read():
    return ['snapshot'] if errors else [], {'api':changes and t[0]>60}, 2**32
  return p['soak'](3,read,lambda:t[0],sleep)
assert trial()==0
assert trial(True)==1
assert trial(delay=21)==1
assert trial(errors=True)==1
`));

test('release comparison rejects changed or absent packaged code and ignores unrelated files',()=>check(`
import tempfile
from pathlib import Path
compare=runpy.run_path('standalone/release.py')['compare']
with tempfile.TemporaryDirectory() as d:
  base=Path(d).resolve()
  source,installed=base/'candidate',base/'installed'
  for tree in (source,installed):
    tree.mkdir()
    (tree/'main.js').write_text('original')
  (installed/'settings.json').write_text('private')
  compare(source,installed)
  for value in ['drift',None]:
    if value: (installed/'main.js').write_text(value)
    else: (installed/'main.js').unlink()
    try: compare(source,installed)
    except SystemExit as err: assert 'main.js' in str(err)
    else: raise AssertionError('drift ignored')
`));

test('upstream review compares vendored router paths separately from Firewalla',()=>check(`
import tempfile,io,contextlib
from pathlib import Path
from unittest.mock import patch
review=runpy.run_path('standalone/release.py')['review']
with tempfile.TemporaryDirectory() as d:
  base=Path(d)
  (base/'firerouter').mkdir()
  (base/'firerouter/network.js').touch()
  (base/'hosts.js').touch()
  for project,expected in [('firewalla','hosts.js'),('firerouter','network.js')]:
    out=io.StringIO()
    with patch('subprocess.check_output',side_effect=[b'a',b'b',b'',b'network.js'+bytes(1)+b'hosts.js'+bytes(1)]) as git,contextlib.redirect_stdout(out):
      review(base,project,d,'a','b')
    assert 'packaged 1' in out.getvalue() and expected in out.getvalue()
    assert all(call.kwargs['env']['GIT_ALLOW_PROTOCOL']=='' for call in git.call_args_list)
`));

test('reboot evidence binds the installer, host, saved trial, network and service health',()=>check(`
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
with TemporaryDirectory() as temp:
    root=Path(temp)
    folder=root/'etc/firewalla'
    def put(path, value='x'):
        path=root/path
        path.parent.mkdir(parents=True,exist_ok=True)
        path.write_text(value)
        return path
    boot=put('proc/sys/kernel/random/boot_id','first')
    host=put('etc/machine-id')
    netplan=put('etc/netplan/default.yaml')
    owner=put(folder/'admin.sha256')
    content='{"dhcp":{"lan":{"gateway":"10.10.0.1"}}}'
    profile=put(folder/'network.json',content)
    installer=put('installer')
    marker=put(folder/'trial-saved','first')
    put(folder/'confirmed',hashlib.sha256(profile.read_bytes()).hexdigest())
    overlay=put('run/netplan/99-firewalla-router.yaml')
    p['record_boot'](root,installer,'clean',profile)
    assert (folder/'boot-test.json').stat().st_mode & 0o077 == 0
    def check(reverted=False, errors=[], restarts='0', bad=None):
        def run(*args):
            if bad and bad in args: return None
            if args[0]=='curl': return '401' if args[-1].endswith('administrators') else '200'
            if args[0]=='systemctl':
                if args[1]=='is-active': return 'active'
                return 'inactive' if 'ActiveState' in args else 'disabled'
            return 'default' if args[0]=='ip' else '-P INPUT ACCEPT'
        return p['verify_boot'](root,installer,reverted,run,lambda:(errors,{'api':('id',restarts)},42))
    def reject(**kwargs):
        try: check(**kwargs)
        except ValueError: return
        raise AssertionError('accepted invalid boot evidence')
    reject()
    boot.write_text('next')
    assert check()=='clean'
    for file in [installer,profile,host,netplan,owner,marker]:
        data=file.read_text()
        file.write_text('changed')
        reject()
        file.write_text(data)
    reject(errors=['snapshot'])
    reject(restarts='1')
    reject(bad='curl')
    for name in ['safeguard-checkpoint','wan-web.enabled']:
        f=put(folder/name)
        reject()
        f.unlink()
    reject(reverted=True)
    marker.rename(folder/'trial-reverted')
    reject()
    put('proc/sys/net/ipv4/ip_forward','0')
    reject(reverted=True)
    for file in [overlay,profile,folder/'confirmed']: file.unlink()
    assert check(True)=='clean'
    for bad in ['UnitFileState','iptables','ip6tables','ip','is-active']:
        reject(reverted=True,bad=bad)
    put(profile,content)
    put(overlay)
    put(folder/'confirmed',hashlib.sha256(profile.read_bytes()).hexdigest())
    p['record_boot'](root,installer,'managed',profile)
    reject()
    boot.write_text('third')
    assert check()=='managed'
    reject(reverted=True)
`));
