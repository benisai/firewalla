'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {once} = require('node:events');
const {createHash, randomBytes} = require('node:crypto');
process.env.FIREWALLA_STANDALONE = '1';
const {createApp} = require(process.cwd() + '/api/app-local');
const mac = '02:00:00:00:00:01';

async function fixture(t) {
  const key = randomBytes(32).toString('base64url');
  const digest = createHash('sha256').update(key).digest('hex');
  const names = {};
  const snapshot = {observedAt:Date.now(),interfaces:[{name:'lan0',type:'lan',uuid:'one',ip_address:'10.0.0.1',subnet:'10.0.0.1/24'}],
    zeek:{state:'running',interface:'lan0'},devices:[{mac,intf:'one',bname:'<b>Phone</b>',ipv4:'10.0.0.8',status:'recent'}],links:[],policies:{rules:2}};
  let now = snapshot.observedAt;
  const batch = {interface:'lan0',checkedAt:now,rows:[{
    ts:now/1000,du:1,sh:'10.0.0.8',smac:mac,dh:'192.0.2.1',sp:[55555],dp:443,pr:'tcp',
    host:'flow.test',ob:48,rb:1024
  }]};
  const app = createApp({digest,now:()=>now,readFlows:async()=>batch,store:{
    snapshot:async()=>JSON.stringify(snapshot), names:async()=>names,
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
  return {url, key, login, request, batch, snapshot, advance:ms=>{now+=ms;}};
}

test('public assets are local, data requires login, cross-origin writes denied', async t => {
  const {request,login,key} = await fixture(t);
  const html = await (await request('/dashboard/')).text();
  assert.match(html,/Administrator key/);
  assert.doesNotMatch(html,/https?:\/\/cdn|10\.0\.0\.8/);
  for (const path of ['/dashboard/css/bootstrap.min.css','/dashboard/css/local.css','/dashboard/js/local.js'])
    assert.equal((await request(path)).status,200);
  for (const path of ['/dashboard/json/stats.json','/v1/host/all','/v1/system/status','/v1/flows/self'])
    assert.equal((await request(path)).status,401);
  assert.equal((await request('/v1/session',{key},{origin:'https://example.org'})).status,403);
  assert.equal((await request('/v1/session',{key},{'X-Firewalla':''})).status,403);
  await login();
  assert.equal((await request('/v1/encipher')).status,404);
  assert.equal((await request('/v1/session/logout',{})).status,204);
  assert.equal((await request('/v1/host/all')).status,401);
  assert.ok(!Object.keys(require.cache).some(p=>/\/(encipher\/|lib\/Bone\.js|CloudWrapper\.js)/.test(p)));
});

test('flows require a current snapshot and matching capture interface',async t=>{
  const {login,request,batch,snapshot} = await fixture(t);
  await login();
  const url = '/v1/flows/'+encodeURIComponent(mac);
  assert.equal((await (await request(url)).json()).flows[0].download,1024);
  assert.deepEqual((await (await request('/v1/flows/self')).json()).flows,[]);
  assert.equal((await request('/v1/flows/unknown')).status,404);
  batch.checkedAt -= 60000;
  assert.equal((await request(url)).status,503);
  snapshot.interfaces[0].type = 'wan';
  assert.equal((await request(url)).status,409);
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

test('login throttling expires after a minute', async t => {
  const {request,advance,login} = await fixture(t);
  for(let i=0;i<5;i++) assert.equal((await request('/v1/session',{key:'wrong'})).status,401);
  assert.equal((await request('/v1/session',{key:'wrong'})).status,429);
  advance(60001);
  await login();
});

if (process.env.FIREWALLA_BROWSER_TEST === '1') test('browser sign-in, safe device labels, draft and logout', async t => {
  const {url,key} = await fixture(t);
  const browser = await require('playwright').chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(4000);
  await page.goto(url);
  await page.fill('#key',key);
  await page.click('#login button');
  await page.waitForSelector('#devices tr');
  assert.equal(await page.locator('#devices td').first().textContent(),'<b>Phone</b>');
  assert.equal(await page.locator('#devices b').count(),0);
  await page.getByRole('button',{name:'Flows',exact:true}).click();
  await page.waitForSelector('#flows tr');
  assert.match(await page.locator('#flows').textContent(),/flow.test/);
  assert.match(await page.locator('#flowSummary').textContent(),/48 B sent · 1.0 KiB received/);
  await page.getByText('Draft block').click();
  await page.click('#preview');
  await page.waitForSelector('#download:enabled');
  await page.click('#logout');
  await page.waitForSelector('#key');
  assert.equal(await page.locator('#devices tr').count(),0);
  assert.equal(await page.locator('#flows tr').count(),0);
});

test('standalone FireApi launcher uses the generated administrator credential', {timeout:8000}, async t => {
  const fs = require('node:fs');
  const {spawn,execFileSync} = require('node:child_process');
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(),'firewalla-login-'));
  const file = dir + '/admin.sha256';
  t.after(()=>{fs.rmSync(file,{force:true});fs.rmdirSync(dir);});
  const key = execFileSync(process.execPath,['standalone/admin.js',file],{encoding:'utf8'}).trim().split('\n').at(-1);
  assert.equal(fs.statSync(file).mode & 0o777,0o600);
  const child = spawn('bash',['standalone/start.sh','api'],{
    env:{...process.env,CREDENTIALS_DIRECTORY:dir,FIREWALLA_API_PORT:'0',FIREWALLA_REDIS_PORT:'1'},
    stdio:['ignore','pipe','pipe']
  });
  t.after(()=>child.kill());
  const [line] = await once(child.stdout,'data');
  const base = String(line).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const login = await fetch(base+'/v1/session',{method:'POST',body:JSON.stringify({key}),
    headers:{'Content-Type':'application/json','X-Firewalla':'1',Origin:base}});
  assert.equal(login.status,204);
  const res = await fetch(base+'/dashboard/json/stats.json',{headers:{cookie:login.headers.get('set-cookie').split(';')[0]}});
  assert.equal(res.status,503);
});
