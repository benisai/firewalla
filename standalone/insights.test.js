'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const discovery=require('./discovery'),insights=require('./insights'),budgets=require('./budgets');
const {openAlerts}=require('./alerts'),{openHistory}=require('./zeek/history');
const mac='02:00:00:00:00:01',other='02:00:00:00:00:02',now=Date.parse('2026-03-04T12:01:00Z');
const snapshot=(at,online=true)=>({observedAt:at,interfaces:[{type:'lan',subnet:'10.0.0.1/24'}],
  devices:online?[{mac,status:'recent',ipv4:'10.0.0.8'}]:[]});
test('passive Bonjour, SSDP and WOL use bounded device data',()=>{
  const record=Buffer.from('Printer._ipp._tcp.local'.split('.').flatMap(s=>[s.length,...Buffer.from(s)]).concat(0));
  const pkt=Buffer.concat([Buffer.from('000084000000000100000000','hex'),record,Buffer.from('002100010000003c0007','hex'),Buffer.alloc(7)]);
  assert.deepEqual(discovery.bonjour(pkt),[{name:'Printer',service:'Bonjour · _ipp._tcp',ttl:60}]);
  const loop=Buffer.from('000084000000000100000000c00c','hex');
  assert.throws(()=>discovery.bonjour(loop));
  const ssdp=Buffer.from('NOTIFY * HTTP/1.1\r\nNT: urn:schemas-upnp-org:device:MediaServer:1\r\nLOCATION: http://localhost/\r\n');
  assert.equal(discovery.ssdp(ssdp)[0].service,'SSDP · MediaServer');
  assert.equal(discovery.magic(mac).toString('hex'),'ff'.repeat(6)+'020000000001'.repeat(16));
  assert.throws(()=>discovery.magic('FF:FF:FF:FF:FF:FF'));
});
test('presence delays survive brief absences, reset across gaps and preserve timeline during snooze',t=>{
  const a=openAlerts(':memory:');
  t.after(()=>a.close());
  a.edit({device:{mac,offline:1,online:1,upload:0,bandwidth:0}},now);
  a.edit({mac,type:'ALARM_DEVICE_OFFLINE',duration:15},now);
  for (let n=0;n<=8;n++) a.collect(snapshot(now+n*15000,n===0||n>4),now+n*15000);
  assert.deepEqual(a.list().map(e=>e.type),['ALARM_DEVICE_BACK_ONLINE']);
  assert.equal(a.timeline({kind:'device'},now+120000).events.length,2);
  a.collect(snapshot(now+1800000,false),now+1800000);
  assert.equal(a.list().length,1);
  assert.deepEqual(a.prefs(now+1800000).exceptions,[]);
  assert.throws(()=>a.edit({device:{mac,offline:-1}},now));
  a.request(mac,'youtube',now);
  a.request(mac,'youtube',now);
  assert.equal(a.pending(now).length,1);
  assert.equal(a.pending(now+1800000).length,0);
});
test('device history unions app minutes, detects spikes once, and identifies destinations',t=>{
  const history=openHistory(':memory:'),a=openAlerts(':memory:');
  t.after(()=>{history.close();a.close();});
  const intf={type:'lan',name:'lan0',uuid:'x'},devices=[mac,other].map((mac,i)=>({mac,intf:'x',ipv4:'10.0.0.'+(8+i)}));
  for (let h=3;h>=0;h--) {
    const at=now-h*3600000;
    const rows=devices.flatMap(d=>['www.youtube.com','www.netflix.com'].map((host,i)=>({
      ts:at/1000,du:0,sh:d.ipv4,smac:d.mac,dh:'8.8.8.8',sp:[50000+i],dp:443,pr:'tcp',host,ob:h?1000:3e6,rb:100
    })));
    history.ingest({rows},intf,devices,at);
  }
  assert.equal(history.appMinutes([mac,other],['youtube','netflix'],now-60000,now),1);
  assert.equal(history.appMinutes([mac],['youtube'],now-4*3600000,now),4);
  a.edit({device:{mac,offline:0,online:0,upload:1,bandwidth:1}},now);
  for (const at of [now,now+60000]) a.collect(snapshot(at),at,history.anomaly);
  assert.deepEqual(a.list().map(r=>r.type),['ALARM_ABNORMAL_BANDWIDTH_USAGE','ALARM_LARGE_UPLOAD']);
  assert.match(a.list()[0].title,/8\.8\.8\.8/);
});
test('extra time exempts only the selected device and application until expiry',()=>{
  const groups={items:[{uid:'1',members:[mac,other]}]};
  const category=require('./apps').catalog.apps.find(a=>a.id==='youtube').category;
  const state={revision:0,rules:[{scope:'tag:1',type:'category',target:category,minutes:10,until:now+3600000}],
    grants:[{mac,app:'youtube',until:now+300000}]};
  budgets.check(state,groups);
  const live=budgets.compile(state,groups,now);
  assert.ok(live.some(r=>r.scope===other&&r.type==='category'));
  assert.ok(live.some(r=>r.scope===mac&&r.type==='app'));
  assert.ok(!live.some(r=>r.scope===mac&&(r.type==='category'||r.target==='youtube'||r.action==='allow')));
  assert.equal(budgets.compile(state,groups,now+300000).length,2);
  assert.deepEqual(budgets.compile(state,groups,now+3600000),[]);
});
test('local EVE alerts tolerate partial writes, ignore non-alert events and survive rotation',t=>{
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/eve-'),file=dir+'/eve.json',state={};
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const line=JSON.stringify({timestamp:new Date(now).toISOString(),event_type:'alert',src_ip:'10.0.0.8',dest_ip:'8.8.8.8',
    alert:{signature_id:42,severity:1,signature:'Local test'}});
  const read=()=>insights.suricata(state,snapshot(now),now,file);
  fs.writeFileSync(file,'{}\ninvalid\n'+line);
  assert.equal(read().length,0);
  fs.appendFileSync(file,'\n');
  assert.equal(read()[0]['p.device.mac'],mac);
  assert.equal(read().length,0);
  fs.renameSync(file,file+'.old');
  fs.writeFileSync(file,line+'\n');
  assert.equal(read()[0]['p.suricata.signatureId'],42);
  const alerts=openAlerts(':memory:',file);
  t.after(()=>alerts.close());
  alerts.collect(snapshot(now),now);
  alerts.collect(snapshot(now),now);
  const report=alerts.timeline({kind:'intrusion',q:'local test'},now);
  assert.equal(report.events.length,1);
  assert.equal(report.events[0].priority,'high');
});
