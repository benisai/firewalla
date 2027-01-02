'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {createHash, randomBytes} = require('node:crypto');
process.env.FIREWALLA_STANDALONE = '1';
const {createApp} = require(process.cwd() + '/api/app-local');
const mac = '02:00:00:00:00:01';

async function fixture(t,options={}) {
  const key = options.ownerKey || randomBytes(32).toString('base64url');
  const digest = options.ownerDigest || createHash('sha256').update(key).digest('hex');
  const names = {};
  const snapshot = {observedAt:Date.now(),interfaces:[{name:'lan0',type:'lan',uuid:'one',ip_address:'10.0.0.1',subnet:'10.0.0.1/24'}],
    zeek:{state:'running',interface:'lan0'},devices:[{mac,intf:'one',bname:'<b>Phone</b>',ipv4:'10.0.0.8',status:'recent'}],links:[],policies:{rules:2}};
  let now = snapshot.observedAt;
  const batch = {interface:'lan0',checkedAt:now,rows:[{
    ts:now/1000,du:1,sh:'10.0.0.8',smac:mac,dh:'192.0.2.1',sp:[55555],dp:443,pr:'tcp',
    host:'flow.test',ob:48,rb:1024
  }]};
  let config = {enabled:false,target:'1.1.1.1',minutes:5};
  const results = [];
  const groupsCore=require(process.cwd()+'/standalone/groups');
  const quotaCore=require(process.cwd()+'/standalone/quotas');
  const intel=require(process.cwd()+'/standalone/protect');
  let intrusion={revision:0,mode:'monitor'},containment=[];
  let protect=intel.empty;
  const threats=[];
  let quotas=quotaCore.empty;
  let budgets=require('./budgets').empty;
  let qos=require(process.cwd()+'/standalone/qos').empty;
  let groups=groupsCore.empty;
  const customCore=require(process.cwd()+'/standalone/custom-rules');
  let custom=customCore.empty;
  const nets={'intf:0':{label:'Main LAN',lan:'lan0',network:'10.0.0.0/24'},
    'intf:20':{label:'VLAN 20 · Guest',lan:'fwv20',network:'10.20.0.0/24'}};
  const stats=require('./rule-stats');
  const resetIds=new Set();
  const schedules={};
  let blocked = [], quarantined = [];
  let auto = {enabled:false,approved:[],pending:[]};
  const lists={block:[],allow:[],normal:[]};
  const ads={mode:'local',active:true,live:true,default:true,protect:true,encrypted:false,
    subscriptions:[],blocked:1,capturing:true,devices:{},stats:{day:5,week:7,devices:[{mac,n:5}],
      top:[{domain:'ads.test',n:5}],recent:[{mac,domain:'ads.test',ts:now/1000}]}};
  let doh='off';
  const family={native:true,updated:{},family:{default:false,devices:{}},safeSearch:{default:false,devices:{}}};
  let vlans={parent:'lan0',revision:0,items:[]};
  let vpnRoutes=require('./vpn-routing').empty;
  let backup=null,wanState={revision:0,rules:[]};
  const addressing=require('./addressing');
  let addressState=addressing.empty;
  const links=[{lan:'lan0',gateway:'10.0.0.1',network:'10.0.0.0/24',label:'Main LAN',online:true,ready:true}];
  const nat=require('./nat');
  let natState=nat.empty;
  const natLinks=[{...links[0],range:{from:'10.0.0.100',to:'10.0.0.249'}},
    {lan:'wan0',label:'Primary WAN',gateway:'192.0.2.1',wanOnly:true}];
  const v6=require('./ipv6');
  let ipv6Settings=require('../firerouter/core/ipv6').empty;
  const localDns=require('./local-dns');
  let localState=localDns.empty;
  const wg=require('./wireguard');
  const ov=require('./openvpn');
  let ovState=structuredClone(ov.empty);
  ovState.client.remote='provider.example:1194';
  let siteState=wg.site.empty,serverState=wg.server.empty,clientState=wg.client.empty;
  const deviceControl = {
    ownerPassword:options.ownerPassword,
    updateStatus:()=>({automatic:false,available:2,current:1,previous:0,checkedAt:now,result:'queued'}),
    softwareUpdate:async()=>({requested:true}),
    systemReboot:async()=>({rebooting:true}),
    openvpn:input=>{
      if (input!=='list') {
        try {ovState=ov.change(ovState,input,{networks:[],ports:[]},false);}
        catch(err) {return {error:err.message};}
      }
      return {...ovState,status:{server:{connected:[]},client:{ip:ovState.client.enabled?'10.8.0.3':''}}};
    },
    wgSite:input=>{
      if (input!=='list') {
        try {siteState=wg.site.change(siteState,input,{networks:['10.0.0.0/24'],ports:[]});}
        catch(err) {return {error:err.message};}
      }
      return {settings:siteState,lan:'10.0.0.0/24',publicKey:siteState.revision?Buffer.alloc(32,5).toString('base64'):null,
        running:siteState.enabled,stats:{}};
    },
    wgClient:input=>{
      if (input!=='list') {
        try { clientState=wg.changeClient(clientState,input,{networks:['10.0.0.0/24']}); }
        catch(err) { return {error:err.message}; }
      }
      return {settings:clientState,publicKey:clientState.revision?Buffer.alloc(32,3).toString('base64'):null,
        running:clientState.enabled,stats:{}};
    },
    wgServer:input=>{
      if (input!=='list') {
        try { serverState=wg.changeServer(serverState,input,{networks:['10.0.0.0/24'],ports:[]}); }
        catch(err) { return {error:err.message}; }
      }
      return {settings:serverState,publicKey:serverState.revision?Buffer.alloc(32,1).toString('base64'):null,
        running:serverState.enabled,stats:{},lan:'10.0.0.0/24',dns:'10.0.0.1'};
    },
    lanServices:()=>({links:[{lan:'lan0',label:'Main LAN'}],services:[{
      ...require('./radius-local').form({groups:[{uid:'1',name:'Staff'}]}),
      id:'radius',state:{revision:0,enabled:false},status:'Off'
    }]}),
    localDns:input=>{
      if (input!=='list') {
        try { localState=localDns.change(localState,input,['10.0.0.1']); }
        catch(err) { return {error:err.message}; }
      }
      return {...localState,provider:'off',pending:false,active:localState.servers.length?localState.servers:['127.0.0.53']};
    },
    ipv6:input=>{
      const networks=[{vid:0,network:'2001:db8::/64',gateway:'2001:db8::1'}];
      if (input!=='list') {
        try { ipv6Settings=v6.change(ipv6Settings,input,[20],networks); }
        catch(err) { return {error:err.message}; }
      }
      const running=ipv6Settings.mode!=='off';
      return {settings:ipv6Settings,available:[{vid:20,name:'Guest'}],pending:false,running,upstream:running,networks:running?networks:[]};
    },
    nat:input=>{
      if (input!=='list') {
        try { natState=nat.change(natState,input,{links:natLinks,ssh:22,reservations:[]}); }
        catch(err) { return {error:err.message}; }
      }
      return {...natState,links:natLinks,synced:true};
    },
    addressing:input=>{
      if (input!=='list') {
        try { addressState=addressing.change(addressState,input,links); }
        catch (err) { return {error:err.message}; }
      }
      return {...addressState,links};
    },
    vpnRoutes:input=>{
      if (input!=='list') vpnRoutes=require('./vpn-routing').change(vpnRoutes,input,groups);
      return {state:vpnRoutes,client:null,applied:true};
    },
    wanPolicies:input=>{
      if (input!=='list') {
        if (!backup) return {error:'invalid'};
        wanState=require('./policy-routing').change(wanState,input,groups,vlans.items);
      }
      return {state:wanState,backup,vlans:vlans.items,health:{checkedAt:Date.now(),
        routingPolicy:{revision:wanState.revision,available:true}}};
    },
    standby:r=>{
      if (r!=='list') {
        if (r.previous!==backup || ![null,'wan1'].includes(r.backup)) return {error:'invalid'};
        backup=r.backup;
      }
      return {primary:'wan0',backup,candidates:[{name:'wan1',gateway:'192.0.2.1'}],
        health:backup?{active:backup,primaryOK:false,backupOK:true,checkedAt:Date.now()}:null};
    },
    vlan:request=>{
      if (request!=='list') {
        try { vlans=require(process.cwd()+'/standalone/vlans').change(vlans,request); }
        catch { return {error:'invalid'}; }
      }
      return {...vlans,items:vlans.items.map(v=>({...v,interface:'fwv'+v.vid,online:!!v.ipv4 && v.enabled,status:v.enabled?'enabled':'disabled',carrier:true}))};
    },
    adblock:({action,list,domain,mac,value,name,url,id,feed})=>{
      if (action==='threatFeed' || action==='threatStatus') {
        if (feed?.action==='subscribe') threats.push({...feed,id:'ip',updated:now,next:now+3600000,count:2,enabled:true});
        if (feed?.action==='pause') threats[0].enabled=false;
        return {subscriptions:threats,busy:false};
      }
      if (action==='familyStatus') return family;
      if (action==='family'||action==='safeSearch') {
        if (mac==='default') family[action].default=value==='on';
        else family[action].devices[mac]=value;
      }
      if (action==='doh') doh=value;
      if (action==='dohStatus') return {ready:true,installed:true,provider:doh,running:doh!=='off'};
      if (action==='subscribe') {
        ads.subscriptions.push({id:'feed',name,url,updated:now,count:1,enabled:true});
        lists.feed=['sub.test'];
      }
      if (action==='pause') ads.subscriptions.find(f=>f.id===id).enabled=false;
      if (action==='status') return ads;
      if (action==='dnsLogs') return {native:true,logging:true,days:7,devices:[snapshot.devices[0].mac],
        rows:[{domain:'visit.test',mac:snapshot.devices[0].mac,ip:'10.0.0.8',ts:now/1000,action:'allow'}]};
      if (action==='decide') lists[list].push(domain);
      if (action==='device') ads.devices[mac]=value;
      if (action==='add') lists[list].push(domain);
      if (action==='list') return {entries:lists[list],matched:lists[list].length};
      return {ok:true};
    },
    wake:()=>({sent:true}),
    budgets:value=>{
      assert.equal(value.revision,budgets.revision);
      budgets={...value,revision:value.revision+1};
      return deviceControl.state();
    },
    state:()=>({budgets,ruleContext:customCore.context(custom,nets,now),rules:2+blocked.length,blocked,quarantined,auto,schedules,scheduled:{},groups,custom,intrusion,containment,protect,quotas,qos,qosActive:qos.enabled}),
    diagnose:q=>require(process.cwd()+'/standalone/diagnostics').trace(q,{...deviceControl.state(),appliedAt:now},[],now),
    intrusion:value=>{
      intrusion={...value,revision:value.revision+1};
      containment=[];
      return deviceControl.state();
    },
    contain:(revision,targets)=>{
      assert.equal(revision,intrusion.revision);
      containment=require(process.cwd()+'/standalone/intrusion').add(containment,targets,now);
      return deviceControl.state();
    },
    protect:value=>{
      protect=intel.change(protect,value);
      return deviceControl.state();
    },
    quotas:value=>{
      quotas=quotaCore.change(quotas,value,groups);
      return deviceControl.state();
    },
    qos:value=>{
      qos={...value,revision:qos.revision+1};
      return deviceControl.state();
    },
    resetRuleStats:({uid})=>{
      for (const r of custom.items) if (uid==='all'||r.uid===uid) resetIds.add(r.uid);
      return {ok:true};
    },
    rule:edit=>{
      custom=customCore.change(custom,edit,groups,null,()=>true,nets);
      return deviceControl.state();
    },
    group:edit=>{
      groups=groupsCore.change(groups,edit,null,now);
      return deviceControl.state();
    },
    schedule:(mac,schedule)=>{
      if (schedule) schedules[mac]=schedule;
      else delete schedules[mac];
      return deviceControl.state();
    },
    automatic:request=>{
      if (request.approve) auto = {...auto,approved:[...auto.approved,request.approve],pending:[]};
      else if (request.revoke) auto = {...auto,approved:auto.approved.filter(m=>m!==request.revoke),
        pending:[...auto.pending,request.revoke]};
      else auto = {enabled:request.enabled,approved:request.known,pending:['02:00:00:00:00:AB']};
      return deviceControl.state();
    },
    quarantine:(target,on)=>{
      quarantined = on ? [target] : [];
      return deviceControl.state();
    },
    set:(target,on)=>{
      blocked = on ? [target] : [];
      return deviceControl.state();
    }
  };
  const alerts=require(process.cwd()+'/standalone/alerts').openAlerts(':memory:');
  t.after(()=>alerts.close());
  alerts.collect({...snapshot,devices:[]},now);
  alerts.collect(snapshot,now);
  const app = createApp({digest,adminFile:options.adminFile,deviceControl,now:()=>now,readFlows:async()=>batch,store:{alerts,
    blockedTraffic:({q,direction})=>({checked:now,rows:q||direction==='inbound'?[]:[{
      id:1,mac,at:now,sh:'10.0.0.8',dh:'192.0.2.1',dp:443,pr:'tcp',direction:'outbound',input:'lan0',
      outputIf:'wan0',reason:'#3 · country CN'}]}),
    ruleStats:async()=>JSON.stringify({checkedAt:now/1000,rows:Object.fromEntries(custom.items.map(r=>
      [stats.identity(r),resetIds.has(r.uid)?{hitCount:0,bytes:0,lastHitTs:0}:
        {hitCount:73,bytes:711,lastHitTs:now/1000,lastHitFlow:{ts:now/1000,sh:'10.0.0.8',dh:'192.0.2.2',pr:'tcp',dp:443}}]))}),
    systemUnits:async()=>[{name:'firewalla@router.service',state:'active',restarts:0},
      {name:'firewalla@speed.service',state:'failed',restarts:2}],
    lan:{read:async()=>({nic:{name:'lan0',ip:'10.0.0.1',cidr:'10.0.0.1/24'},last:{peer:'10.0.0.8',name:'lan0',at:now,download:420,upload:275,latency:2,loss:0}}),
      queue:async peer=>peer==='10.0.0.8' ? 202 : 400},
    speed:{read:async()=>({online:true,results}),queue:async()=>{
      results.push({timestamp:now/1000,success:true,result:{download:312.5,upload:41,latency:10}});
      return 202;
    }},
    forSource(){return this.quality;},
    quality:{queue:async target=>target==='1.1.1.1' ? 202 : 400,read:async()=>({now,config,online:true,samples:config.enabled ?
      [{at:now,latency:112,variation:4,loss:10,dnsMs:13,dnsFailures:0}] : []}),update:async value=>{config=value;}},
    snapshot:async()=>JSON.stringify(snapshot), names:options.names|| (async()=>names),
    rename:async(mac,name)=>{names[mac]=name;}
  }});
  const server = app.listen(0,'127.0.0.1');
  t.after(()=>{server.closeAllConnections();server.close();});
  await once(server,'listening');
  const url = 'http://127.0.0.1:' + server.address().port;
  let cookie = '';
  async function request(path, body, extra={}) {
    const headers = {cookie,...extra};
    if (body === undefined) return fetch(url+path,{headers});
    return fetch(url+path,{method:'POST',body:JSON.stringify(body),
      headers:{'Content-Type':'application/json','X-Firewalla':'1',origin:url,...headers}});
  }
  async function login() {
    const response = await request('/v1/session',{key});
    assert.equal(response.status,204);
    const value = response.headers.get('set-cookie');
    assert.match(value,/HttpOnly; SameSite=Strict/);
    cookie = value.split(';')[0];
  }
  return {url, key, login, request, batch, snapshot, inspect:app.locals.inspect, syncQuotas:app.locals.syncQuotas,collect:app.locals.collectFlows, advance:ms=>{now+=ms;}};
}

