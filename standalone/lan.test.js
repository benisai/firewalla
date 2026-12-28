'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {binding,site,lan} = require(process.cwd()+'/standalone/lan');
const nic = {name:'eth0',ip:'10.0.1.2'};

test('binding requires a current assigned private LAN or one unassigned NIC',()=>{
  const select = (type,ip=nic.ip,others=[],at=1000)=>binding({observedAt:at,
    interfaces:[{name:nic.name,type,ip_address:ip},...others]}, {eth0:[{address:ip}]},1000);
  assert.deepEqual(select('lan'),nic);
  assert.deepEqual(select('unassigned'),nic);
  assert.equal(select('wan'),null);
  assert.equal(select('unassigned',nic.ip,[{type:'wan'}]),null);
  assert.equal(select('lan','203.0.113.2'),null);
  assert.equal(select('lan',nic.ip,[],-60000),null);
});

test('link is single-use, bound to one address and closes on role change',async()=>{
  let current = nic, closed = false;
  const keys = new Map([['firewalla:standalone:speed:alive','1']]);
  const call = async (cmd,key,...args)=>{
    if (cmd==='get') return keys.get(key)??null;
    if (cmd==='del') return keys.delete(key);
    if (cmd==='set' && args.includes('NX') && keys.has(key)) return null;
    keys.set(key,args[0]); return 'OK';
  };
  const mock = ()=>({listen:(port,ip)=>{
    assert.equal(ip,nic.ip);
    const server = new (require('node:events').EventEmitter)();
    server.close=()=>{closed=true;};
    server.closeAllConnections=()=>{};
    process.nextTick(()=>server.emit('listening'));
    return server;
  }});
  const task = lan(call,mock,()=>current);
  try {
    assert.equal(await task.queue(),202);
    assert.equal(await task.queue(),409);
    await task.tick();
    assert.match((await task.read()).url,/^http:\/\/10\.0\.1\.2:8839\/[a-f0-9]{48}\/$/);
    current = null;
    await task.tick();
    assert.ok(closed);
    assert.equal((await task.read()).url,null);
    current = nic;
    assert.equal(await task.queue(),202);
    await task.tick();
    await task.cancel();
    await task.tick();
    assert.equal((await task.read()).pending,false);
  } finally { task.close(); }
});

async function fixture(t) {
  const results = [];
  const server = site('ticket',async result=>results.push(result),ip=>ip==='127.0.0.1').listen(0,'127.0.0.1');
  t.after(()=>{server.close();server.closeAllConnections();});
  await once(server,'listening');
  const origin = 'http://127.0.0.1:'+server.address().port;
  const base = origin+'/ticket/';
  const post=(path,body,source=origin)=>fetch(base+path,{method:'POST',headers:{origin:source,'content-type':'application/json'},body:JSON.stringify(body)});
  return {origin,base,post,results};
}

test('test-only listener checks token, origin, transfer bounds and results',async t=>{
  const {origin,base,post,results} = await fixture(t);
  assert.equal((await fetch(origin+'/dashboard/')).status,404);
  assert.equal((await fetch(base+'garbage?ckSize=8')).status,403);
  assert.equal((await post('begin',{},'https://other.invalid')).status,403);
  assert.equal((await post('begin',{})).status,204);
  assert.equal((await post('begin',{})).status,409);
  assert.equal((await fetch(base+'garbage?ckSize=1024')).status,400);
  assert.equal((await post('finish',{download:'bad'})).status,400);
  assert.equal((await post('finish',{cancel:true})).status,204);
  assert.deepEqual(results,[null]);
  assert.equal((await fetch(base+'empty')).status,403);
});

if (process.env.FIREWALLA_BROWSER_TEST==='1') test('original LAN worker measures browser transfers and saves results',{timeout:35000},async t=>{
  const {base,results} = await fixture(t);
  const browser = await require('playwright').chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844}});
  page.on('pageerror',e=>console.error(e.message));
  page.on('response',res=>{if(res.status()>=400) console.error(res.status(),res.url().split('?')[0]);});
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:5,downloadThroughput:4000000,uploadThroughput:4000000});
  await page.goto(base);
  await page.click('#run');
  await page.waitForSelector('#run[hidden]',{state:'attached',timeout:26000});
  await page.waitForTimeout(300);
  assert.match(await page.textContent('#state'),/Complete/);
  assert.ok(results[0].download>0 && results[0].upload>0);
});
