'use strict';

// Stock dnsmasq reads server-only rules at startup and on SIGHUP.
// Nothing from a downloaded file is accepted as a dnsmasq directive.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {isIP} = require('node:net');
const {selectLists,enabledLists,systemEnabled,publish} = require('../sensor/adblockCore');
const {isLocalDomainSuffixValid,isReservedLocalHostname} = require('../util/domainRules');
const feed = 'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/multi-onlydomains.txt';
const root = '/etc/firewalla/adblock';
const max = 24*1024*1024;
const subscriptions=require('./subscriptions');
const catalog = {normal:{default:true},custom:{default:true}};

function domains(text, remote=false) {
  const result = new Set();
  if (Buffer.byteLength(text)>max) throw Error('List too large');
  let i = 0;
  for (const match of text.matchAll(/[^\n]+|\n/g)) {
    const line = match[0];
    if (line==='\n') { i++; continue; }
    const name = line.trim().toLowerCase().replace(/\.$/,'');
    if (!line.trim() || name.startsWith('#')) continue;
    if (!isLocalDomainSuffixValid(name) || !name.includes('.') || name.startsWith('-') || isIP(name) ||
        /\.(?:lan|localhost|local|arpa|[0-9]+)$/.test(name) || name==='fire.walla' ||
        (isReservedLocalHostname(name) && !name.startsWith('localhost.')))
      throw Error('Invalid domain on line '+(i+1));
    result.add(name);
    if (result.size>(remote==='subscription'?250000:remote ? 500000 : 50000)) throw Error('Too many domains');
  }
  if (remote===true) {
    const count = text.match(/^# Number of entries: (\d+)\s*$/m);
    if (!count || result.size<10000 || result.size!==Number(count[1]))
      throw Error('Incomplete Normal feed');
  }
  return result;
}

function compile(mode,normal,block,allow,items=[]) {
  if (!['off','local','normal','subscriptions'].includes(mode)) throw Error('Unknown ad block mode');
  if (!systemEnabled(mode!=='off')) return '# off\n';
  const config = selectLists(catalog,mode!=='normal' ? {custom:'on'} : undefined);
  const lists = {normal,custom:block};
  const rules = new Set();
  for (const key of enabledLists(config)) {
    for (const name of domains(lists[key],key==='normal')) rules.add(name);
  }
  if (mode==='normal' || mode==='subscriptions') {
    for (const item of subscriptions.active(items))
      for (const name of domains(item.text,'subscription')) rules.add(name);
  }
  const exceptions = domains(allow);
  function matches(set,name) {
    while (name.includes('.')) {
      if (set.has(name)) return true;
      name = name.slice(name.indexOf('.')+1);
    }
    return false;
  }
  const lines = ['# '+mode];
  for (const name of rules) {
    if (!matches(exceptions,name)) lines.push('server=/'+name+'/');
  }
  // A more specific # rule restores the configured upstream under a blocked parent.
  for (const name of exceptions) {
    if (matches(rules,name.slice(name.indexOf('.')+1)))
      lines.push('server=/'+name+'/#');
  }
  const result = lines.join('\n')+'\n';
  if (Buffer.byteLength(result)>max) throw Error('Compiled rules exceed size limit');
  return result;
}

const run = (cmd,args,opts={})=>execFileSync(cmd,args,{encoding:'utf8',timeout:15000,...opts});
function download() {
  return run('/usr/bin/curl',['-q','-fsS','--proto','=https','--max-filesize',String(max),
    '--connect-timeout','10','--max-time','60',feed],{timeout:65000,maxBuffer:max});
}

function resolverPID() {
  const pid = run('systemctl',['show','--value','-p','MainPID','firewalla-network.service']).trim();
  if (!/^[1-9][0-9]*$/.test(pid)) return 0;
  const args = fs.readFileSync('/proc/'+pid+'/cmdline','utf8').split('\0');
  return args[0]==='/usr/sbin/dnsmasq' && args.includes('--servers-file='+root+'/servers') ? Number(pid) : 0;
}

function reload(body) {
  const pid = resolverPID();
  if (!pid) throw Error('LAN DNS changed during update');
  process.kill(pid,'SIGHUP');
  const {dhcp} = JSON.parse(fs.readFileSync('/etc/firewalla/network.json','utf8'));
  const gateway = Object.values(dhcp)[0].gateway;
  const probe = body.match(/^server=\/([^/]+)\/$/m)?.[1];
  for (const type of ['A','AAAA']) {
    // SIGHUP is asynchronous. Allow a busy resolver to finish rebuilding.
    for (let attempt=0;attempt<5;attempt++) {
      const answer = run('dig',['-r','+time=2','+tries=2','+noall','+comments','@'+gateway,
        (probe || 'localhost')+'.',type]);
      if ((probe ? /status: NXDOMAIN,/ : /status: (NXDOMAIN|NOERROR|REFUSED),/).test(answer)) break;
      if (attempt===4) throw Error('LAN DNS check failed for '+type);
      run('sleep',['0.25']);
    }
  }
}

async function apply(command,dir=root,io={download,attached:()=>resolverPID()>0,reload,
  check:tmp=>run('dnsmasq',['--test','--conf-file='+tmp],{stdio:'pipe'})}) {
  const file = name=>path.join(dir,name);
  function read(name) {
    if (fs.statSync(file(name)).size>max) throw Error('Oversized '+name);
    return fs.readFileSync(file(name),'utf8');
  }
  const write = (name,text,mode=0o600)=>publish(file(name),tmp=>fs.promises.writeFile(tmp,text,{mode}));
  const old = read('servers');
  const pending=file('normal.pending');
  const bootstrap=command==='bootstrap';
  const current = old.split('\n',1)[0].slice(2);
  if (bootstrap) command=current==='normal' && fs.existsSync(file('normal.txt'))?'apply':'enable';
  if (command==='update' && fs.existsSync(pending)) command='enable';
  const args=Array.isArray(command)?command:null;
  if (args) command='apply';
  const mode = ({enable:'normal',subscriptions:'subscriptions',local:'local',disable:'off',apply:current,update:current,status:current})[command];
  const online=mode==='normal' || mode==='subscriptions';
  if (command==='update' && !online) return;
  const live = io.attached();
  let next = old;
  if (command!=='status') {
    const items=online || args ? subscriptions.read(dir) : [];
    const refresh=command==='update' || command==='enable' || command==='subscriptions';
    const saveLists=!!args || (refresh && items.length>0);
    if (saveLists) await subscriptions.update(items,args || ['update'],domains,io.fetch);
    let normal='',normalError;
    if (mode==='normal') {
      if (refresh) {
        try {
          normal=io.download();
          if (bootstrap || (command==='update' && items.length)) domains(normal,true);
        } catch (err) {
          if (bootstrap && ['off','local'].includes(current)) {
            await write('normal.pending','retry');
            console.warn('Normal list unavailable. Keeping local DNS rules and retrying daily.');
            return {mode:current,blocked:0,live};
          }
          if (command!=='update' || !items.length) throw err;
          normalError=err;
        }
      }
      if (!refresh || normalError) normal=read('normal.txt');
    }
    next = compile(mode,normal,mode==='off' ? '' : read('block.txt'),mode==='off' ? '' : read('allow.txt'),items)+require('./doh').upstreams(old);
    if (Buffer.byteLength(next)>max) throw Error('Compiled rules exceed size limit');
    if (next!==old) {
      await publish(file('servers'),async tmp=>{
        await fs.promises.writeFile(tmp,next,{mode:0o644});
        await fs.promises.chmod(tmp,0o644);
        io.check(tmp);
      });
    }
    const cacheNormal=mode==='normal' && refresh && !normalError;
    let savedNormal=false,previousNormal;
    try {
      if (next!==old && live) io.reload(next);
      if (cacheNormal) {
        if (saveLists && fs.existsSync(file('normal.txt'))) previousNormal=read('normal.txt');
        await write('normal.txt',normal);
        savedNormal=true;
      }
      if (saveLists) await subscriptions.save(dir,items);
    } catch (err) {
      if (next!==old) {
        await write('servers',old,0o644);
        if (live) io.reload(old);
      }
      if (savedNormal) {
        if (previousNormal===undefined) await fs.promises.unlink(file('normal.txt'));
        else await write('normal.txt',previousNormal);
      }
      throw err;
    }
    if (['enable','disable','local','subscriptions'].includes(command)) await fs.promises.rm(pending,{force:true});
    if (normalError) throw Error('Normal update failed. Kept cached Normal rules.');
  }
  return {mode,blocked:(next.match(/^server=\/[^/]+\/$/gm)||[]).length,live};
}

function single(name) {
  if (typeof name!=='string' || name.length>254 || !/^[a-z0-9_.-]+$/i.test(name)) throw Error('Invalid domain');
  const [domain] = domains(name);
  if (!domain) throw Error('Invalid domain');
  return domain;
}

// Keep comments and unrelated entries when editing a hand-maintained list.
async function editList(command,list,name,dir=root,activate=apply) {
  // DNS Logs switches one exact domain under the same list lock. An allow
  // exception for an entire parent must be reviewed separately.
  if (command==='decide' && ['block','allow'].includes(list)) {
    const domain=single(name);
    const opposite=list==='block'?'allow':'block';
    const other=path.join(dir,opposite+'.txt');
    const before=fs.readFileSync(other,'utf8');
    const entries=domains(before);
    if (list==='block' && [...entries].some(d=>domain.endsWith('.'+d))) throw Error('Parent domain allowed');
    const removed=entries.has(domain);
    if (removed) await editList('remove',opposite,domain,dir,async()=>{});
    try {
      if (domains(fs.readFileSync(path.join(dir,list+'.txt'),'utf8')).has(domain)) await activate('apply',dir);
      else await editList('add',list,domain,dir,activate);
    } catch (err) {
      if (removed) await publish(other,tmp=>fs.promises.writeFile(tmp,before,{mode:0o600}));
      throw err;
    }
    return;
  }
  if (!['add','remove'].includes(command) || !['allow','block'].includes(list)) throw Error('Invalid list operation');
  const domain = single(name);
  const file = path.join(dir,list+'.txt');
  if (fs.statSync(file).size>max) throw Error('Oversized domain list');
  const before = fs.readFileSync(file,'utf8');
  const entries = domains(before);
  if (entries.has(domain)===(command==='add')) return;
  const after = command==='add' ? before+(before && !before.endsWith('\n')?'\n':'')+domain+'\n' :
    before.split('\n').filter(line=>line.trim().toLowerCase().replace(/\.$/,'')!==domain).join('\n');
  domains(after);
  const save = text=>publish(file,tmp=>fs.promises.writeFile(tmp,text,{mode:0o600}));
  await save(after);
  try { await activate('apply',dir); }
  catch (err) { await save(before); throw err; }
}

if (require.main===module) {
  const command = process.argv[2];
  if (['subscribe','pause','resume','refresh','unsubscribe'].includes(command)) {
    apply(process.argv.slice(2)).catch(err=>{console.error(err.message);process.exitCode=1;});
  } else if (['add','remove','decide'].includes(command)) {
    editList(command,process.argv[3],process.argv[4]).catch(err=>{console.error(err.message);process.exitCode=1;});
  } else if (!['bootstrap','enable','subscriptions','local','disable','apply','update','status'].includes(command))
    throw Error('Expected enable, subscriptions, local, disable, apply, update or status');
  else apply(command).then(s=>{
    if (s && command!=='bootstrap') console.log('Ad block '+s.mode+', '+s.blocked+' block rules. '+
      (s.live ? 'LAN DNS attached.' : 'Pending router startup. Reboot to attach LAN DNS.'));
  }).catch(err=>{console.error(err.message);process.exitCode=1;});
}
module.exports = {single,editList,domains,compile,apply,reload,resolverPID};