test('report reads skip identity enrichment but require a fresh snapshot',async t=>{
  let reads=0;
  const {request,login,advance}=await fixture(t,{names:async()=>{reads++;return {};}});
  await login();
  const paths=['/v1/app-usage/24/'+mac,'/v1/traffic/24/device/'+mac,'/v1/bandwidth/lan0'];
  for (const path of paths) assert.equal((await request(path)).status,200);
  assert.equal(reads,0);
  assert.equal((await request('/dashboard/json/stats.json')).status,200);
  assert.equal(reads,1);
  advance(46000);
  for (const path of paths) assert.equal((await request(path)).status,503);
});

test('installed dashboard verification checks matching assets and authentication without login',async t=>{
  const {url}=await fixture(t);
  const fs=require('node:fs');
  const run=require('node:util').promisify(require('node:child_process').execFile);
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/dashboard-check-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const script=fs.readFileSync('standalone/install-ubuntu.sh','utf8');
  const check=script.slice(script.indexOf('check_dashboard()'),script.indexOf('interactive=0'))
    .replace('http://127.0.0.1:8838',url);
  const audit=body=>run('bash',['-c','set -euo pipefail\nwork=$1\ndie() { echo "$*" >&2; exit 1; }\n'+
    body+'\ncheck_dashboard api/public/dashboard','audit',dir]);
  assert.match((await audit(check)).stdout,/All checked local data requests/);
  await assert.rejects(audit(check.replace('v1/system/diagnostics','dashboard/')),/received HTTP 200/);
  await assert.rejects(audit(check.replace('route=; fi','route=js/local.js; fi')),/local.html differs/);
});

test('public assets are local, data requires login, cross-origin writes denied', async t => {
  const {request,login,key} = await fixture(t);
  const html = await (await request('/dashboard/')).text();
  assert.match(html,/Password or administrator key/);
  assert.doesNotMatch(html,/https?:\/\/cdn|10\.0\.0\.8/);
  for (const path of ['/dashboard/css/bootstrap.min.css','/dashboard/css/local.css','/dashboard/js/local.js'])
    assert.equal((await request(path)).status,200);
  for (const path of ['/dashboard/json/stats.json','/v1/host/all','/v1/system/status','/v1/lan-test','/v1/speed','/v1/quality','/v1/flows/self'])
    assert.equal((await request(path)).status,401);
  assert.equal((await request('/v1/session',{key},{origin:'https://example.org'})).status,403);
  assert.equal((await request('/v1/session',{key},{'X-Firewalla':''})).status,403);
  await login();
  assert.equal((await request('/v1/encipher')).status,404);
  assert.equal((await request('/v1/session/logout',{})).status,204);
  assert.equal((await request('/v1/host/all')).status,401);
  assert.ok(!Object.keys(require.cache).some(p=>/\/(encipher\/|lib\/Bone\.js|CloudWrapper\.js)/.test(p)));
});

test('previous flows survive stale capture and only new LAN records require matching interfaces',async t=>{
  const {login,request,batch,snapshot} = await fixture(t);
  await login();
  const url = '/v1/flows/'+encodeURIComponent(mac);
  assert.equal((await (await request(url)).json()).flows[0].download,1024);
  assert.deepEqual((await (await request('/v1/flows/self')).json()).flows,[]);
  assert.equal((await request('/v1/flows/unknown')).status,404);
  batch.checkedAt -= 60000;
  assert.equal((await (await request(url)).json()).live,false);
  assert.equal((await request('/v1/flows/self')).status,503);
  snapshot.interfaces[0].type = 'wan';
  batch.checkedAt = snapshot.observedAt+1;
  snapshot.devices[0].mac = '02:00:00:00:00:09';
  assert.equal((await request('/v1/flows/'+snapshot.devices[0].mac)).status,409);
  assert.equal((await (await request(url)).json()).flows.length,1);
});

test('local aliases, preview, stale data and idle expiry', async t => {
  const {request,login,advance} = await fixture(t);
  await login();
  assert.equal((await request('/v1/host/'+mac+'/name',{name:'Tablet'})).status,204);
  const data = await (await request('/dashboard/json/stats.json')).json();
  assert.equal(data.devices[0].name,'Tablet');
  assert.equal(data.devices[0].macAddr,mac);
  assert.equal(data.devices[0].ip,'10.0.0.8');
  const preview = await request('/v1/policy/preview',[{type:'mac',target:mac,action:'block'}]);
  assert.match((await preview.json()).input,/--mac-source .* -j DROP/);
  assert.equal((await request('/v1/policy/preview',[{type:'unsupported'}])).status,400);
  advance(46000);
  assert.equal((await request('/v1/system/status')).status,503);
  advance(1800000);
  assert.equal((await request('/v1/system/status')).status,401);
});

test('diagnostics require login, omit private fields and survive stale FireMain',async t=>{
  const {request,login,advance,snapshot}=await fixture(t);
  const path='/v1/system/diagnostics';
  assert.equal((await request(path)).status,401);
  await login();
  snapshot.errors=['private-test-token'];
  snapshot.links=[{name:'lan0',state:'UP'}];
  const report=await (await request(path)).json();
  assert.equal(report.links[0].state,'UP');
  assert.equal(report.errors,1);
  assert.equal(report.logs.length,2);
  assert.ok(!JSON.stringify(report).includes('private-test-token'));
  assert.ok(!JSON.stringify(report).includes(mac));
  advance(50000);
  const stale=await (await request(path)).json();
  assert.equal(stale.fresh,false);
  assert.deepEqual(stale.links,[]);
  assert.equal(stale.logs.length,2);
});

test('updates require login, explicit confirmation and only fixed verbs',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/system/updates',apply={action:'apply',confirm:true};
  assert.equal((await request(path)).status,401);
  assert.equal((await request(path,apply)).status,401);
  await login();
  assert.equal((await (await request(path)).json()).available,2);
  for (const input of [{action:'apply'},{...apply,confirm:false},{...apply,url:'x'},{...apply,action:'other'}])
    assert.equal((await request(path,input)).status,400);
  for (const action of ['check','enable','disable','apply','rollback'])
    assert.equal((await request(path,{action,confirm:true})).status,202);
});

test('system resources and confirmed reboot require an authenticated administrator',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/system/reboot',metrics='/v1/system/resources';
  assert.equal((await request(metrics)).status,401);
  assert.equal((await request(path,{confirm:true})).status,401);
  await login();
  const sample=await (await request(metrics)).json();
  assert.ok(sample.memoryTotal>0&&sample.cpuCoreCount>0&&sample.load.length===3);
  for (const value of [{},{confirm:false},{confirm:true,action:'other'}])
    assert.equal((await request(path,value)).status,400);
  assert.equal((await request(path,{confirm:true})).status,202);
});

test('login throttling expires after a minute', async t => {
  const {request,advance,login} = await fixture(t);
  for(let i=0;i<5;i++) assert.equal((await request('/v1/session',{key:'wrong'})).status,401);
  assert.equal((await request('/v1/session',{key:'wrong'})).status,429);
  advance(60001);
  await login();
});

