'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {leases,observed}=require('./exposure');

test('FireRouter leases are passive, bounded, deduplicated and expiry-aware',t=>{
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/exposure-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const path=dir+'/upnp.lan0.leases',read=()=>leases('lan0',1000000,dir);
  assert.equal(read().status,'missing');
  assert.equal(leases('../bad',0,dir).status,'invalid');
  fs.writeFileSync(path,['TCP:8443:10.0.0.2:443:1100:private:description',
    'TCP:8443:10.0.0.2:443:1100:duplicate','UDP:1234:10.0.0.3:22:0:game',
    'TCP:8000:10.0.0.2:80:1000:expired','UDP:90000:10.0.0.2:4:0:bad'].join('\n'));
  assert.deepEqual(read(),{lan:'lan0',status:'partial',items:[
    {protocol:'tcp',dport:8443,toIP:'10.0.0.2',toPort:443,expiresAt:1100000},
    {protocol:'udp',dport:1234,toIP:'10.0.0.3',toPort:22,expiresAt:null}]});
  fs.truncateSync(path,300000);
  assert.equal(read().status,'unavailable');
  fs.symlinkSync(path,dir+'/upnp.lan1.leases');
  assert.equal(leases('lan1',0,dir).status,'unavailable');
});

test('inbound evidence separates protocols and excludes outbound, private, router and local global IPv6 sources',()=>{
  const row=(ip,protocol='tcp',direction='Inbound')=>({target:'self',activity:123,
    body:JSON.stringify({ip,deviceIP:'10.0.0.1',interface:'lan0',devicePort:443,protocol,direction})});
  const result=observed([row('8.8.8.8'),row('9.9.9.9'),row('10.1.2.3'),row('1.1.1.1'),
    row('8.8.4.4','tcp','Outbound'),row('2606:4700::1'),row('2606:4700:1::2','udp')],
    [{type:'lan',ip6_subnets:['2606:4700::1/64']}],[],{wan0:[{address:'1.1.1.1'}]});
  assert.equal(result.total,2);
  assert.deepEqual(result.items.map(r=>[r.remote,r.count]),[['8.8.8.8',2],['2606:4700:1::2',1]]);
});
