'use strict';

const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {isIPv4}=require('node:net');
const {setTimeout:delay}=require('node:timers/promises');
const {publish,RELOAD_INTERVAL}=require('../sensor/adblockCore');
const {getMappingKey,generateCnameEntry}=require('../sensor/familyCore');
const safe=fs.existsSync(__dirname+'/../sensor/safe-search.json') ? require('../sensor/safe-search.json') : require('../net2/config.json').sensors.SafeSearchPlugin;
const bypass=require('./bypass');
const root='/etc/firewalla/adblock/';
const files={bypass:root+'bypass-domains.txt',family:root+'family-domains.txt',safeSearch:root+'safe-search.json'};
const feed='https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/wildcard/nsfw-onlydomains.txt';
const probe='family-check.invalid';
const types=['family','safeSearch'];
function enabled(setting,mac) {
  return setting?.devices[mac]===1 || (!setting?.devices[mac] && !!setting?.default);
}
function needed(setting) {
  return !!setting && (setting.default || Object.values(setting.devices).includes(1));
}
function profile(settings,mac) {
  return (enabled(settings.family,mac)?1:0)+(enabled(settings.safeSearch,mac)?2:0);
}
function port(mask,filtered) { return 1055+2*(mask-1)+(filtered?1:0); }
function targets() {
  const result={};
  for (const [type,value] of Object.entries({...safe.defaultConfig,youtube:'strict'})) {
    if (value!=='off') Object.assign(result,safe.mapping[getMappingKey(type,value)]);
  }
  return result;
}
function redirects(addresses) {
  const lines=['mac-address-tag=%FF:FF:FF:FF:FF:FF$safe_search'];
  for (const [host,names] of Object.entries(targets())) {
    const ips=addresses[host];
    if (!Array.isArray(ips) || !ips.length || ips.length>16 || !ips.every(ip=>require('./subscriptions').publicAddress(ip)))
      throw Error('Missing SafeSearch address for '+host);
    lines.push(...ips.map(ip=>'host-record='+host+','+ip),...generateCnameEntry(host,names));
  }
  return lines;
}
function config(gateway,mask,filtered,addresses) {
  if (!isIPv4(gateway) || ![1,2,3].includes(mask)) throw Error('Invalid family listener');
  const lines=['port='+port(mask,filtered),'listen-address='+gateway,'bind-interfaces',
    'no-hosts','no-resolv','pid-file=','log-facility=-'];
  if (filtered) lines.push('mac-address-tag=%FF:FF:FF:FF:FF:FF$adblock',
    'redis-match=/fw:block/$adblock','redis-match-high=/fw:allow/#$adblock');
  lines.push('mac-address-tag=%FF:FF:FF:FF:FF:FF$family_bypass',
    'redis-match-uhigh=/fw:bypass/$family_bypass');
  if (mask&1) lines.push('mac-address-tag=%FF:FF:FF:FF:FF:FF$family_protect',
    'redis-match-uhigh=/fw:family/$family_protect');
  if (mask&2) lines.push(...redirects(addresses));
  return [...lines,'server='+gateway+'#'+(filtered?53:1053),''].join('\n');
}
const stat=type=>fs.statSync(files[type],{throwIfNoEntry:false});
function status() {
  return Object.fromEntries(Object.keys(files).map(type=>[type,stat(type)?.mtimeMs||null]));
}
const dig=(ip,p,name,rr='A')=>execFileSync('/usr/bin/dig',['-r','@'+ip,'-p',String(p),
  '+tries=1','+time=2','+noall','+answer','+comments',name+'.',rr],{encoding:'utf8',timeout:4000});
function resolve(ip) {
  const result={};
  for (const host of Object.keys(targets())) {
    const answer=dig(ip,1053,host);
    result[host]=[...new Set([...answer.matchAll(/\sIN\s+A\s+([\d.]+)/g)].map(m=>m[1]))];
  }
  redirects(result);
  return JSON.stringify(result);
}
async function refresh(type,gateway,force=false) {
  const prior=stat(type);
  if (!force && prior && Date.now()-prior.mtimeMs<(type==='family'?RELOAD_INTERVAL:4*3600000)) return;
  let text;
  if (type==='bypass') {
    text=execFileSync('/usr/bin/curl',['-qfsS','--proto','=https','--max-time','12','--max-filesize','4194304',bypass.feed],
      {encoding:'utf8',timeout:15000,maxBuffer:4194304});
    bypass.domains(text);
  } else if (type==='family') {
    text=execFileSync('/usr/bin/curl',['-qfsS','--proto','=https','--max-time','45','--max-filesize','25165824',feed],
      {encoding:'utf8',timeout:50000,maxBuffer:25165824});
    require('./adblock').domains(text,true);
  } else if (type==='safeSearch') text=resolve(gateway);
  else throw Error('Unknown family filter');
  await publish(files[type],async tmp=>{
    await fs.promises.writeFile(tmp,text,{mode:0o644});
    await fs.promises.chmod(tmp,0o644);
  });
}
async function verify(mask,gateway) {
  for (let i=0;i<15;i++) {
    try {
      for (const filtered of [false,true]) {
        const p=port(mask,filtered);
        if (!dig(gateway,p,bypass.probe).includes('status: NXDOMAIN,')) throw Error();
        if ((mask&1) && !dig(gateway,p,probe).includes('status: NXDOMAIN,')) throw Error();
        if ((mask&2) && !dig(gateway,p,'www.google.com').includes('forcesafesearch.google.com.')) throw Error();
      }
      return;
    } catch { await delay(800); }
  }
  throw Error('Family listeners unavailable');
}
async function ensure(settings,gateway,force=false) {
  if (!types.some(type=>needed(settings[type]))) return;
  // A CDN outage must not prevent the local baseline or existing policies.
  try { await refresh('bypass',gateway,force); }
  catch { console.error('Bypass feed unavailable, retaining local rules'); }
  const errors=[];
  for (const type of types) {
    if (!needed(settings[type])) continue;
    try { await refresh(type,gateway,force); }
    catch (err) { errors.push(err); }
  }
  if (errors.length) throw errors[0];
  const masks=new Set([null,...types.flatMap(t=>Object.keys(settings[t]?.devices||{}))].map(m=>profile(settings,m)));
  for (const mask of masks) if (mask) await verify(mask,gateway);
}
module.exports={types,files,status,probe,needed,profile,port,targets,redirects,config,ensure};