if (process.env.FIREWALLA_BROWSER_TEST === '1') test('browser sign-in, safe device labels, draft and logout', async t => {
  const {url,key,batch,snapshot} = await fixture(t);
  snapshot.interfaces.push({name:'ens18',type:'unassigned',ip_address:'192.0.2.10'});
  const browser = await require('playwright').chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(4000);
  await page.goto(url);
  await page.fill('#key',key);
  await page.click('#login button');
  async function visit(name) {
    if (!await page.isVisible('#menuToggle')) {
      await page.click('#bottomNav a[href="#/dashboard"]');
      await page.waitForSelector('#menuToggle');
    }
    if (name!=='Dashboard') {
      await page.click('#menuToggle');
      await page.locator('#navigation').getByRole('link',{name,exact:true}).click();
    }
    await page.waitForSelector('#pageTitle:text("'+name+'")',{state:'attached'});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,name);
  }
  async function openDevice() {
    await page.locator('#devices .deviceCard').first().click();
    await page.waitForSelector('#deviceDialog[open]');
  }
  async function closeDevice() {
    if (await page.locator('#deviceDialog[open]').count()) {
      await page.locator('#deviceDialog .deviceDetailClose').click();
      await page.waitForFunction(()=>!document.getElementById('deviceDialog').open);
    }
  }
  await page.waitForSelector('#linkSummary strong');
  await page.waitForSelector('#alertBanner');
  assert.equal(await page.locator('#bottomNav a:visible').count(),5);
  await page.click('#menuToggle');
  await page.fill('#navSearch','zzzz');
  assert.ok(await page.isVisible('#navEmpty'));
  assert.ok(await page.locator('main').evaluate(n=>n.inert));
  await page.fill('#navSearch','network map');
  assert.equal(await page.locator('#navigation a:visible').count(),1);
  await page.press('#navSearch','Enter');
  await page.waitForSelector('#topologyPanel');
  assert.ok(!await page.locator('main').evaluate(n=>n.inert));
  await page.click('#bottomNav a[href="#/devices"]');
  await openDevice();
  await page.click('#deviceReports');
  await page.waitForSelector('#detailName');
  assert.equal(await page.getAttribute('#bottomNav a[href="#/devices"]','aria-current'),'page');
  await page.click('#bottomNav a[href="#/alerts"]');
  await page.waitForSelector('#pageTitle:text("Notifications")');
  await page.click('#alertMenuToggle');
  await page.click('#alertMenu a');
  await page.waitForSelector('#pageTitle:text("Notification settings")');
  await page.waitForSelector('#noticeMac option',{state:'attached'});
  await page.fill('#noticeOffline','5');
  await page.click('#noticeForm button');
  await page.waitForSelector('#noticeStatus:text("saved")');
  await page.click('#pageBack');
  await page.waitForSelector('#alertsPage:visible');
  await page.click('#bottomNav a[href="#/dashboard"]');
  await page.waitForSelector('#linkSummary strong');
  assert.ok(!await page.isVisible('#mytable'));
  await page.click('#menuToggle');
  await page.keyboard.press('Escape');
  assert.ok(!await page.isVisible('#navigation'));
  await page.waitForSelector('#dashboardMem:text("%")');
  assert.equal(await page.locator('.timelineSegment').count(),12);
  await page.click('#bottomNav a[href="#/settings"]');
  await page.click('#pageSections button:text-is("Accounts")');
  await page.waitForSelector('#administrators[open]');
  await page.fill('#ownerCurrent',key);
  await page.fill('#ownerNew','test password');
  await page.fill('#ownerRepeat','wrong repeat');
  await page.click('#ownerPassword button');
  await page.waitForSelector('#passwordMessage:text("do not match")');
  await page.fill('#adminName','alex');
  await page.click('#adminCreate button');
  await page.fill('#ownerProof',key);
  await page.click('#adminConfirm .primary');
  await page.waitForSelector('#adminKey');
  assert.equal((await page.inputValue('#adminKey')).length,43);
  assert.equal(await page.inputValue('#ownerProof'),'');
  await page.waitForSelector('#adminList strong:text("alex")');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.click('#administrators summary');
  await page.waitForFunction(()=>document.getElementById('adminKey').value==='');
  for (const id of ['ownerCurrent','ownerNew','ownerRepeat']) assert.equal(await page.inputValue('#'+id),'');
  await page.waitForSelector('#updateApply:enabled');
  assert.match(await page.textContent('#updateStatus'),/Release 1/);
  assert.match(await page.textContent('#updateSource'),/Release 2 queued/);
  page.once('dialog',d=>d.dismiss());
  await page.click('#updateRollback');
  assert.ok(await page.isEnabled('#updateApply'));
  await page.click('#operationsGuide summary:text("Plan a recovery")');
  assert.match(await page.textContent('#operationsGuide details[open] pre'),/--recovery-check/);
  await page.click('#rebootRouter');
  await page.click('#rebootDialog .modalBack');
  assert.ok(!await page.isVisible('#rebootDialog'));
  await page.click('#rebootRouter');
  await page.click('#rebootCancel');
  assert.ok(!await page.isVisible('#rebootDialog'));
  await page.click('#rebootRouter');
  await page.click('#rebootConfirm');
  await page.waitForSelector('#rebootStatus:text("Reboot requested")');
  await page.click('#bottomNav a[href="#/dashboard"]');
  await visit('Diagnostics');
  await page.waitForSelector('#diagServices .diagFailed');
  await page.check('#diagIssues');
  assert.equal(await page.locator('#diagLog li').count(),1);
  assert.match(await page.textContent('#diagLog'),/speed.service/);
  const download=page.waitForEvent('download');
  await page.click('#diagDownload');
  assert.equal((await download).suggestedFilename(),'openwalla-system-log.json');
  await page.fill('#diagSearch','router');
  assert.ok(await page.isDisabled('#diagDownload'));
  await page.uncheck('#diagIssues');
  assert.match(await page.textContent('#diagLog'),/router.service/);
  await visit('VPN Routing');
  await page.waitForSelector('#vpnRouteSave:enabled');
  await page.selectOption('#vpnDefault','wan');
  page.once('dialog',d=>d.accept());
  await page.click('#vpnDefaultSave');
  await page.waitForSelector('#vpnRouteSave:enabled');
  await page.selectOption('#vpnRouteScope',mac);
  assert.equal(await page.inputValue('#vpnRouteLink'),'wan');
  await page.selectOption('#vpnRouteLink','vpn');
  await page.click('#vpnRouteSave');
  await page.waitForSelector('#vpnRouteRows td:text("Active VPN")');
  page.once('dialog',d=>d.accept());
  await page.click('#vpnKill');
  await page.waitForSelector('#vpnKill[aria-checked="true"]');
  assert.match(await page.textContent('#vpnKillStatus'),/No active tunnel/);
  await page.click('#vpnRouteRows button:text("Remove")');
  await page.waitForSelector('#vpnRouteRows tr',{state:'detached'});
  assert.match(await page.textContent('#vpnKillStatus'),/No devices/);
  page.once('dialog',d=>d.accept());
  await page.click('#vpnKill');
  await page.waitForSelector('#vpnKill[aria-checked="false"]');
  await visit('WireGuard');
  await page.click('#pageSections button:text-is("Client")');
  await page.waitForFunction(()=>document.activeElement.dataset.section==='Client');
  assert.equal(new URL(page.url()).hash,'#/wireguard');
  await page.click('#pageSections button:text-is("Server")');
  await page.waitForSelector('#wgSave:enabled');
  await page.fill('#wgEndpoint','vpn.example.com');
  await page.click('#wgSave');
  await page.waitForSelector('#wgAdd:enabled');
  await page.fill('#wgName','Laptop');
  await page.fill('#wgIp','10.189.0.3');
  await page.fill('#wgPeerKey',Buffer.alloc(32,2).toString('base64'));
  await page.click('#wgAdd');
  await page.click('#wgPeers button:text("Settings")');
  assert.match(await page.inputValue('#wgTemplate'),/Endpoint = vpn.example.com:51820\nAllowedIPs = 10.0.0.0\/24/);
  page.once('dialog',d=>d.accept());
  await page.click('#wgToggle');
  await page.waitForSelector('#wgStatus:text("Listening")');
  page.once('dialog',d=>d.accept());
  await page.click('#wgPeers button:text("Revoke")');
  await page.waitForSelector('#wgPeers tr',{state:'detached'});
  await page.click('#wcKey');
  await page.fill('#wcAddress','10.98.0.2');
  await page.fill('#wcEndpoint','wg.example.com');
  await page.fill('#wcRemote',Buffer.alloc(32,4).toString('base64'));
  await page.fill('#wcRoutes','192.0.2.0/24, 198.51.100.2/32');
  await page.click('#wcSave');
  page.once('dialog',d=>d.accept());
  await page.click('#wcToggle');
  await page.waitForSelector('#wcStatus:text("No recent handshake")');
  assert.ok(await page.isDisabled('#wcAddress'));
  page.once('dialog',d=>d.accept());
  await page.click('#wcToggle');
  await page.waitForSelector('#wcStatus:text("Client off")');
  await visit('Site-to-site');
  await page.click('#siteKey');
  await page.fill('#siteRemote','10.20.0.0/24');
  await page.fill('#sitePeer',Buffer.alloc(32,4).toString('base64'));
  await page.click('#siteSave');
  page.once('dialog',d=>d.accept());
  await page.click('#siteToggle');
  await page.waitForSelector('#siteStatus:text("No recent handshake")');
  assert.ok(await page.isDisabled('#sitePeer'));
  page.once('dialog',d=>d.accept());
  await page.click('#siteToggle');
  await page.waitForSelector('#siteStatus:text("Site off")');
  await visit('OpenVPN');
  await page.waitForSelector('#ovSave:enabled');
  await page.fill('#ovHost','vpn.example.com');
  await page.click('#ovSave');
  await page.waitForSelector('#ovSave:enabled');
  assert.equal(await page.inputValue('#ovHost'),'vpn.example.com');
  await page.fill('#ovRoutes','192.0.2.0/24');
  await page.click('#ovSaveClient');
  page.once('dialog',d=>d.accept());
  await page.click('#ovClientToggle');
  await page.waitForSelector('#ovClientStatus:text("Tunnel up")');
  page.once('dialog',d=>d.accept());
  await page.click('#ovClientToggle');
  await page.waitForSelector('#ovClientStatus:text("Client off")');
  await visit('Local DNS');
  await page.waitForSelector('#localDnsSave:enabled');
  await page.selectOption('#localDnsDevice','10.0.0.8');
  assert.equal(await page.inputValue('#localDnsIp'),'10.0.0.8');
  await page.fill('#localDnsName','Phone');
  await page.click('#localDnsSave');
  await page.waitForSelector('#localDnsRows td:text("phone.home.arpa")');
  await page.fill('#upstream1','192.0.2.53');
  await page.fill('#upstream2','2001:db8::53');
  page.once('dialog',d=>d.accept());
  await page.click('#upstreamSave');
  await page.waitForSelector('#localDnsActive:text("2001:db8::53")');
  page.once('dialog',d=>d.accept());
  await page.click('#localDnsRows button');
  await page.waitForSelector('#localDnsRows tr',{state:'detached'});
  await visit('IPv6');
  await page.waitForSelector('#v6Save:enabled');
  await page.selectOption('#v6Mode','static');
  await page.fill('#v6Prefix','2001:db8::/56');
  await page.fill('#v6Vlans input','2');
  page.once('dialog',d=>d.accept());
  await page.click('#v6Save');
  await page.waitForSelector('#v6Add:enabled');
  await page.selectOption('#v6Direction','in');
  await page.fill('#v6Host','2001:db8::5');
  await page.fill('#v6Port','443');
  page.once('dialog',d=>d.accept());
  await page.click('#v6Add');
  await page.waitForSelector('#v6Rules td:text("2001:db8::5")');
  page.once('dialog',d=>d.accept());
  await page.click('#v6Rules button');
  await page.waitForSelector('#v6Rules tr',{state:'detached'});
  await visit('NAT');
  await page.waitForSelector('#natSave:enabled');
  await page.waitForSelector('#exposureGroups:visible');
  await page.fill('#natPort','8443');
  await page.fill('#natIp','10.0.0.8');
  await page.fill('#natTarget','443');
  await page.click('#natSave');
  await page.waitForSelector('#natRows td:text("Disabled")');
  await page.waitForSelector('#forwardEvidence td:text("TCP 8443")');
  page.once('dialog',d=>d.accept());
  await page.click('#natRows button:text("Enable")');
  await page.click('#natRows button:text("Disable")');
  await page.waitForSelector('#natRows td:text("Disabled")');
  page.once('dialog',d=>d.accept());
  await page.click('#natRows button:text("Remove")');
  await page.waitForSelector('#natRows tr',{state:'detached'});
  await page.fill('#natDst','192.168.50.0/24');
  await page.click('#natAdd');
  await page.waitForSelector('#natRows td:text("192.168.50.0/24")');
  await visit('Addressing');
  await page.waitForSelector('#reservationSave:enabled');
  await page.selectOption('#reservationDevice',mac);
  assert.equal(await page.inputValue('#reservationIp'),'10.0.0.8');
  await page.click('#reservationSave');
  await page.waitForSelector('#reservationRows td:text("10.0.0.8")');
  await page.fill('#staticDst','192.168.50.0/24');
  await page.fill('#staticVia','10.0.0.2');
  await page.click('#staticSave');
  await page.waitForSelector('#staticRows td:text("192.168.50.0/24")');
  for (const id of ['staticRows','reservationRows']) {
    page.once('dialog',d=>d.accept());
    await page.click('#'+id+' button');
    await page.waitForSelector('#'+id+' tr',{state:'detached'});
  }
  await visit('VLANs');
  await page.waitForSelector('#vlanSave:enabled');
  await page.fill('#vlanId','20');
  await page.fill('#vlanName','Guest');
  await page.check('#vlanRoute');
  await page.fill('#vlanGateway','10.20.0.1');
  await page.locator('#vlanGateway').blur();
  assert.equal(await page.inputValue('#vlanFrom'),'10.20.0.100');
  assert.equal(await page.inputValue('#vlanTo'),'10.20.0.249');
  await page.click('#vlanSave');
  await page.waitForSelector('#vlanRows td:text("fwv20")');
  await page.fill('#segmentPort','443');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#segmentAdd');
  await page.waitForSelector('#segmentRows td:text("TCP 443")');
  await page.click('#segmentRows button:text("Revoke")');
  await page.waitForSelector('#segmentSummary:text("No rules")');
  await page.click('#vlanRows button:text("Edit")');
  assert.equal(await page.inputValue('#vlanGateway'),'10.20.0.1');
  await page.uncheck('#vlanEnabled');
  await page.click('#vlanSave');
  await page.waitForSelector('#vlanRows td:text("disabled")');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#vlanRows button:text("Delete")');
  await page.waitForSelector('#vlanStatus:text("No VLANs")');
  await visit('Storage');
  await page.waitForSelector('#storageSave:enabled');
  await page.selectOption('#storageDays','3');
  await page.click('#storageSave');
  await page.waitForSelector('#storageStatus:text("Storage updated.")');
  assert.equal(await page.inputValue('#storageDays'),'3');
  await visit('Notifications');
  assert.match(await page.textContent('#alertRows'),/<b>Phone<\/b>/);
  assert.equal(await page.locator('#alertRows b').count(),0);
  const active=Number(await page.textContent('#cardNotificationsValue'));
  assert.ok(active>0);
  for (const width of [320,1280,390]) {
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>{
      const boxes=['pageBack','pageTitle','markAll','alertFilterToggle','alertMenuToggle'].map(id=>{
        const node=document.getElementById(id);
        if (id!=='pageTitle') return node.getBoundingClientRect();
        const text=document.createRange();
        text.selectNodeContents(node);
        return text.getBoundingClientRect();
      });
      return boxes.every((b,i)=>b.width>0 && b.right<=innerWidth+1 && (!i || b.left>=boxes[i-1].right-1));
    }), 'Separate notification actions at '+width);
  }
  await page.click('#alertFilterToggle');
  await page.fill('#alertSearch','unmatched-notification-query');
  assert.equal(await page.locator('#alertRows article').count(),0);
  assert.equal(Number(await page.textContent('#cardNotificationsValue')),active);
  await page.click('#alertFilterClear');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#alertsPage a[href="#/security-timeline"]').count(),0);
  await page.click('#markAll');
  await page.waitForSelector('#alertStatus:text("All caught up")');
  await page.click('#alertMenuToggle');
  await page.click('#alertShowArchived');
  await page.waitForSelector('#alertArchivedSection:not([hidden])');
  assert.match(await page.textContent('#alertArchivedRows'),/<b>Phone<\/b>/);
  assert.equal(await page.textContent('#cardNotificationsValue'),'0');
  await page.click('#bottomNav a[href="#/dashboard"]');
  await page.waitForSelector('#cardNotificationsValue:visible');
  assert.equal(await page.textContent('#cardNotificationsValue'),'0');
  await visit('Blocked Traffic');
  await page.waitForSelector('#dropRows summary');
  assert.match(await page.textContent('#dropRows'),/192.0.2.1:443/);
  await page.click('#dropRows summary');
  await page.waitForSelector('#dropRows dd:text("lan0")');
  await page.selectOption('#dropDirection','inbound');
  await page.waitForSelector('#dropStatus:text("No matching")');
  await page.click('#dropFilters button[type=reset]');
  await page.waitForSelector('#dropRows summary');
  await visit('Security Timeline');
  await page.waitForSelector('#eventRows summary');
  assert.match(await page.textContent('#eventRows'),/<b>Phone<\/b>/);
  assert.equal(await page.locator('#eventRows small b').count(),0);
  await page.click('#eventRows summary');
  await page.click('#eventRows button');
  assert.equal(await page.inputValue('#eventSearch'),mac);
  await page.click('#eventLevels button[value="high"]');
  await page.waitForSelector('#eventStatus:text("No matching")');
  await page.click('#eventFilters button[type="reset"]');
  await page.waitForSelector('#eventRows summary');
  await page.selectOption('#eventKind','monitor');
  await page.waitForSelector('#eventStatus:text("No matching")');
  await page.selectOption('#eventKind','device');
  await page.waitForSelector('#eventRows summary');
  await visit('Intrusion Detection');
  await page.selectOption('#idsMode','prevent');
  await page.click('#idsSave');
  await page.waitForSelector('#idsStatus:text("Prevention")');
  await visit('Active Protect');
  await page.fill('#protectTargets','Example.test');
  await page.click('#protectSave');
  await page.waitForSelector('#protectResult:text("Protection saved")');
  await page.waitForSelector('#protectStatus:text("1 indicator")');
  await page.fill('#threatName','Test IPs');
  await page.fill('#threatUrl','https://example.org/list');
  await page.selectOption('#threatInterval','hourly');
  await page.click('#threatAdd');
  await page.waitForSelector('#threatRows strong:text("Test IPs")');
  assert.equal(await page.inputValue('#threatRows select'),'hourly');
  await page.click('#threatRows button:text("Pause")');
  await page.waitForSelector('#threatRows strong:text("Paused")');
  await visit('Quotas');
  await page.waitForSelector('#timeTarget option',{state:'attached'});
  await page.selectOption('#timeTarget','app/youtube');
  await page.click('#timeForm button');
  await page.waitForSelector('#timeRows :text("YouTube")');
  await page.click('#timeRows button');
  await page.waitForSelector('#timeRows button',{state:'detached'});
  await page.click('#quotaNew');
  await page.selectOption('#quotaScope',mac);
  await page.selectOption('#quotaPeriod','daily');
  await page.fill('#quotaLimit','2');
  await page.click('#quotaForm button.primary');
  await page.waitForSelector('#quotaRows article:has-text("2 GB")');
  await page.click('#quotaRows button:text-is("Edit")');
  assert.equal(await page.inputValue('#quotaPeriod'),'daily');
  await page.click('#quotaCancel');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#quotaRows button:text-is("Remove")');
  await page.waitForSelector('#quotaRows:text("No quotas set")');
  await visit('Smart Queue');
  await page.check('#queueEnabled');
  await page.fill('#queueDown','90');
  await page.fill('#queueUp','15');
  await page.click('#addLimit');
  await page.selectOption('#queueRows [name=scope]',mac);
  await page.fill('#queueRows [name=upload]','3.5');
  await page.selectOption('#queueRows [name=priority]','low');
  await page.click('#queueForm button.primary');
  await page.waitForSelector('#queueStatus:text-is("Active")');
  await page.waitForFunction(()=>!document.querySelector('#queueForm').inert);
  assert.equal(await page.inputValue('#queueRows [name=upload]'),'3.5');
  await page.uncheck('#queueEnabled');
  await page.click('#queueForm button.primary');
  await page.waitForSelector('#queueStatus:text-is("Off")');
  await visit('Groups');
  await page.click('#newGroup');
  await page.fill('#groupName','Kids');
  await page.check('#groupMembers input');
  await page.click('#addWindow');
  await page.click('#saveHours');
  await page.waitForSelector('#groupList h3:text("Kids")');
  await page.click('#groupList button:text("Edit group")');
  assert.equal(await page.locator('#scheduleWindows fieldset').count(),1);
  assert.ok(await page.isChecked('#groupMembers input'));
  await page.click('#cancelSchedule');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#groupList button:text("Pause internet")');
  await page.waitForSelector('#groupList button:text("Resume internet")');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#groupList button:text("Delete")');
  await page.waitForSelector('#groupList:text("No groups yet")');
  await visit('Family');
  await page.waitForSelector('#familyRows select');
  assert.match(await page.textContent('#bypassAge'),/Built-in rules/);
  assert.equal(await page.locator('#familyRows b').count(),0);
  await page.check('#adultDefault');
  await page.waitForSelector('#familyRows option:text("Inherit · On")',{state:'attached'});
  await page.selectOption('#familyRows td:nth-child(3) select','on');
  await page.waitForFunction(()=>!document.querySelector('#familyPanel').inert);
  assert.equal(await page.inputValue('#familyRows td:nth-child(3) select'),'on');
  await visit('DNS Logs');
  await page.waitForSelector('#dnsRows button:text("Block")');
  assert.equal(await page.locator('#dnsRows b').count(),0);
  await page.click('#dnsRows button');
  await page.waitForFunction(()=>!document.querySelector('#dnsPanel').inert);
  await visit('Ad Block');
  await page.waitForSelector('#adDay:text("5")');
  await page.click('#adRecent button');
  await page.click('#adLists');
  await page.waitForSelector('#adEntries td:text("visit.test")');
  await page.selectOption('#adList','allow');
  await page.waitForSelector('#adEntries td:text("ads.test")');
  await page.click('#adFeeds');
  await page.fill('#feedName','My list');
  await page.fill('#feedUrl','https://feed.example/list.txt');
  await page.click('#feedAdd');
  await page.waitForSelector('#feedRows strong:text("My list")');
  await page.click('#feedRows button:text("Pause")');
  await page.waitForSelector('#feedRows button:text("Resume")');
  await page.click('#feedRows button:text("Browse")');
  await page.waitForSelector('#adEntries td:text("sub.test")');
  assert.ok(!await page.isVisible('#adAdd'));
  await page.click('#adClients');
  await page.selectOption('#adRows select','off');
  await page.waitForFunction(()=>document.querySelector('#adRows select').value==='off' && !document.querySelector('#adContent').inert);
  assert.equal(await page.locator('#adRows b').count(),0);
  await visit('Speed tests');
  await page.waitForSelector('#lanMetrics:not([hidden])');
  assert.equal(await page.locator('#lanDown').textContent(),'420');
  await page.click('#runSpeed');
  await page.waitForSelector('#speedMetrics:not([hidden])');
  assert.equal(await page.locator('#speedDown').textContent(),'312.5');
  assert.match(await page.locator('#speedRows').textContent(),/312.5/);
  await visit('Network');
  assert.equal(await page.locator('#pageSections button').count(),7);
  await page.click('#pageSections button:text-is("LAN services")');
  await page.click('#lanServices summary:text("Local RADIUS")');
  assert.equal(await page.inputValue('#lanServices select[name=group]'),'1');
  assert.equal(await page.inputValue('#lanServices select[name=lan]'),'lan0');
  await page.click('#pageSections button:text-is("Failover")');
  assert.ok(await page.locator('#pageSections').evaluate(n=>n.scrollWidth<=n.clientWidth));
  assert.ok(await page.locator('[data-section="Failover"] .featureIcon svg').isVisible());
  await page.waitForSelector('#standbyApply:enabled');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#standbyApply');
  await page.waitForSelector('#standbyStatus:text("Selected WAN: wan1")');
  await page.waitForSelector('#wanPolicySave:enabled');
  await page.selectOption('#wanPolicyScope',mac);
  await page.click('#wanPolicySave');
  await page.waitForSelector('#wanPolicyRows td:text("Backup")');
  await page.click('#wanPolicyRows button:text("Remove")');
  await page.waitForSelector('#wanPolicyStatus:text("No preferences")');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#standbyApply');
  await page.waitForSelector('#standbyStatus:text("Off.")');
  await page.waitForSelector('#dohProvider:enabled');
  await page.selectOption('#dohProvider','cloudflare');
  await page.click('#dohApply');
  await page.waitForSelector('#dohState:text("Running")');
  await page.selectOption('#dohProvider','off');
  await page.click('#dohApply');
  await page.waitForSelector('#dohState:text("Off")');
  await page.waitForSelector('#interfaces tr');
  await page.selectOption('#trafficNic','ens18');
  await page.selectOption('#trafficRange','5');
  await page.waitForSelector('#trafficInfo:text("Waiting for two")');
  await visit('Network Performance');
  await page.click('#qualitySettingsToggle');
  await page.waitForSelector('#qualitySettingsDialog[open]');
  await page.selectOption('#uplink','ens18');
  await page.click('#qualityNow');
  await page.waitForSelector('#qualityNow:enabled');
  await page.click('#qualitySave');
  await page.waitForFunction(()=>!document.getElementById('qualitySettingsDialog').open);
  await page.waitForSelector('#qualityHistory:not([hidden])');
  await page.click('#qualityTimelineBar button:last-child');
  await page.waitForSelector('#qualityTimelineTip:text("112.0 ms")');
  await page.waitForSelector('#dnsChart');
  assert.match(await page.locator('#qualityStats').textContent(),/112 ms median.*DNS 13 ms/);
  assert.match(await page.locator('#eventSummary').textContent(),/events .1./);
  await visit('Dashboard');
  await page.waitForSelector('#dashboardLatency:text("112.0")');
  await page.waitForSelector('#dashboardPerfBar .tl-warn');
  await visit('Network Performance');
  await page.click('#qualitySettingsToggle');
  await page.waitForSelector('#qualitySettingsDialog[open]');
  await page.click('#qualityStop');
  await page.waitForFunction(()=>!document.getElementById('qualitySettingsDialog').open);
  await page.waitForSelector('#qualityState:text("Paused")');
  await visit('Devices');
  await openDevice();
  await page.click('#deviceShortcutVpn');
  await page.waitForSelector('#vpnDialog[open]');
  await page.waitForSelector('#vpnDialog [data-vpn=off]');
  await page.click('#vpnDialog [data-vpn-others]');
  assert.match(await page.locator('#vpnDialog').textContent(),/OpenVPN/);
  await page.click('#vpnDialog [data-vpn=off]');
  await page.waitForSelector('#vpnDialog [data-vpn=off].selected:enabled');
  await page.click('#vpnDialog .modalBack');
  await page.waitForFunction(()=>!document.getElementById('vpnDialog').open);
  await closeDevice();
  await visit('VPN Routing');
  await page.waitForSelector('#vpnRouteSave:enabled');
  await page.selectOption('#vpnRouteScope',mac);
  assert.equal(await page.inputValue('#vpnRouteLink'),'wan');
  await visit('Devices');
  await page.waitForSelector('#devices .deviceCard');
  assert.equal(await page.locator('#devices .deviceCard h3').first().textContent(),'<b>Phone</b>');
  assert.equal(await page.locator('#devices b').count(),0);
  await visit('Network Map');
  await page.waitForSelector('.mapLan a');
  assert.match(await page.textContent('.mapLan'),/<b>Phone<\/b>/);
  assert.equal(await page.locator('.mapLan a b').count(),0);
  assert.match(await page.textContent('.mapLoose'),/ens18/);
  assert.equal(await page.locator('.mapWan').count(),0);
  await page.click('.mapLan a');
  await page.waitForSelector('#detailName');
  assert.equal(new URL(page.url()).hash,'#/devices/'+mac);
  await visit('Devices');
  await page.fill('#search','private mac');
  await openDevice();
  assert.match(await page.textContent('#deviceDialogContent'),/Locally assigned/);
  assert.equal(await page.locator('#deviceDialog b').count(),0);
  await closeDevice();
  await page.fill('#search','');
  await openDevice();
  await page.waitForSelector('.deviceFlowsCard');
  await page.click('.deviceFlowsCard');
  await page.waitForSelector('#flows tr');
  assert.equal(await page.inputValue('#flowTarget'),mac);
  assert.equal(new URL(page.url()).hash,'#/flows');
  assert.match(await page.locator('#flows').textContent(),/flow.test/);
  await page.waitForSelector('#flows td[data-label="Host or query"]');
  assert.ok(await page.locator('#flowTable').evaluate(n=>n.scrollWidth<=n.clientWidth));
  await page.setViewportSize({width:320,height:640});
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
  await page.click('#bottomNav a[href="#/flows"]');
  assert.equal(await page.evaluate(()=>window.scrollY),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.textContent('#flowSent'),'48 B');
  assert.equal(await page.textContent('#flowReceived'),'1.0 KiB');
  assert.equal(await page.textContent('#flowCount'),'1');
  await page.click("#flowTotals summary");
  assert.match(await page.locator("#trafficRows").textContent(),/48 B/);
  await page.selectOption("#flowPeriod","daily");
  assert.match(await page.locator("#trafficRows").textContent(),/1.0 KiB/);
  await page.click("#flowTotals summary");
  batch.checkedAt++;
  batch.rows = Array.from({length:101},(_,i)=>({...batch.rows[0],uid:'U'+i,ts:batch.checkedAt/1000-i}));
  await page.click('#refresh');
  await page.click('#older');
  await page.waitForSelector('#pageNumber:text("Page 2")');
  await page.click('#newer');
  await page.waitForSelector('#pageNumber:text("Page 1")');
  await page.goBack();
  await page.waitForSelector('#devices .deviceCard');
  assert.equal(new URL(page.url()).hash,'#/devices');
  await visit('Traffic History');
  await page.waitForSelector('#historyTop button');
  assert.equal(await page.locator('#historyTop strong').textContent(),'<b>Phone</b>');
  await page.click('#historyTop button');
  await page.waitForSelector('#historyMarker',{state:'attached'});
  assert.equal(await page.inputValue('#historySource'),'device/'+mac);
  for (const [range,max] of [[1,59],[168,167],[720,119],[24,23]]) {
    await page.click('#historyRange button[value="'+range+'"]');
    await page.waitForSelector('#historyCursor:enabled[max="'+max+'"]');
    assert.match(await page.textContent('#historyDown'),/KiB/);
  }
  await page.focus('#historyCursor');
  await page.keyboard.press('Home');
  assert.match(await page.textContent('#historyDetail'),/No readings/);
  await visit('Application Usage');
  await page.click('#usageRows summary:has-text("Unclassified")');
  assert.equal(await page.locator('#usageRows button span').textContent(),'<b>Phone</b>');
  await page.click('#usageRows button');
  await page.waitForSelector('#usageRows summary');
  assert.equal(await page.inputValue('#usageDevice'),mac);
  await page.selectOption('#usageCategory','Other');
  await page.click('#usageRange button[value="720"]');
  await page.waitForSelector('#usageDown:text("KiB")');
  assert.ok(!await page.isVisible('#usageRows button'));
  await visit('Devices');
  await page.fill('#search','Phone');
  await openDevice();
  await page.click('#deviceReports');
  await page.waitForSelector('#detailDown:text("KiB")');
  assert.equal(new URL(page.url()).hash,'#/devices/'+mac);
  assert.equal(await page.textContent('#detailName'),'<b>Phone</b>');
  assert.equal(await page.locator('#detailName b').count(),0);
  assert.match(await page.textContent('#detailFacts'),/lan0/);
  await page.waitForSelector('#detailApps li:text("Unclassified")');
  await page.click('#detailUsage');
  await page.waitForSelector('#usageRows summary');
  assert.equal(await page.inputValue('#usageDevice'),mac);
  assert.equal(await page.inputValue('#usageCategory'),'');
  await page.goBack();
  await page.click('#detailTraffic');
  await page.waitForSelector('#historyDown:text("KiB")');
  assert.equal(await page.inputValue('#historySource'),'device/'+mac);
  await page.goBack();
  await page.click('#detailTimeline');
  await page.waitForSelector('#eventSearch');
  assert.equal(await page.inputValue('#eventSearch'),mac);
  await page.goBack();
  await page.waitForSelector('#detailActions button:text-is("Schedule")');
  await page.evaluate(()=>location.hash='/devices/02:00:00:00:FF:FF');
  await page.waitForSelector('#detailName:text("no longer")');
  assert.equal(await page.locator('#detailActions button').count(),0);
  await page.click('#deviceDetail a[href="#/devices"]');
  await page.waitForSelector('#search');
  assert.equal(await page.inputValue('#search'),'Phone');
  await page.fill('#search','');
  await openDevice();
  await page.waitForSelector('#deviceShortcutSchedule');
  await page.click('#deviceShortcutSchedule');
  await page.click('#addWindow');
  await page.selectOption('#scheduleWindows fieldset:last-child select','access');
  await page.click('#scheduleForm button.primary');
  await page.waitForFunction(()=>!document.getElementById('scheduleEditor').open);
  await openDevice();
  await page.click('#deviceShortcutSchedule');
  assert.equal(await page.locator('#scheduleWindows fieldset').count(),2);
  await page.click('#scheduleWindows button');
  await page.click('#scheduleWindows button');
  await page.click('#scheduleForm button.primary');
  await page.waitForFunction(()=>!document.getElementById('scheduleEditor').open);
  await openDevice();
  await page.waitForSelector('#deviceShortcutSchedule');
  await page.getByRole('button',{name:'Block internet',exact:true}).click();
  await page.waitForSelector('#deviceDialog .deviceActionLabel:text-is("Unblock internet")');
  await closeDevice();
  await page.click('#deviceStatBlocked');
  await page.waitForSelector('#devices .deviceCard.is-blocked');
  await page.waitForSelector('#devices .blockedBadge:text("Internet blocked")');
  await openDevice();
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Quarantine',exact:true}).click();
  await page.waitForSelector('#devices .isolatedBadge');
  await page.waitForSelector('#deviceDialog .deviceActionLabel:text-is("Release quarantine")');
  await closeDevice();
  await openDevice();
  await page.getByRole('button',{name:'Release quarantine',exact:true}).click();
  await page.waitForSelector('#deviceDialog .deviceActionLabel:text-is("Unblock internet")');
  await closeDevice();
  await openDevice();
  await page.getByRole('button',{name:'Unblock internet',exact:true}).click();
  await page.waitForSelector('#deviceDialog .deviceActionLabel:text-is("Block internet")');
  await closeDevice();
  await page.waitForSelector('#devices .deviceEmpty:text("No blocked devices")');
  await page.click('#deviceStatOnline');
  await openDevice();
  await page.waitForSelector('#deviceDialog .deviceActionLabel:text-is("Block internet")');
  await closeDevice();
  await page.click('#accessTools summary');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#autoAccess');
  await page.waitForSelector('#autoAccess[aria-checked=true]');
  await page.click('#pendingAccess');
  await openDevice();
  await page.getByRole('button',{name:'Approve',exact:true}).click();
  await page.waitForSelector('#approvedAccess:text("Approved · 2")');
  await closeDevice();
  await page.click('#approvedAccess');
  await page.fill('#search','00:AB');
  await openDevice();
  const revoke=page.getByRole('button',{name:'Revoke & quarantine',exact:true});
  page.once('dialog',dialog=>dialog.dismiss());
  await revoke.click();
  page.once('dialog',dialog=>dialog.accept());
  await revoke.click();
  await page.waitForSelector('#approvedAccess:text("Approved · 1")');
  await closeDevice();
  await page.click('#pendingAccess');
  await openDevice();
  await page.getByRole('button',{name:'Approve',exact:true}).click();
  await page.waitForSelector('#approvedAccess:text("Approved · 2")');
  await closeDevice();
  await page.fill('#search','');
  await page.click('#deviceStatOnline');
  await openDevice();
  await page.click('#deviceReports');
  await page.getByText('Draft block').click();
  await page.waitForSelector('#newRule');
  assert.match(await page.inputValue('#draft'),/02:00:00:00:00:01/);
  await page.click('#newRule');
  await page.selectOption('#ruleScope',mac);
  await page.selectOption('#ruleType','port');
  await page.fill('#rulePort','8080-8090');
  await page.click('#ruleForm button.primary');
  await page.waitForSelector('#ruleRows td:text("Active")');
  await page.click('#connectionCheck summary');
  await page.selectOption('#traceMac',mac);
  await page.fill('#traceIp','192.0.2.1');
  await page.fill('#tracePort','8085');
  await page.click('#traceRun');
  await page.waitForSelector('#traceResult p:text("Rule #1")');
  await page.fill('#ruleSearch','nothing');
  await page.waitForSelector('#ruleRows td:text("No rules match")');
  await page.fill('#ruleSearch','8080');
  await page.check('#ruleAll');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#applyRules');
  await page.waitForSelector('#ruleRows td:text("Disabled")');
  await page.fill('#ruleSearch','');
  await page.click('#ruleRows button:text-is("Enable")');
  await page.click('#ruleRows button:text-is("Disable")');
  await page.waitForSelector('#ruleRows td:text("Disabled")');
  await page.click('#ruleRows button:text-is("Edit")');
  assert.equal(await page.inputValue('#rulePort'),'8080-8090');
  await page.click('#cancelRule');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#ruleRows button:text-is("Delete")');
  await page.waitForSelector('#ruleRows td:text("No live custom rules")');
  await page.click('#newRule');
  await page.selectOption('#ruleScope','intf:20');
  await page.selectOption('#ruleType','port');
  await page.fill('#rulePort','8443');
  await page.click('#ruleTiming summary');
  await page.click('#addRuleWindow');
  await page.selectOption('#ruleZone','UTC');
  await page.fill('#ruleExpires','2099-01-01T12:00');
  await page.click('#ruleForm button.primary');
  await page.waitForSelector('#ruleRows td:text("VLAN 20")');
  await page.click('#ruleRows button:text-is("Edit")');
  assert.equal(await page.inputValue('#ruleZone'),'UTC');
  assert.equal(await page.inputValue('#ruleExpires'),'2099-01-01T12:00');
  assert.equal(await page.locator('#ruleWindows fieldset').count(),1);
  await page.selectOption('#ruleScope','firewall');
  await page.click('#ruleForm button.primary');
  await page.waitForSelector('#ruleRows td:text("Firewall")');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#ruleRows button:text-is("Delete")');
  await page.waitForSelector('#ruleRows td:text("No live custom rules")');
  await page.click('#newRule');
  await page.selectOption('#ruleScope',mac);
  await page.selectOption('#ruleType','category');
  await page.selectOption('#catalogTarget','av');
  assert.match(await page.textContent('#catalogHelp'),/Netflix/);
  assert.ok(await page.isDisabled('#ruleAction'));
  await page.click('#ruleForm button.primary');
  await page.waitForSelector('#ruleRows td:text("Streaming")');
  await page.click('#ruleRows button:text-is("Edit")');
  assert.equal(await page.inputValue('#catalogTarget'),'av');
  await page.selectOption('#ruleType','app');
  await page.selectOption('#catalogTarget','roblox');
  await page.click('#ruleForm button.primary');
  await page.waitForSelector('#ruleRows td:text("Roblox")');
  await page.click('#ruleRows button:text-is("Edit")');
  await page.selectOption('#ruleType','country');
  await page.selectOption('#catalogTarget','CA');
  assert.match(await page.textContent('#catalogHelp'),/DB-IP/);
  await page.click('#ruleForm button.primary');
  await page.waitForSelector('#ruleRows td:text("Canada")');
  await page.click('#ruleRows button:text-is("Edit")');
  assert.equal(await page.inputValue('#catalogTarget'),'CA');
  await page.selectOption('#ruleType','region');
  await page.selectOption('#catalogTarget','northAmerica');
  assert.match(await page.textContent('#catalogHelp'),/Canada/);
  await page.click('#ruleForm button.primary');
  await page.waitForSelector('#ruleRows td:text("North America")');
  await visit('Geo-Blocking');
  assert.equal(await page.inputValue('#geoScope'),'firewall');
  await page.selectOption('#geoScope',mac);
  await page.selectOption('#geoType','region');
  assert.match(await page.textContent('#geoChips'),/North America/);
  await page.selectOption('#geoType','country');
  await page.check('#geoPower');
  await page.click('#geoChoose');
  await page.fill('#geoSearch','Canada');
  await page.check('#geoList input[value=CA]');
  await page.fill('#geoSearch','CN');
  await page.check('#geoList input[value=CN]');
  await page.click('#geoDone');
  await page.click('#geoApply');
  await page.click('#geoBack');
  assert.match(await page.textContent('#geoStatus'),/0 of 0/);
  await page.click('#geoApply');
  await page.click('#geoSave');
  await page.waitForSelector('#geoStatus:text("2 of 2")');
  await page.click('#geoHits .hitBadge:text("73 packets")');
  await page.waitForSelector('#hitFlow:text("192.0.2.2:443")');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#resetHits');
  await page.waitForSelector('#geoHits .hitBadge:text("0 packets")');
  assert.equal(await page.locator('#geoHits .hitBadge:text("73 packets")').count(),1);
  await page.uncheck('#geoPower');
  await page.click('#geoApply');
  await page.click('#geoSave');
  await page.waitForSelector('#geoStatus:text("0 of 2")');
  await page.selectOption('#geoScope','firewall');
  await page.check('#geoPower');
  await page.click('#geoChoose');
  await page.check('#geoList input[value=DE]');
  await page.click('#geoDone');
  await page.click('#geoApply');
  assert.match(await page.textContent('#geoSummary'),/Firewall · All devices/);
  await page.click('#geoSave');
  await page.waitForSelector('#geoStatus:text("1 of 1")');
  await page.selectOption('#geoDirection','bidirection');
  assert.match(await page.textContent('#geoCoverage'),/port forwards/);
  assert.match(await page.textContent('#geoStatus'),/0 of 0/);
  await page.check('#geoPower');
  await page.click('#geoChoose');
  await page.check('#geoList input[value=JP]');
  await page.click('#geoDone');
  await page.click('#geoApply');
  assert.match(await page.textContent('#geoSummary'),/Both directions/);
  await page.click('#geoSave');
  await page.waitForSelector('#geoHits .bar:has-text("Japan")');
  await page.selectOption('#geoDirection','outbound');
  assert.match(await page.textContent('#geoHits'),/Germany/);
  assert.doesNotMatch(await page.textContent('#geoHits'),/Japan/);
  await visit('Rules');
  const japan=page.locator('#ruleRows tr').filter({hasText:'Japan'});
  await japan.locator('button:text-is("Edit")').click();
  assert.equal(await page.inputValue('#ruleDirection'),'bidirection');
  await page.selectOption('#ruleDirection','inbound');
  await page.click('#ruleForm button.primary');
  await page.waitForSelector('#ruleRows tr:has-text("Inbound")');
  await page.waitForSelector('#ruleRows td:text("Firewall · All devices")');
  page.once('dialog',dialog=>dialog.accept());
  await page.click('#resetAllHits');
  await page.waitForSelector('#ruleResult:text("statistics reset")');
  assert.equal(await page.locator('#ruleRows .hitBadge:text("73 packets")').count(),0);
  await page.waitForSelector('#ruleRows td:text("Canada")');
  await page.waitForSelector('#ruleRows td:text("North America")');
  await page.click('#preview');
  await page.waitForSelector('#download:enabled');
  assert.equal(new URL(page.url()).hash,'#/rules');
  await page.setViewportSize({width:1366,height:768});
  assert.equal(await page.locator('#bottomNav a:visible').count(),2);
  await visit('Dashboard');
  await page.click('#cards a:nth-child(2)');
  await page.waitForSelector('#pageTitle:text("Notifications")');
  await visit('Dashboard');
  await page.click('#cards a:first-child');
  await page.waitForSelector('#devices .deviceCard');
  const deviceHeight = () => page.locator('.deviceStat').first().evaluate(n=>n.getBoundingClientRect().height);
  assert.ok(Math.abs(await deviceHeight()-95)<1);
  await visit('Settings');
  await page.click('#uiDensity [value="100"]');
  await page.reload();
  await page.waitForSelector('#uiDensity [value="100"][aria-pressed=true]');
  await visit('Devices');
  assert.equal(await deviceHeight(),100);
  await visit('Settings');
  await page.press('#uiScale','Home');
  assert.equal(await page.textContent('#scaleValue'),'85%');
  await page.press('#uiScale','End');
  assert.equal(await page.textContent('#scaleValue'),'115%');
  await page.press('#uiScale','ArrowLeft');
  await page.reload();
  await page.waitForSelector('#uiScale');
  assert.equal(await page.inputValue('#uiScale'),'114');
  await page.click('#uiDensity [value="95"]');
  await visit('Devices');
  await page.waitForSelector('#devices .deviceCard');
  assert.ok(Math.abs(await deviceHeight()-95)<1);
  const dimensions = await page.evaluate(() => ['#search','.deviceStat','.deviceCardIconWrap'].map(
    selector => document.querySelector(selector).offsetHeight));
  assert.deepEqual(dimensions,[44,100,44]);
  assert.ok(await page.locator('#devices .deviceCard').first().evaluate(card => card.offsetHeight <= 80));
  snapshot.devices.push(...Array.from({length:12},(_,i)=>({...snapshot.devices[0],
    mac:'02:AA:00:00:00:'+String(i).padStart(2,'0'),bname:'Tablet '+i})));
  await page.evaluate(()=>document.getElementById('refresh').click());
  await page.waitForSelector('#nextDevices:enabled');
  await page.click('#nextDevices');
  assert.equal(await page.locator('#devices .deviceCard').count(),1);
  await visit('Network Map');
  await page.click('.mapLan button');
  assert.equal(await page.locator('.mapLan a').count(),13);
  snapshot.interfaces.push({name:'fwv12',type:'lan',uuid:'guest',subnet:'192.168.12.1/24'},
    {name:'wan0',type:'wan',uuid:'uplink',subnet:'192.0.2.1/24'});
  snapshot.links.push({name:'wan0',state:'UP'});
  snapshot.devices[1].intf='guest';
  snapshot.devices[2].intf='missing';
  snapshot.offlineDevices=[{mac:'02:AB:00:00:00:42',bname:'Saved laptop'}];
  await page.click('#refresh');
  await page.waitForSelector('.mapWan .recent');
  assert.equal(await page.locator('.mapLan a').count(),12);
  assert.match(await page.textContent('.mapBranch:has-text("Network unknown")'),/Tablet 1/);
  assert.match(await page.textContent('.mapBranch:has-text("Saved offline")'),/Saved laptop/);
  await page.fill('#mapSearch','VLAN 12');
  assert.equal(await page.locator('.mapLan a').count(),1);
  assert.match(await page.textContent('.mapLan a'),/Tablet 0/);
  await page.fill('#mapSearch','no matching clients');
  assert.equal(await page.locator('.mapLan').count(),0);
  await page.fill('#mapSearch','');
  await visit('Devices');
  await page.fill('#search','Tablet 2');
  assert.ok(!await page.isVisible('#devicePages'));
  assert.match(await page.locator('#devices').textContent(),/Tablet 2/);
  await visit('Rules');
  await page.reload();
  await page.waitForSelector('#draft');
  assert.equal(await page.locator('#navigation [aria-current=page]').textContent(),'Rules');
  await page.click('#pageBack');
  await page.waitForSelector('#pageTitle:text("Dashboard")',{state:'attached'});
  await page.click('#menuToggle');
  await page.click('#logout');
  await page.waitForSelector('#key');
  assert.ok(!await page.isVisible('#navigation'));
  assert.equal(await page.locator('#devices .deviceCard').count(),0);
  assert.equal(await page.locator('#mapTree a').count(),0);
  assert.equal(await page.locator('#diagLog li').count(),0);
  assert.equal(await page.locator('#flows tr').count(),0);
  assert.equal(await page.locator('#usageRows details').count(),0);
  assert.equal(await page.locator('#eventRows details').count(),0);
  assert.equal(await page.locator('#speedRows tr').count(),0);
});

