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
