'use strict';

const fs=require('node:fs');
const {spawn,execFileSync}=require('node:child_process');
const {isIPv4,isIPv6}=require('node:net');
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const {isLocalDomainSuffixValid:valid}=require('../util/domainRules');
const dir='/run/firewalla-dns-native/';
const socket=dir+'redis.sock';
const file='/etc/firewalla/adblock/servers';
const probe='firewalla-acl-probe.invalid';

function config(gateway) {
  if (!isIPv4(gateway)) throw Error('Invalid gateway');
  return ['port=1054','listen-address='+gateway,'bind-interfaces','no-hosts','no-resolv',
    'pid-file=','log-facility=-','mac-address-tag=%FF:FF:FF:FF:FF:FF$adblock',
    'redis-match=/fw:block/$adblock','redis-match-high=/fw:allow/#$adblock',
    'server='+gateway+'#53',''].join('\n');
}

// Firewalla Redis wildcard members include the apex. Publish both lists together.
function commands(text) {
  const sets={block:['*.'+probe],allow:[]};
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('#') || (line.startsWith('server=') && isIPv6(line.slice(7))) || /^server=[\d.]+(?:#\d+)?$/.test(line)) continue;
    const m=/^server=\/([^/]+)\/(#?)$/.exec(line);
    if (!m || !valid(m[1])) throw Error('Invalid DNS rule');
    sets[m[2]?'allow':'block'].push('*.'+m[1]);
  }
  return batch(sets);
}
function batch(sets) {
  const packet=args=>'*'+args.length+'\r\n'+args.map(x=>'$'+Buffer.byteLength(x)+'\r\n'+x+'\r\n').join('');
  const out=[packet(['MULTI']),packet(['DEL',...Object.keys(sets).map(k=>'fw:'+k)])];
  for (const [key,list] of Object.entries(sets))
    for (let i=0;i<list.length;i+=1000) out.push(packet(['SADD','fw:'+key,...list.slice(i,i+1000)]));
  return out.join('')+packet(['EXEC']);
}

const audit=require('../sensor/dnsAuditCore');
const family=require('./family');
const bypass=require('./bypass');

function decision(line) {
  const m=/^(?:dnsmasq\[\d+\]: )?\[ACL\]\[(Blocked|Allowed)\](ts=\d+ mac=[\da-fA-F:]{17} sh=[\d.]+ sh6= dn=[\w.-]+(?: lbl=\w+)? pid=-?\d+)$/.exec(line);
  if (!m) return;
  const r=audit.fields({ac:m[1]==='Blocked'?'block':'allow',type:'dns',ct:1},m[2].split(' '));
  if (!isIPv4(r.sh) || !valid(r.dn) || !Number.isSafeInteger(r.ts) ||
      (r.ac==='block' && !['adblock','family','bypass'].includes(r.reason))) return;
  if (!/^[0-9A-F][02468ACE](?::[0-9A-F]{2}){5}$/.test(r.mac) || r.mac==='00:00:00:00:00:00') r.mac=r.sh;
  return r;
}
function hit(r) {
  if (r?.ac==='block' && r.reason==='adblock') return {ts:r.ts,mac:r.mac,src:r.sh,domain:r.dn};
}
function parse(line) { return hit(decision(line)); }

// Use the appliance's system sorted sets in the resolver's private, volatile Redis.
// The dashboard imports overlapping snapshots so a worker restart can catch up.
function publish(client,events,now) {
  const multi=client.multi();
  for (const r of events)
    multi.zadd(audit.key('system','dns',null,r.ac==='block'),r._ts,JSON.stringify(r));
  for (const block of [false,true]) {
    const key=audit.key('system','dns',null,block);
    multi.zremrangebyscore(key,'-inf',now-60);
    multi.zremrangebyrank(key,0,-8193);
    multi.zrange(key,0,-1);
  }
  return new Promise((resolve,reject)=>multi.exec((err,result)=>{
    if (err) return reject(err);
    try {
      const all=result.slice(-6);
      if (all.some(r=>r instanceof Error)) throw Error('DNS audit unavailable');
      resolve([...all[2],...all[5]].map(x=>JSON.parse(x)));
    } catch (e) { reject(e); }
  }));
}

async function start() {
  const gateway=fs.readFileSync('/run/firewalla-dns-policy/plain.conf','utf8').match(/^listen-address=(.+)$/m)?.[1];
  const env={...process.env};
  delete env.NOTIFY_SOCKET;
  function launch(bin,args,name='native') {
    const child=spawn(bin,args,{env,stdio:['ignore','ignore','pipe']});
    child.once('exit',(_,signal)=>{
      if (name==='native') { console.error(bin+' stopped'); process.exit(1); }
      if (children.get(name)?.child===child) children.delete(name);
      if (signal!=='SIGTERM') console.error(name+' stopped, retrying');
    });
    return child;
  }
  launch('/usr/bin/redis-server',['--port','0','--unixsocket',socket,'--unixsocketperm','700',
    '--save','','--appendonly','no','--dir',dir]).stderr.resume();
  for (let i=0;i<100 && !fs.existsSync(socket);i++) await delay(50);
  let stamp,seq=0,verified=false;
  const id=randomUUID();
  const pending=[];
  const client=require('redis').createClient({path:socket,enable_offline_queue:false});
  client.on('error',()=>console.error('DNS audit Redis unavailable'));
  function load() {
    const st=fs.statSync(file);
    if (st.size>24*1024*1024) throw Error('List too large');
    if (stamp===st.ino+':'+st.mtimeMs) return false;
    execFileSync('/usr/bin/redis-cli',['-s',socket,'--pipe'],{
      input:commands(fs.readFileSync(file,'utf8')),timeout:20000});
    stamp=st.ino+':'+st.mtimeMs;
    return true;
  }
  load();
  function listen(name,body) {
    const path=dir+name+'.conf';
    fs.writeFileSync(path,body);
    const child=launch('/opt/firewalla/bin/dnsmasq-firewalla',['--keep-in-foreground','--conf-file='+path],name);
    require('node:readline').createInterface({input:child.stderr}).on('line',line=>{
      const r=decision(line);
      if (!r) return;
      if (r.dn===probe) { if (name==='native' && r.ac==='block' && r.sh===gateway) verified=true; return; }
      if (r.sh===gateway || r.dn===family.probe || r.dn===bypass.probe || pending.length>=16384) return;
      pending.push({...r,_ts:Date.now()/1000,id:id+'-'+(++seq)});
    });
    return child;
  }
  const dns=listen('native',config(gateway));
  const children=new Map();
  let bypassStamp,familyStamp,safeStamp,addresses;
  async function syncFamily(changed) {
    const stamps=family.status();
    const bypassChanged=stamps.bypass!==bypassStamp;
    if (bypassChanged) {
      let names;
      try { names=bypass.domains(stamps.bypass?fs.readFileSync(family.files.bypass,'utf8'):undefined); }
      catch {
        console.error('Invalid bypass cache, retaining local rules');
        if (bypassStamp===undefined) names=bypass.domains();
      }
      if (names) execFileSync('/usr/bin/redis-cli',['-s',socket,'--pipe'],{
        input:batch({bypass:Array.from(names,n=>'*.'+n)}),timeout:10000});
      bypassStamp=stamps.bypass;
    }
    const adultChanged=stamps.family && stamps.family!==familyStamp;
    if (adultChanged) {
      const names=require('./adblock').domains(fs.readFileSync(family.files.family,'utf8'),true);
      const input=batch({family:['*.'+family.probe,...Array.from(names,n=>'*.'+n)]});
      execFileSync('/usr/bin/redis-cli',['-s',socket,'--pipe'],{input,timeout:30000});
      familyStamp=stamps.family;
    }
    if (stamps.safeSearch && stamps.safeSearch!==safeStamp) {
      const next=JSON.parse(fs.readFileSync(family.files.safeSearch,'utf8'));
      family.redirects(next);
      addresses=next;
      safeStamp=stamps.safeSearch;
    }
    for (const mask of [1,2,3]) {
      if (((mask&1) && !familyStamp) || ((mask&2) && !addresses)) continue;
      for (const filtered of [false,true]) {
        const key='family-'+family.port(mask,filtered);
        const body=family.config(gateway,mask,filtered,addresses);
        const old=children.get(key);
        if (old?.body===body) {
          if (changed || adultChanged || bypassChanged) old.child.kill('SIGHUP');
          continue;
        }
        if (old) {
          const exit=require('node:events').once(old.child,'exit');
          old.child.kill('SIGTERM');
          await exit;
        }
        children.set(key,{body,child:listen(key,body)});
      }
    }
  }
  async function check() {
    for (const transport of ['+notcp','+tcp']) {
      verified=false;
      const reply=execFileSync('/usr/bin/dig',['-r','@'+gateway,'-p','1054','+time=2','+tries=2',transport,probe+'.','A'],{encoding:'utf8',timeout:6000});
      for (let i=0;i<20 && !verified;i++) await delay(50);
      if (!verified || !reply.includes('status: NXDOMAIN,')) throw Error('Native DNS ACL check failed');
    }
  }
  try { await syncFamily(false); }
  catch (err) { console.error('Family DNS startup failed:',err.message); }
  await delay(500);
  await check();
  async function snapshot() {
    const checkedAt=Date.now();
    let events=[];
    try { events=await publish(client,pending.splice(0),checkedAt/1000); }
    catch { console.error('DNS audit snapshot unavailable'); return; }
    const rows=events.filter(r=>r.ac==='block' && r.reason==='adblock').map(r=>({...hit(r),id:r.id}));
    fs.writeFileSync(dir+'hits.tmp',JSON.stringify({gateway,checkedAt,rows,events}),{mode:0o640});
    fs.renameSync(dir+'hits.tmp',dir+'hits.json');
  }
  await snapshot();
  execFileSync('/usr/bin/systemd-notify',['--ready']);
  let hostsStamp;
  for (let cycle=1;;cycle++) {
    await delay(2000);
    const hosts=fs.statSync('/run/firewalla-network/local.hosts',{throwIfNoEntry:false});
    const changed=load() || hostsStamp!==hosts?.mtimeMs;
    hostsStamp=hosts?.mtimeMs;
    if (changed) dns.kill('SIGHUP');
    try { await syncFamily(changed); }
    catch (err) { console.error('Family DNS reload failed:',err.message); }
    if (changed || cycle%15===0) await check();
    await snapshot();
  }
}
module.exports={commands,parse,decision,publish,config,probe};
if (require.main===module) start().catch(err=>{console.error(err.message);process.exit(1);});