test('standalone FireApi launcher uses the generated administrator credential', {timeout:8000}, async t => {
  const fs = require('node:fs');
  const {spawn,execFileSync} = require('node:child_process');
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'firewalla-login-'));
  const file = dir + '/admin.sha256';
  t.after(()=>{fs.rmSync(dir,{recursive:true,force:true});});
  const key = execFileSync(process.execPath,['standalone/admin.js',file],{encoding:'utf8'}).trim().split('\n').at(-1);
  assert.equal(fs.statSync(file).mode & 0o777,0o600);
  const child = spawn('bash',['standalone/start.sh','api'],{
    env:{...process.env,CREDENTIALS_DIRECTORY:dir,STATE_DIRECTORY:dir,FIREWALLA_API_PORT:'0',FIREWALLA_REDIS_PORT:'1'},
    stdio:['ignore','pipe','pipe']
  });
  t.after(()=>child.kill());
  const [line] = await once(child.stdout,'data');
  assert.ok(fs.statSync(dir+'/flows.sqlite').size > 0);
  const base = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const login = await fetch(base+'/v1/session',{method:'POST',body:JSON.stringify({key}),
    headers:{'Content-Type':'application/json','X-Firewalla':'1',Origin:base}});
  assert.equal(login.status,204);
  const res = await fetch(base+'/dashboard/json/stats.json',{headers:{cookie:login.headers.get('set-cookie').split(';')[0]}});
  assert.equal(res.status,503);
});

