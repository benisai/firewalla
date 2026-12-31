'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const addr=require('./addressing');
const {plan}=require('../firerouter/core/vlan_lan');
const main={lan:'inside',gateway:'10.10.0.1',network:'10.10.0.0/24',online:true};
const guest={...plan({vid:30,ipv4:{gateway:'10.30.0.1',from:'10.30.0.100',to:'10.30.0.249'}},'outside'),online:true};
const wan={lan:'outside',gateway:'192.168.0.3',network:'192.168.0.3/24',online:true,wanOnly:true};
const mac='02:00:00:00:00:01',other='02:00:00:00:00:02';
const reservation={lan:main.lan,mac,ip:'10.10.0.8'};
const route={lan:main.lan,dst:'10.40.0.0/24',via:'10.10.0.3'};
const edit=(state,kind,item,index=null,existing=[])=>addr.change(state,{revision:state.revision,kind,item,index},
  [main,guest,wan],existing,'10.0.0.103');

test('per-interface DHCP reservation lines match Firewalla and stock DHCP dnsmasq',()=>{
  const first=edit(addr.empty,'reservations',reservation);
  const second=edit(first,'reservations',{lan:guest.lan,mac,ip:'10.30.0.120'});
  assert.equal(addr.hostText(second,main),mac+',tag:inside,10.10.0.8\n');
  assert.equal(addr.hostText(second,guest),mac+',tag:fwv30,10.30.0.120\n');
  assert.equal(addr.hostText(edit(second,'reservations',null,0),main),'');
  if (process.env.TEST_DNSMASQ) execFileSync(process.env.TEST_DNSMASQ,['--test','--conf-file=-'],
    {input:guest.dnsmasq+'dhcp-host='+addr.hostText(second,guest)});
});
test('reject duplicate leases, unusable addresses, WAN scope and malformed hardware IDs',()=>{
  const first=edit(addr.empty,'reservations',reservation);
  for (const patch of [{ip:'10.10.0.9'},{mac:other},{mac:other,ip:'10.10.0.1'},
    {mac:other,ip:'10.10.0.0'},{mac:other,ip:'10.10.0.255'},{mac:other,ip:'10.30.0.4'},
    {mac:'03:00:00:00:00:01',ip:'10.10.0.7'},{lan:'outside',ip:'192.168.0.9'},{lan:'bad'},{cmd:'bad'}])
    assert.throws(()=>edit(first,'reservations',{...reservation,...patch}));
  assert.throws(()=>edit(first,'reservations',null,-1));
});
test('active leases and neighbors protect other owners without deleting lease records',()=>{
  const lease=(expiry,hw)=>expiry+' '+hw+' '+reservation.ip+' phone *';
  assert.ok(addr.occupied(reservation,lease(101,other),[],100));
  assert.ok(addr.occupied(reservation,lease(0,other),[],100));
  assert.ok(!addr.occupied(reservation,lease(99,other),[],100));
  assert.ok(!addr.occupied(reservation,lease(101,mac),[],100));
  assert.ok(addr.occupied(reservation,'',[{dst:reservation.ip,lladdr:other,state:['REACHABLE']}]));
});
test('canonical static routes and host routes require on-link next hops and protect local and SSH paths',()=>{
  const first=edit(addr.empty,'routes',route);
  const host={lan:'outside',dst:'203.0.113.9/32',via:'192.168.0.1'};
  const next=edit(first,'routes',host);
  assert.deepEqual(addr.filterRows(host,wan),[]);
  assert.equal(next.routes.length,2);
  assert.ok(addr.matches(host,{dst:'203.0.113.9',gateway:host.via,dev:'outside',protocol:'197',metric:50}));
  assert.ok(!addr.matches(host,{dst:host.dst,gateway:host.via,dev:'outside',protocol:'static',metric:50}));
  for (const dst of ['0.0.0.0/0','10.0.0.103/32','10.30.0.0/24','192.168.0.0/16','10.40.0.12/32',
    '10.41.0.1/24','127.0.0.0/8','224.0.0.0/8','8.8.8.8','bad','10.10.0.0/24'])
    assert.throws(()=>edit(first,'routes',{...route,dst}));
  for (const via of ['10.10.0.1','10.30.0.2','127.0.0.1','10.10.0.3 dev x'])
    assert.throws(()=>edit(addr.empty,'routes',{...route,via}));
  assert.throws(()=>edit(addr.empty,'routes',route,null,[{dst:'10.40.0.0/16'}]));
  assert.deepEqual(addr.args(route,true),['-4','route','add','unicast',route.dst,'via',route.via,'dev','inside','table','main','preference','50','proto','197']);
  assert.equal(addr.args(route,false)[2],'del');
});
test('downstream routes are restricted to one LAN with policy first and established replies',()=>{
  const r={...route,lan:'fwv30',via:'10.30.0.3'};
  const rows=addr.filterRows(r,guest).map(row=>row.join(' '));
  for (const row of rows) assert.match(row,/-i fwv30 -o fwv30 /);
  assert.equal(rows[0],rows[1].replace('ACCEPT','FIREWALLA_POLICY'));
  assert.match(rows[2],/ESTABLISHED --ctdir REPLY -j ACCEPT$/);
});
test('route transactions undo partial setup and failed deletion in reverse order',()=>{
  const calls=[];
  const ops={route:(r,add)=>calls.push('route '+add),filter:(r,add)=>calls.push('filter '+add)};
  const fail=()=>{throw Error('disk');};
  assert.throws(()=>addr.applyRoute(route,main,true,fail,ops),/disk/);
  assert.deepEqual(calls.splice(0),['route true','filter true','filter false','route false']);
  assert.throws(()=>addr.applyRoute(route,main,false,fail,ops),/disk/);
  assert.deepEqual(calls.splice(0),['filter false','route false','route true','filter true']);
  assert.throws(()=>addr.applyRoute(route,main,true,fail,{...ops,filter:()=>{throw Error('guard');}}),/guard/);
  assert.deepEqual(calls,['route true','route false']);
});

test('reservation reload and persistence failures restore the previous hosts file',()=>{
  const first=edit(addr.empty,'reservations',reservation);
  for (const failure of ['save','signal']) {
    const calls=[];
    assert.throws(()=>addr.commitReservation(first,addr.empty,main,()=>{throw Error('save');},(p,text)=>{
      calls.push(text);
      if (!text && failure==='signal') throw Error('signal');
    }),new RegExp(failure));
    assert.deepEqual(calls,['',addr.hostText(first,main)]);
  }
});
