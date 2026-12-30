'use strict';

const fs=require('node:fs');
const {spawn,execFileSync}=require('node:child_process');
const {isIPv4}=require('node:net');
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
    if (!line || line.startsWith('#')) continue;
    const m=/^server=\/([^/]+)\/(#?)$/.exec(line);
    if (!m || !valid(m[1])) throw Error('Invalid DNS rule');
    sets[m[2]?'allow':'block'].push('*.'+m[1]);
  }
  const packet=args=>'*'+args.length+'\r\n'+args.map(x=>'$'+Buffer.byteLength(x)+'\r\n'+x+'\r\n').join('');
  const out=[packet(['MULTI']),packet(['DEL','fw:block','fw:allow'])];
  for (const [key,list] of Object.entries(sets))
    for (let i=0;i<list.length;i+=1000) out.push(packet(['SADD','fw:'+key,...list.slice(i,i+1000)]));
  return out.join('')+packet(['EXEC']);
}

function parse(line) {
  const m=/^(?:dnsmasq\[\d+\]: )?\[ACL\]\[Blocked\]ts=(\d+) mac=([\da-f:]{17}) sh=(\S+) sh6= dn=(\S+) lbl=(adblock|adblock_strict_block) pid=-?\d+$/i.exec(line);
  if (!m || !isIPv4(m[3]) || !valid(m[4].toLowerCase())) return;
  const mac=m[2].toUpperCase();
  return {ts:Number(m[1]),mac:/^(?:[0-9A-F][02468ACE]:)(?:[0-9A-F]{2}:){4}[0-9A-F]{2}$/.test(mac) &&
    mac!=='00:00:00:00:00:00' ? mac : m[3],src:m[3],domain:m[4].toLowerCase()};
}

async function start() {
  const gateway=fs.readFileSync('/run/firewalla-dns-policy/plain.conf','utf8').match(/^listen-address=(.+)$/m)?.[1];
  fs.writeFileSync(dir+'native.conf',config(gateway));
  const env={...process.env};
  delete env.NOTIFY_SOCKET;
  function launch(bin,args) {
    const child=spawn(bin,args,{env,stdio:['ignore','ignore','pipe']});
    child.on('exit',()=>{ console.error(bin+' stopped'); process.exit(1); });
    return child;
  }
  launch('/usr/bin/redis-server',['--port','0','--unixsocket',socket,'--unixsocketperm','700',
    '--save','','--appendonly','no','--dir',dir]).stderr.resume();
  for (let i=0;i<100 && !fs.existsSync(socket);i++) await delay(50);
  let stamp,seq=0,verified=false;
  const id=randomUUID();
  const rows=[];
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
  const dns=launch('/opt/firewalla/bin/dnsmasq-firewalla',['--keep-in-foreground','--conf-file='+dir+'native.conf']);
  require('node:readline').createInterface({input:dns.stderr}).on('line',line=>{
    const hit=parse(line);
    if (!hit) return;
    if (hit.domain===probe) { if (hit.src===gateway) verified=true; return; }
    if (hit.src===gateway) return;
    rows.push({...hit,id:id+'-'+(++seq)});
    if (rows.length>8192) rows.splice(0,1024);
  });
  async function check() {
    for (const transport of ['+notcp','+tcp']) {
      verified=false;
      const reply=execFileSync('/usr/bin/dig',['-r','@'+gateway,'-p','1054','+time=2','+tries=2',transport,probe+'.','A'],{encoding:'utf8',timeout:6000});
      for (let i=0;i<20 && !verified;i++) await delay(50);
      if (!verified || !reply.includes('status: NXDOMAIN,')) throw Error('Native DNS ACL check failed');
    }
  }
  await delay(500);
  await check();
  function snapshot() {
    const checkedAt=Date.now();
    while (rows.length && rows[0].ts<checkedAt/1000-60) rows.shift();
    fs.writeFileSync(dir+'hits.tmp',JSON.stringify({gateway,checkedAt,rows}),{mode:0o640});
    fs.renameSync(dir+'hits.tmp',dir+'hits.json');
  }
  snapshot();
  execFileSync('/usr/bin/systemd-notify',['--ready']);
  for (let cycle=1;;cycle++) {
    await delay(2000);
    const changed=load();
    if (changed) dns.kill('SIGHUP');
    if (changed || cycle%15===0) await check();
    snapshot();
  }
}
module.exports={commands,parse,config,probe};
if (require.main===module) start().catch(err=>{console.error(err.message);process.exit(1);});