test('background capture stores SSH and HTTPS for an unassigned VM regardless of link MAC',async t=>{
  const {login,request,batch,snapshot,collect} = await fixture(t);
  const ip = '192.0.2.27';
  Object.assign(snapshot.interfaces[0],{ip_address:ip,type:'unassigned',mac_address:'00:00:00:00:00:00'});
  const base = {ts:batch.checkedAt/1000-10,sp:[54394],pr:'tcp',du:1};
  batch.rows = [
    {...base,uid:'ssh',sh:'198.51.100.12',dh:ip,dp:22,ob:496,rb:4788,dmac:'02:00:00:00:00:08'},
    {...base,uid:'tls',sh:ip,dh:'203.0.113.34',dp:443,ob:1930,rb:209090,smac:'02:00:00:00:00:08',host:'ubuntu.com'},
    {...base,uid:'mdns',sh:'192.0.2.254',dh:'224.0.0.251',dp:5353,ob:8672,rb:0}
  ];
  await collect();
  snapshot.zeek = null;
  await login();
  const result = await (await request('/v1/flows/self/0')).json();
  assert.equal(result.live,false);
  assert.equal(result.flows.length,2);
  assert.equal(result.flows.find(f=>f.host==='ubuntu.com').download,209090);
  assert.equal(result.flows.find(f=>f.devicePort===22).upload,4788);
});

test('only approved ping targets and intervals can be saved and flow pages extend to 5000',async t=>{
  const {login,request} = await fixture(t);
  const cfg = {target:'8.8.8.8',minutes:1,enabled:true};
  assert.equal((await request('/v1/quality',cfg)).status,401);
  await login();
  assert.equal((await request('/v1/quality',{...cfg,target:'127.0.0.1'})).status,400);
  assert.equal((await request('/v1/quality',{...cfg,minutes:0})).status,400);
  assert.equal((await request('/v1/quality',cfg)).status,204);
  assert.deepEqual((await (await request('/v1/quality')).json()).config,cfg);
  assert.equal((await request('/v1/flows/self/4999')).status,200);
  assert.equal((await request('/v1/flows/self/5000')).status,400);
});

test('speed tests require login and an explicit request',async t=>{
  const {login,request} = await fixture(t);
  assert.equal((await request('/v1/speed',{run:true})).status,401);
  await login();
  assert.equal((await request('/v1/speed',{})).status,400);
  assert.equal((await request('/v1/speed',{run:true})).status,202);
  assert.equal((await (await request('/v1/speed')).json()).results.length,1);
});

test('only signed-in users can request Ubuntu LAN or ping and DNS tests',async t=>{
  const {login,request} = await fixture(t);
  assert.equal((await request('/v1/lan-test',{run:true})).status,401);
  assert.equal((await request('/v1/quality/run',{target:'1.1.1.1'})).status,401);
  await login();
  assert.equal((await request('/v1/lan-test',{run:true})).status,400);
  assert.equal((await request('/v1/lan-test',{run:true,peer:'10.0.0.8'})).status,202);
  assert.equal((await request('/v1/quality/run',{target:'1.1.1.1'})).status,202);
});

test('application reports require login and reveal aggregate device usage only',async t=>{
  const {request,login,collect,batch,snapshot}=await fixture(t);
  const path='/v1/app-usage/';
  assert.equal((await request(path+'24/all')).status,401);
  batch.rows[0].ts-=15;
  batch.rows[0].host='r1.googlevideo.com';
  await collect();
  snapshot.devices=[];
  await login();
  for (const invalid of ['2/all','24/self','24/invalid']) assert.equal((await request(path+invalid)).status,400);
  assert.equal((await request(path+'24/02:00:00:00:00:08')).status,404);
  for (const period of [1,24,168,720]) {
    for (const scope of ['all',mac]) {
      const report=await (await request(path+period+'/'+scope)).json();
      assert.deepEqual(report.saved,[mac]);
      const [item]=report.apps;
      assert.equal(item.name,'YouTube');
      assert.equal(item.category,'Streaming');
      assert.equal(item.download,1024);
      assert.equal(item.top[0].target,mac);
      assert.doesNotMatch(JSON.stringify(report),/googlevideo|192\.0\.2\.1/);
    }
  }
});

test('traffic history authenticates, scopes devices and rejects unsupported ranges',async t=>{
  const {request,login,collect,snapshot,batch}=await fixture(t);
  const path='/v1/traffic/24/device/'+mac;
  assert.equal((await request(path)).status,401);
  batch.rows[0].ts-=10;
  await collect();
  snapshot.devices=[];
  await login();
  assert.equal((await request('/v1/traffic/999/interface/lan0')).status,400);
  assert.equal((await request('/v1/traffic/1/device/intf:one')).status,400);
  assert.equal((await request('/v1/traffic/720/interface/missing')).status,404);
  assert.equal((await request('/v1/traffic/24/device/02:00:00:00:00:22')).status,404);
  const report=await (await request(path)).json();
  assert.deepEqual(report.saved,[mac]);
  assert.deepEqual(report.total,{download:1024,upload:48});
  assert.deepEqual(report.top,[{target:mac,...report.total}]);
  assert.equal(report.points.length,1);
  assert.doesNotMatch(JSON.stringify(report),/flow\.test/);
});

test('unassigned NIC counters produce private bandwidth history with gaps on reset',async t=>{
  const {snapshot,advance,request,login,collect} = await fixture(t);
  const {linkCounters} = require(process.cwd()+'/standalone/sensors');
  const intf = snapshot.interfaces[0];
  intf.type = 'unassigned';
  const path = '/v1/bandwidth/lan0';
  assert.equal((await request(path)).status,401);
  await login();
  const sample = async (rx,tx,ms=15000)=>{
    advance(ms);
    snapshot.observedAt+=ms;
    snapshot.links = linkCounters(snapshot.interfaces,[{ifname:'lan0',ifindex:1,operstate:'UP',
      stats64:{rx:{bytes:rx},tx:{bytes:tx}}}]);
    await collect();
  };
  await sample(100,100);
  await sample(15100,30100);
  await sample(0,10);
  await sample(2000,4000,60000);
  const {samples} = await (await request(path)).json();
  assert.equal(samples.length,1);
  assert.equal(samples[0].rx,1000);
  assert.equal(samples[0].tx,2000);
  assert.equal((await request('/v1/bandwidth/unknown')).status,404);
  await sample(5000,6000,86401000);
  await login();
  assert.deepEqual((await (await request(path)).json()).samples,[]);
});

test('authenticated quality selector excludes LAN and exposes the unassigned uplink',async t=>{
  const {snapshot,request,login} = await fixture(t);
  const path = '/v1/quality/interface/lan0';
  assert.equal((await request(path)).status,401);
  await login();
  assert.equal((await request(path)).status,404);
  snapshot.interfaces[0].type = 'unassigned';
  assert.equal((await request(path)).status,200);
  assert.equal((await request(path+'/run',{target:'1.1.1.1'})).status,202);
  assert.equal((await request(path,{target:'1.1.1.1',minutes:5,enabled:true})).status,204);
});

test('only authenticated LAN device blocks and saved offline unblocks are accepted',async t=>{
  const {request,login,snapshot,advance} = await fixture(t);
  const path = '/v1/host/'+mac+'/internet';
  const body = {blocked:true};
  assert.equal((await request(path,body)).status,401);
  await login();
  assert.equal((await request(path,body,{origin:'https://other.test'})).status,403);
  assert.equal((await request(path,{blocked:1})).status,400);
  assert.equal((await request(path,{...body,action:'allow'})).status,400);
  assert.equal((await request(path.replace(mac,'02:00:00:00:00:02'),body)).status,404);
  assert.deepEqual((await (await request(path,body)).json()).blocked,[mac]);
  snapshot.devices = [];
  assert.equal((await request(path,body)).status,404);
  assert.deepEqual((await (await request(path,{blocked:false})).json()).blocked,[]);
  advance(50000);
  assert.equal((await request(path,body)).status,503);
});

test('quarantine requires login, a LAN MAC and a boolean, with offline release',async t=>{
  const {request,login,snapshot} = await fixture(t);
  const path = '/v1/host/'+mac+'/quarantine';
  const body = {quarantined:true};
  assert.equal((await request(path,body)).status,401);
  await login();
  assert.equal((await request(path,body,{origin:'https://other.test'})).status,403);
  assert.equal((await request(path,{...body,blocked:false})).status,400);
  assert.equal((await request(path,{quarantined:1})).status,400);
  assert.equal((await request(path.replace(mac,'02:00:00:00:00:02'),body)).status,404);
  assert.deepEqual((await (await request(path,body)).json()).quarantined,[mac]);
  snapshot.devices = [];
  assert.deepEqual((await (await request('/dashboard/json/stats.json')).json()).quarantined,[mac]);
  assert.equal((await request(path,body)).status,404);
  assert.deepEqual((await (await request(path,{quarantined:false})).json()).quarantined,[]);
});

test('automatic quarantine requires login, an observed baseline and a pending MAC',async t=>{
  const {request,login} = await fixture(t);
  const path = '/v1/policy/new-devices';
  const body = {enabled:true,known:[mac]};
  assert.equal((await request(path,body)).status,401);
  await login();
  assert.equal((await request(path,body,{origin:'https://other.test'})).status,403);
  assert.equal((await request(path,{...body,enabled:'true'})).status,400);
  assert.equal((await request(path,{...body,known:['02:00:00:00:00:99']})).status,409);
  assert.deepEqual((await (await request(path,body)).json()).auto.approved,[mac]);
  const approve = target=>request('/v1/host/'+target+'/approve',{approve:true});
  assert.equal((await approve(mac)).status,404);
  assert.equal((await approve('02:00:00:00:00:AB')).status,200);
  assert.equal((await approve('02:00:00:00:00:AB')).status,404);
});

test('revocation uses saved approvals, requires login, and rejects stale or malformed requests',async t=>{
  const {request,login,snapshot} = await fixture(t);
  const path = '/v1/host/'+mac+'/revoke';
  const body = {revoke:true};
  assert.equal((await request(path,body)).status,401);
  await login();
  assert.equal((await request(path,body,{origin:'https://other.test'})).status,403);
  assert.equal((await request(path,{revoke:false})).status,400);
  assert.equal((await request(path,{...body,approve:true})).status,400);
  assert.equal((await request(path,body)).status,404);
  await request('/v1/host/'+mac+'/name',{name:'Kitchen tablet'});
  await request('/v1/policy/new-devices',{enabled:true,known:[mac]});
  snapshot.devices = [];
  const stats = await (await request('/dashboard/json/stats.json')).json();
  assert.equal(stats.savedNames[mac],'Kitchen tablet');
  const response = await request(path,body);
  assert.equal(response.status,200);
  const {auto} = await response.json();
  assert.ok(auto.pending.includes(mac));
  assert.ok(!auto.approved.includes(mac));
  assert.equal((await request(path,body)).status,404);
});

test('remembered hosts stay outside live discovery, flow matching and automatic approval',async t=>{
  const {request,login,snapshot} = await fixture(t);
  await login();
  await request('/v1/host/'+mac+'/name',{name:'Saved tablet'});
  snapshot.offlineDevices = snapshot.devices;
  snapshot.devices = [];
  const stats = await (await request('/dashboard/json/stats.json')).json();
  assert.equal(stats.offlineDevices[0].name,'Saved tablet');
  assert.equal(stats.offlineDevices[0].ipv4,undefined);
  assert.equal(stats.offlineDevices[0].saved,true);
  assert.deepEqual(stats.devices,[]);
  assert.equal((await request('/v1/policy/new-devices',{enabled:true,known:[mac]})).status,409);
});

test('ad block controls require authentication, a supported command and a valid device',async t=>{
  const {login,request}=await fixture(t);
  const path='/v1/adblock';
  assert.equal((await request(path)).status,401);
  assert.equal((await request(path,{action:'disable'})).status,401);
  assert.equal((await request(path,{action:'dnsLogs'})).status,401);
  assert.equal((await request(path,{action:'family',mac,value:'on'})).status,401);
  assert.equal((await request(path,{action:'doh',value:'google'})).status,401);
  assert.equal((await request(path,{action:'subscribe',url:'https://feed.example',name:'List'})).status,401);
  await login();
  assert.equal((await request(path,{action:'up'})).status,400);
  assert.equal((await request(path,{action:'device',mac:'bad',value:'on'})).status,400);
  assert.equal((await (await request(path)).json()).stats.day,5);
});

test('schedules require login, valid windows and an observed or scheduled device',async t=>{
  const {request,login,snapshot}=await fixture(t);
  const path='/v1/host/'+mac+'/schedule';
  const body={schedule:{zone:'UTC',windows:[{mode:'bedtime',days:[1],start:'21:00',end:'06:30'}]}};
  assert.equal((await request(path,body)).status,401);
  await login();
  assert.equal((await request(path,{schedule:{}})).status,400);
  assert.equal((await request(path.replace(mac,'02:00:00:00:00:02'),body)).status,404);
  assert.deepEqual((await (await request(path,body)).json()).schedule,body.schedule);
  snapshot.devices=[];
  assert.equal((await request(path,{schedule:null})).status,200);
});

test('group API accepts known members, protects revisions and retains offline members',async t=>{
  const {request,login,snapshot}=await fixture(t);
  const path='/v1/policy/groups';
  const value={name:'Kids',members:[mac],blocked:true,schedule:null};
  const create={revision:0,uid:null,value};
  assert.equal((await request(path,create)).status,401);
  await login();
  assert.equal((await request(path,create,{origin:'https://other.test'})).status,403);
  assert.equal((await request(path,{...create,value:{...value,members:['02:00:00:00:00:FE']}})).status,400);
  assert.equal((await request(path,create)).status,200);
  assert.equal((await request(path,create)).status,409);
  snapshot.devices=[];
  assert.equal((await request(path,{revision:1,uid:'1',value:{...value,blocked:false}})).status,200);
  assert.equal((await request(path,{revision:2,uid:'1',value:null})).status,200);
});

test('live rules enforce login, revision checks, known targets and offline deletion',async t=>{
  const {request,login,snapshot}=await fixture(t);
  const path='/v1/policy/rules';
  const value={scope:mac,action:'block',type:'domain',target:'host.example',protocol:'any',port:'',disabled:false};
  const body={revision:0,uid:null,value};
  assert.equal((await request(path,body)).status,401);
  await login();
  assert.equal((await request(path,body,{origin:'https://other.test'})).status,403);
  for (const invalid of [{scope:'tag:1'},{scope:'02:00:00:00:00:FE'},{target:'bad/name'},{action:'reject'}])
    assert.equal((await request(path,{...body,value:{...value,...invalid}})).status,400);
  assert.equal((await request(path,body)).status,200);
  assert.equal((await request(path,body)).status,409);
  snapshot.devices=[];
  assert.equal((await request(path,{revision:1,uid:'1',value:null})).status,200);
});

test('application and category blocks require known devices, groups and catalog targets',async t=>{
  const {request,login}=await fixture(t);
  const url='/v1/policy/rules';
  const value={scope:mac,type:'app',target:'youtube',action:'block',port:'',protocol:'any',disabled:false};
  const edit={revision:0,uid:null,value};
  assert.equal((await request(url,edit)).status,401);
  await login();
  for (const bad of [{scope:'tag:1'},{type:'category'},{target:'no-app'},{action:'allow'}])
    assert.equal((await request(url,{...edit,value:{...value,...bad}})).status,400);
  assert.equal((await request(url,edit)).status,200);
  assert.equal((await request('/v1/policy/groups',{revision:0,uid:null,value:{name:'Kids',members:[mac],blocked:false,schedule:null}})).status,200);
  assert.equal((await request(url,{...edit,revision:1,value:{...value,scope:'tag:1',type:'category',target:'games'}})).status,200);
});

test('Smart Queue requires login, current revision and a known scope',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/policy/qos';
  const rule={scope:mac,priority:'low',upload:2.5,download:null};
  const value={revision:0,enabled:true,upload:20,download:90,rules:[rule]};
  assert.equal((await request(path,value)).status,401);
  await login();
  assert.equal((await request(path,value,{origin:'https://other.test'})).status,403);
  assert.equal((await request(path,{...value,rules:[{...rule,scope:'tag:999'}]})).status,400);
  assert.equal((await request(path,{...value,download:'0'})).status,400);
  assert.equal((await (await request(path,value)).json()).qosActive,true);
  assert.equal((await request(path,value)).status,409);
});

test('security timeline authenticates, checks filters and works without fresh FireMain data',async t=>{
  const {request,login,advance}=await fixture(t);
  const path='/v1/security-events';
  assert.equal((await request('/v1/blocked-traffic')).status,401);
  assert.equal((await request(path)).status,401);
  await login();
  advance(60000);
  for (const params of ['priority=bogus','hours=42','kind=bogus','before=x','q=a&q=b','q='+'x'.repeat(129),'invalid=1'])
    assert.equal((await request(path+'?'+params)).status,400);
  assert.equal((await request('/v1/blocked-traffic?q=a&q=b')).status,400);
  assert.equal((await request('/v1/blocked-traffic')).status,200);
  const report=await (await request(path+'?kind=device&hours=1&q=phone')).json();
  assert.equal(report.events[0]['p.device.mac'],mac);
  assert.equal(report.counts.info,1);
  assert.equal((await (await request('/v1/alerts')).json())[0].read,false);
  assert.deepEqual((await (await request(path+'?priority=high')).json()).events,[]);
});

test('alert inbox requires login and supports acknowledgement without FireMain',async t=>{
  const {request,login,advance}=await fixture(t);
  assert.equal((await request('/v1/alerts')).status,401);
  assert.equal((await request('/v1/alerts',{id:1,through:true})).status,401);
  await login();
  advance(60000);
  const [alarm]=await (await request('/v1/alerts')).json();
  assert.equal(alarm.type,'ALARM_NEW_DEVICE');
  assert.equal(alarm.read,false);
  assert.equal((await request('/v1/alerts',{id:0,through:true})).status,400);
  assert.equal((await request('/v1/alerts',{id:alarm.aid,through:false})).status,204);
  assert.equal((await (await request('/v1/alerts')).json())[0].read,true);
});

test('quotas reject fabricated totals and unknown scopes, reconcile without browser',async t=>{
  const {request,login,batch,collect,syncQuotas}=await fixture(t);
  const url='/v1/policy/quotas',rule={scope:mac,period:'monthly',limitMB:1};
  const body={revision:0,rules:[rule]};
  assert.equal((await request(url,body)).status,401);
  await login();
  for (const bad of [{scope:'tag:2'},{limitMB:0},{period:'hourly'},{scope:'02:00:00:00:00:99'}])
    assert.equal((await request(url,{...body,rules:[{...rule,...bad}]})).status,400);
  assert.equal((await request(url,{...body,over:{}})).status,400);
  assert.equal((await request(url,body)).status,200);
  assert.equal((await request(url,body)).status,409);
  Object.assign(batch.rows[0],{dh:'8.8.8.8',rb:1000000});
  await collect();
  await syncQuotas();
  await syncQuotas();
  const data=await (await request('/dashboard/json/stats.json')).json();
  assert.equal(data.quotaUsage[0].usage,1000048);
  assert.equal(data.policies.quotas.over[mac],data.quotaUsage[0].end);
  assert.equal(data.policies.quotas.revision,2);
});

test('intrusion endpoint checks revisions and only prevents in opt-in mode',async t=>{
  const {login,request,snapshot,inspect}=await fixture(t);
  const url='/v1/policy/intrusion',edit={revision:0,mode:'prevent'};
  assert.equal((await request(url,edit)).status,401);
  await login();
  assert.equal((await request(url,{...edit,mode:'invalid'})).status,400);
  snapshot.threatBatch={interface:'lan0',checkedAt:snapshot.observedAt,attempts:Array.from({length:15},(_,i)=>
    ({mac,sh:'10.0.0.8',dh:'8.8.8.8',dp:i+1,ts:Math.floor(snapshot.observedAt/1000)}))};
  await inspect(snapshot);
  assert.equal(snapshot.scans.length,1);
  assert.equal(snapshot.containment,undefined);
  assert.equal((await request(url,edit)).status,200);
  assert.equal((await request(url,edit)).status,409);
  await inspect(snapshot);
  assert.equal(snapshot.containment.length,1);
});

test('connection checks require authentication and accept only a packet description',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/policy/diagnose';
  const q={mac,ip:'192.0.2.1',protocol:'tcp',port:443};
  assert.equal((await request(path,q)).status,401);
  await login();
  assert.equal((await request(path,q,{origin:'https://other.test'})).status,403);
  for (const bad of [{ip:'host.test'},{mac:'bad'},{port:0},{port:65536},{protocol:'any'},{file:'/tmp/x'}])
    assert.equal((await request(path,{...q,...bad})).status,400);
  const result=await request(path,q);
  assert.equal(result.status,200);
  assert.equal((await result.json()).decision,'pass');
});

test('storage settings require a session, fixed limits and explicit actions',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/storage';
  assert.equal((await request(path)).status,401);
  await login();
  assert.equal((await (await request(path)).json()).rows,500000);
  for (const body of [{action:'clear'},{action:'retention',days:0,rows:50000},
      {action:'retention',days:1,rows:600000},{action:'compact',path:'/tmp'}])
    assert.equal((await request(path,body)).status,400);
  assert.equal((await request(path,{action:'retention',days:7,rows:250000})).status,204);
  assert.equal((await (await request(path)).json()).days,7);
});

test('VLAN routes authenticate and reject an unconfirmed parent and stale edits',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/vlans',body={parent:'lan0',revision:0,original:null,item:{vid:30,name:'Lab',enabled:true}};
  assert.equal((await request(path)).status,401);
  assert.equal((await request(path,body)).status,401);
  await login();
  assert.equal((await request(path,{...body,parent:'wan0'})).status,409);
  assert.equal((await request(path,body)).status,200);
  assert.equal((await request(path,body)).status,409);
  assert.equal((await (await request(path)).json()).items[0].vid,30);
});

test('standby management requires login and rejects stale or malformed selections',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/standby',body={previous:null,backup:'wan1'};
  for (const data of [undefined,body]) assert.equal((await request(path,data)).status,401);
  await login();
  for (const invalid of [{backup:'wan1'},{...body,backup:'wan1;id'},{...body,command:'route'}])
    assert.equal((await request(path,invalid)).status,400);
  assert.equal((await request(path,{...body,backup:'lan0'})).status,409);
  assert.equal((await request(path,body)).status,200);
  assert.equal((await request(path,body)).status,409);
  assert.equal((await (await request(path)).json()).backup,'wan1');
  assert.equal((await request(path,{previous:'wan1',backup:null})).status,200);
});

test('WAN preferences authenticate, validate LAN targets and reject stale requests',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/policy/routes',body={revision:0,rules:[{scope:mac,wan:'backup'}]};
  for (const input of [undefined,body]) assert.equal((await request(path,input)).status,401);
  await login();
  assert.equal((await request(path,body)).status,409);
  await request('/v1/standby',{previous:null,backup:'wan1'});
  for (const scope of ['02:00:00:00:00:99','vlan:100','tag:99','wan0']) {
    assert.equal((await request(path,{revision:0,rules:[{scope,wan:'primary'}]})).status,400);
  }
  assert.equal((await request(path,body)).status,200);
  assert.equal((await request(path,body)).status,409);
  assert.deepEqual((await (await request(path)).json()).state.rules,body.rules);
});

test('addressing requires login, rejects malformed and stale edits, and lists reservations',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/addressing',body={revision:0,index:null,kind:'reservations',item:{lan:'lan0',mac,ip:'10.0.0.8'}};
  for (const input of [undefined,body]) assert.equal((await request(path,input)).status,401);
  await login();
  assert.equal((await request(path,{...body,revision:'0'})).status,400);
  assert.equal((await request(path,{...body,kind:'unknown'})).status,409);
  assert.equal((await request(path,body)).status,200);
  assert.equal((await request(path,body)).status,409);
  assert.deepEqual((await (await request(path)).json()).reservations,[body.item]);
});

test('NAT requires login and rejects malformed, enabled or stale additions',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/nat',body={revision:0,index:null,item:{type:'bypass',lan:'lan0',wan:'wan0',dst:'192.168.50.0/24',enabled:false}};
  for (const input of [undefined,body]) assert.equal((await request(path,input)).status,401);
  await login();
  assert.equal((await request(path,{...body,revision:'0'})).status,400);
  assert.equal((await request(path,{...body,item:{...body.item,enabled:true}})).status,409);
  assert.equal((await request(path,body)).status,200);
  assert.equal((await request(path,body)).status,409);
  assert.deepEqual((await (await request(path)).json()).items,[body.item]);
});

test('IPv6 settings require authentication, validate prefixes and reject stale writes',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/ipv6',body={...require('../firerouter/core/ipv6').empty,mode:'auto'};
  for (const input of [undefined,body]) assert.equal((await request(path,input)).status,401);
  await login();
  assert.equal((await request(path,{...body,revision:'0'})).status,400);
  assert.equal((await request(path,{...body,hint:65})).status,409);
  assert.equal((await request(path,body)).status,200);
  assert.equal((await request(path,body)).status,409);
  assert.equal((await (await request(path)).json()).settings.mode,'auto');
});

test('local DNS rejects anonymous, malformed, circular and stale updates',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/localDns',body={revision:0,index:'servers',item:['192.0.2.53']};
  for (const input of [undefined,body]) assert.equal((await request(path,input)).status,401);
  await login();
  assert.equal((await request(path,{...body,revision:'0'})).status,400);
  assert.equal((await request(path,{...body,item:['10.0.0.1']})).status,409);
  assert.equal((await request(path,body)).status,200);
  assert.equal((await request(path,body)).status,409);
  assert.deepEqual((await (await request(path)).json()).servers,body.item);
});

test('WireGuard server rejects unauthenticated changes, private key fields and stale writes',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/wgServer',body={revision:0,action:'save',value:{address:'10.199.0.1/24',endpoint:'',listenPort:55555}};
  for (const input of [undefined,body]) assert.equal((await request(path,input)).status,401);
  await login();
  assert.equal((await request(path,{...body,value:{...body.value,privateKey:'unexpected'}})).status,409);
  assert.equal((await request(path,body)).status,200);
  assert.equal((await request(path,body)).status,409);
  assert.doesNotMatch(await (await request(path)).text(),/privateKey/);
});

for (const role of ['wgClient','wgSite']) test(role+' authenticates changes and refuses browser private material',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/'+role,body={revision:0,action:'key',value:true};
  for (const input of [undefined,body]) assert.equal((await request(path,input)).status,401);
  await login();
  assert.equal((await request(path,{...body,privateKey:'unexpected'})).status,409);
  assert.equal((await request(path,body)).status,200);
  assert.equal((await request(path,body)).status,409);
  assert.doesNotMatch(await (await request(path)).text(),/privateKey|presharedKey/);
});

test('OpenVPN requires authentication and rejects stale or private dashboard writes',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/openvpn',body={role:'client',action:'save',revision:0,value:{allowedIPs:['192.0.2.0/24']}};
  for (const input of [undefined,body]) assert.equal((await request(path,input)).status,401);
  await login();
  assert.equal((await request(path,{...body,value:{...body.value,key:'secret'}})).status,409);
  assert.equal((await request(path,body)).status,200);
  assert.equal((await request(path,body)).status,409);
});

test('VPN preferences require login, a known target and a current revision',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/policy/vpn-routes',body={revision:0,defaultVpn:false,rules:[{scope:mac,state:true}]};
  for (const input of [undefined,body]) assert.equal((await request(path,input)).status,401);
  await login();
  for (const scope of ['02:00:00:00:00:99','vlan:100','tag:99','wan0'])
    assert.equal((await request(path,{...body,rules:[{scope,state:null}]})).status,400);
  assert.equal((await request(path,body)).status,200);
  assert.equal((await request(path,body)).status,409);
  assert.deepEqual((await (await request(path)).json()).state,{...body,revision:1});
});

test('wizard password signs in, preserves whitespace and authorizes named administrator keys',async t=>{
  const key=' password  ';
  const ownerDigest=require('node:child_process').execFileSync('python3',['-IB','-c',`
import sys
sys.path.insert(0,'standalone')
import wizard
wizard.getpass.getpass=lambda prompt:' password  '
print(wizard.create_password())
`],{encoding:'utf8'}).trim();
  const {request,login}=await fixture(t,{ownerKey:key,ownerDigest});
  assert.equal((await request('/v1/session',{key:key.trim()})).status,401);
  await login();
  const path='/v1/administrators';
  const {revision,current}=await (await request(path)).json();
  assert.equal(current,'owner');
  const issued=await (await request(path,{name:'alex',action:'create',key,revision})).json();
  assert.equal(issued.key.length,43);
  assert.equal((await request('/v1/session',{key:issued.key})).status,204);
});

test('owner manages local keys across restarts, session revocation and terminal recovery',async t=>{
  const fs=require('node:fs');
  const dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'admins-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const adminFile=dir+'/admins.sqlite';
  const {request,login,key}=await fixture(t,{adminFile});
  const path='/v1/administrators';
  const list=async()=> (await request(path)).json();
  assert.equal((await request(path)).status,401);
  await login();
  const change=async(action,extra={})=>request(path,{action,name:'alex',revision:(await list()).revision,key,...extra});
  assert.equal((await change('create',{key:'wrong'})).status,403);
  assert.equal((await change('remove',{name:'owner'})).status,400);
  assert.equal((await change('create',{name:'../root'})).status,400);
  const initial=(await list()).revision;
  const issued=await (await change('create')).json();
  assert.equal(issued.key.length,43);
  assert.ok(!fs.readFileSync(adminFile).includes(issued.key));
  assert.equal((await change('remove',{revision:initial})).status,409);
  assert.equal((await change('create')).status,409);
  const other=async k=>(await request('/v1/session',{key:k})).headers.get('set-cookie')?.split(';')[0];
  const cookie=await other(issued.key);
  assert.ok(cookie);
  assert.equal((await request(path,{action:'remove',name:'alex',key},{cookie})).status,403);
  const view=await (await request(path,undefined,{cookie})).json();
  assert.deepEqual(view.items.map(a=>a.name),['alex']);
  assert.ok(!JSON.stringify(view).includes('hash'));
  const active=async cookie=>(await request(path,undefined,{cookie})).status;
  const second=await other(issued.key);
  await request(path,{action:'logoutOthers'},{cookie});
  assert.equal(await active(second),401);
  assert.equal(await active(cookie),200);
  await change('disconnect');
  assert.equal(await active(cookie),401);
  const before=await other(issued.key);
  const replacement=await (await change('rotate')).json();
  assert.equal(await active(before),401);
  assert.equal(await other(issued.key),undefined);
  const current=await other(replacement.key);
  assert.ok(current);
  await change('remove');
  assert.equal(await active(current),401);
  assert.equal(await other(replacement.key),undefined);
  const next=await (await change('create')).json();
  const restarted=await fixture(t,{adminFile,ownerKey:key});
  assert.equal((await restarted.request('/v1/session',{key:next.key})).status,204);
  const reset=await fixture(t,{adminFile});
  await reset.login();
  for(const old of [next.key,key]) assert.equal((await reset.request('/v1/session',{key:old})).status,401);
});

test('owner password rotation persists, revokes owner sessions and preserves named keys',async t=>{
  const fs=require('node:fs'), {replaceOwner}=require(process.cwd()+'/standalone/policies');
  const dir=fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'rotation-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=dir+'/admin.sha256', adminFile=dir+'/admins.sqlite';
  const ownerPassword=input=>replaceOwner(input,file);
  const {request,login,key}=await fixture(t,{adminFile,ownerPassword});
  fs.writeFileSync(file,createHash('sha256').update(key).digest('hex'),{mode:0o600});
  const path='/v1/administrators', session='/v1/session';
  const revision=async fn=>(await (await fn(path)).json()).revision;
  await login();
  const second=await request(session,{key});
  const extra={cookie:second.headers.get('set-cookie').split(';')[0]};
  const named=await (await request(path,{action:'create',name:'alex',key,revision:await revision(request)})).json();
  const member=await request(session,{key:named.key});
  const headers={cookie:member.headers.get('set-cookie').split(';')[0]};
  const password='new owner password';
  const change={action:'password',key,password,confirm:password,revision:await revision(request)};
  assert.equal((await request(path,change,headers)).status,403);
  assert.equal((await request(path,{...change,confirm:'other'})).status,400);
  assert.equal((await request(path,{...change,password:'short',confirm:'short'})).status,400);
  assert.equal((await request(path,{...change,key:'wrong'})).status,403);
  assert.equal((await request(path,change)).status,204);
  for (const h of [extra,{}]) assert.equal((await request(path,undefined,h)).status,401);
  assert.equal((await request(path,undefined,headers)).status,200);
  assert.equal((await request(session,{key})).status,401);
  assert.equal((await request(session,{key:password})).status,204);
  const ownerDigest=fs.readFileSync(file,'utf8').trim();
  assert.match(ownerDigest,/^scrypt-v1:/);
  assert.equal(fs.statSync(file).mode&0o777,0o600);
  assert.throws(()=>ownerPassword({current:key,next:ownerDigest}));
  const restart=await fixture(t,{ownerDigest,ownerKey:password,adminFile,ownerPassword});
  await restart.login();
  assert.equal((await restart.request(session,{key:named.key})).status,204);
  const next='another secure password';
  assert.equal((await restart.request(path,{action:'password',revision:await revision(restart.request),
    key:password,password:next,confirm:next})).status,204);
  assert.equal((await restart.request(session,{key:next})).status,204);
});

test('statistics reset requires a session, a current revision and an existing rule',async t=>{
  const {request,login}=await fixture(t);
  const path='/v1/policy/rules/reset';
  assert.equal((await request(path,{uid:'all',revision:0})).status,401);
  await login();
  assert.equal((await request(path,{uid:'all',revision:1})).status,409);
  assert.equal((await request(path,{uid:'missing',revision:0})).status,400);
  assert.equal((await request(path,{uid:'all',revision:0})).status,200);
});

test('authenticated exposure distinguishes saved forwards from retained inbound LAN traffic',async t=>{
  const {login,request,batch,snapshot}=await fixture(t);
  const url='/v1/exposure';
  assert.equal((await request(url)).status,401);
  await login();
  batch.rows.push({...batch.rows[0],sh:'8.8.8.8',smac:undefined,dh:'10.0.0.8',dmac:mac});
  const report=await (await request(url)).json();
  assert.equal(report.capture,'lan0');
  assert.deepEqual(report.forwards,[]);
  assert.equal(report.traffic.total,1);
  assert.equal(report.traffic.items[0].port,443);
  assert.equal(report.traffic.items[0].target,mac);
  assert.deepEqual(report.leases.map(l=>l.lan),['lan0']);
  snapshot.zeek.state='stale';
  const stale=await (await request(url)).json();
  assert.equal(stale.capture,null);
  assert.deepEqual(stale.traffic,report.traffic);
});

test('LAN extra time follows an observed limit and requires approval, with no client-chosen MAC',async t=>{
  const {batch,request,login,collect}=await fixture(t);
  batch.rows[0].host='www.youtube.com';
  batch.rows[0].du=0;
  await collect();
  const path='/v1/budgets',ask='/v1/time-request',headers={'x-openwalla-lan':'10.0.0.8'};
  assert.equal((await request(path)).status,401);
  assert.equal((await request('/v1/notifications')).status,401);
  assert.equal((await request(ask,{app:'youtube'})).status,403);
  await login();
  assert.equal((await request('/v1/wake',{mac,lan:'wan0'})).status,400);
  assert.equal((await request('/v1/wake',{mac,lan:'lan0'})).status,200);
  assert.equal((await request('/v1/wake',{mac,lan:'lan0'})).status,429);
  assert.equal((await request(path,{revision:0,rules:[{scope:mac,type:'app',target:'youtube',minutes:1}]})).status,204);
  assert.equal((await request(ask,{app:'netflix'},headers)).status,403);
  assert.equal((await request(ask,{app:'youtube',mac:'spoofed'},headers)).status,202);
  const state=await (await request(path)).json();
  assert.equal(state.pending[0].mac,mac);
  assert.equal(state.rules[0].used,1);
  const approval={revision:1,id:state.pending[0].id,minutes:15};
  assert.equal((await request(path,approval,{cookie:''})).status,401);
  assert.equal((await request(path,approval)).status,204);
  const result=await (await request(path)).json();
  assert.equal(result.pending.length,0);
  assert.equal(result.grants[0].app,'youtube');
});
