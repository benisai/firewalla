'use strict';

const fs=require('node:fs');
const {matchDomain}=require('../alarm/CategoryDomain');
const {isLocalDomainSuffixValid}=require('../util/domainRules');
const {publicAddress}=require('./subscriptions');
const original=fs.existsSync(__dirname+'/app-domains.json')?require('./app-domains.json'):
  require('../net2/config.json').sensors.AppTimeUsageSensor.appConfs;

// Seed exact hosts through local DNS. Only learn new names beneath listed
// service domains, never entire shared hosting or general-purpose CDN zones.
const categories={av:'Streaming',social:'Social media',games:'Gaming',chat:'Messaging',shopping:'Shopping'};
const entries=[
  ['youtube','YouTube','av','youtube.com www.youtube.com m.youtube.com youtubei.googleapis.com youtube.googleapis.com www.youtube-nocookie.com','ytimg.com youtu.be'],
  ['netflix','Netflix','av','netflix.com www.netflix.com api-global.netflix.com','nflximg.net nflxso.net nflxext.com'],
  ['twitch','Twitch','av','www.twitch.tv gql.twitch.tv','twitch.tv ttvnw.net jtvnw.net'],
  ['spotify','Spotify','av','open.spotify.com accounts.spotify.com api.spotify.com','spotify.com scdn.co'],
  ['disney','Disney+','av','www.disneyplus.com disneyplus.com','disney-plus.net'],
  ['instagram','Instagram','social','instagram.com www.instagram.com i.instagram.com','cdninstagram.com'],
  ['facebook','Facebook','social','facebook.com www.facebook.com m.facebook.com graph.facebook.com','fbcdn.net'],
  ['tiktok','TikTok','social','tiktok.com www.tiktok.com','tiktokcdn.com tiktokv.com tiktokcdn-us.com'],
  ['reddit','Reddit','social','reddit.com www.reddit.com oauth.reddit.com','redd.it redditstatic.com redditmedia.com'],
  ['x','X / Twitter','social','x.com www.x.com twitter.com api.x.com','twimg.com'],
  ['snapchat','Snapchat','social','www.snapchat.com web.snapchat.com','snapchat.com sc-cdn.net'],
  ['roblox','Roblox','games','www.roblox.com games.roblox.com auth.roblox.com','roblox.com rbxcdn.com'],
  ['steam','Steam','games','store.steampowered.com steamcommunity.com api.steampowered.com','steampowered.com steamstatic.com steamcontent.com'],
  ['epic','Epic Games','games','store.epicgames.com www.epicgames.com','epicgames.com fortnite.com'],
  ['minecraft','Minecraft','games','www.minecraft.net api.minecraftservices.com','minecraft.net minecraftservices.com mojang.com'],
  ['discord','Discord','chat','discord.com gateway.discord.gg cdn.discordapp.com','discord.gg discordapp.com discordapp.net'],
  ['whatsapp','WhatsApp','chat','whatsapp.com web.whatsapp.com www.whatsapp.com','whatsapp.net'],
  ['telegram','Telegram','chat','telegram.org web.telegram.org t.me','telegram.me'],
  ['amazon','Amazon Shopping','shopping','amazon.com www.amazon.com','amazon.com'],
  ['ebay','eBay','shopping','ebay.com www.ebay.com','ebayimg.com'],
  ['etsy','Etsy','shopping','etsy.com www.etsy.com','etsystatic.com']
];
const apps=entries.map(([id,name,category,hosts,extra])=>{
  const config=original[id];
  const seeds=hosts.split(' ');
  const include=new Set([...seeds,...extra.split(' ')].map(h=>'*.'+h));
  for (const {domain} of config?.includedDomains||[]) include.add(domain);
  const exclude=new Set(config?.excludedDomains||[]);
  return {id,name,category:config?.category||category,seeds,include,exclude};
});
const catalog={categories,apps:apps.map(({id,name,category})=>({id,name,category}))};
const managed=r=>r.type==='app'||r.type==='category';
function selected(r) {
  return apps.filter(a=>r.type==='app'?a.id===r.target:a.category===r.target);
}
const matches=(app,host)=>matchDomain(app.include,host)&&!matchDomain(app.exclude,host);
// Classify locally using the same service domains and exclusions as app rules.
// A DNS request or a name offered to a local server is not an app connection.
const classifications=new Map();
function classify(flow) {
  if (flow.direction!=='Outbound'||flow.port===53||flow.service==='dns'||typeof flow.host!=='string') return 'unknown';
  const host=flow.host.toLowerCase().replace(/\.$/,'');
  if (!isLocalDomainSuffixValid(host)) return 'unknown';
  if (!classifications.has(host)) {
    if (classifications.size>=4096) classifications.clear();
    classifications.set(host,apps.find(app=>matches(app,host))?.id||'unknown');
  }
  return classifications.get(host);
}
const extraLimit=8;
function hosts(r,cache) {
  const list=selected(r);
  const seeds=list.flatMap(a=>a.seeds);
  const learned=Object.keys(cache).filter(h=>cache[h].seen && list.some(a=>matches(a,h)))
    .sort((a,b)=>cache[b].seen-cache[a].seen).slice(0,extraLimit);
  return [...new Set([...seeds,...learned])];
}
function observations(now) {
  let fd;
  try {
    const {O_RDONLY,O_NOFOLLOW,O_NONBLOCK}=fs.constants;
    fd=fs.openSync('/run/firewalla-zeek/flows.json',O_RDONLY|O_NOFOLLOW|O_NONBLOCK);
    const st=fs.fstatSync(fd);
    if (!st.isFile() || st.size>8*1024*1024) return [];
    const buffer=Buffer.alloc(st.size);
    fs.readSync(fd,buffer,0,buffer.length,0);
    const batch=JSON.parse(buffer.toString());
    if (Math.abs(now-batch.checkedAt)<60000 && Array.isArray(batch.rows)) return batch.rows.slice(0,4096);
  } catch { /* Zeek is optional. The base catalog still works. */ }
  finally { if (fd!==undefined) fs.closeSync(fd); }
  return [];
}
function discover(rules,groups,cache,rows,now,networks={}) {
  const {Address4}=require('ip-address');
  const {isIPv4}=require('node:net');
  const seen={};
  const active=rules.filter(r=>managed(r)&&!r.disabled).map(r=>({
    list:selected(r),global:r.scope==='firewall',subnet:networks[r.scope]?new Address4(networks[r.scope].network):null,
    members:new Set(r.scope.startsWith('tag:')?
      groups.items.find(g=>'tag:'+g.uid===r.scope)?.members||[]:[r.scope])
  }));
  for (const [host,record] of Object.entries(cache)) {
    if (record.seen && now-record.seen<1800000 && active.some(r=>r.list.some(a=>matches(a,host))))
      seen[host]={seen:record.seen};
  }
  for (const row of rows) {
    if (typeof row?.host!=='string'||typeof row.ts!=='number'||typeof row.du!=='number') continue;
    const host=row.host.toLowerCase().replace(/\.$/,'');
    const at=(row?.ts+row?.du)*1000;
    if (!Number.isFinite(at)||at>now+60000||at<now-1800000||!isLocalDomainSuffixValid(host)||
        !/^[a-z0-9.-]+$/.test(host)||!active.some(r=>
          (r.members.has(row.smac)||r.global&&row.smac||r.subnet&&isIPv4(row.sh)&&new Address4(row.sh).isInSubnet(r.subnet))&&
          r.list.some(a=>matches(a,host)))) continue;
    seen[host]={seen:Math.max(at,seen[host]?.seen||0)};
  }
  return seen;
}
// Match global unicast AAAA answers only. Exclude documentation and
// transition space from application discovery, just as IPv4 excludes LANs.
const {BlockList,isIPv6}=require('node:net');
const excluded6=new BlockList();
for (const [prefix,len] of [['2001:db8::',32],['2001::',32],['2002::',16],['3fff::',20]])
  excluded6.addSubnet(prefix,len,'ipv6');
const public6=ip=>isIPv6(ip)&&/^[23][a-f0-9]{3}:[a-f0-9:]+$/i.test(ip)&&!excluded6.check(ip,'ipv6');
function pending6(r,cache) {
  const names=r.type==='domain'?[r.target]:managed(r)?hosts(r,cache):[];
  return names.some(h=>!Array.isArray(cache[h]?.ips6)||(cache[h].stale6&&!cache[h].ips6.length));
}
function describe(state,cache) {
  const result={};
  for (const r of state?.items||[]) {
    if (!managed(r)||r.disabled) continue;
    const names=hosts(r,cache);
    const resolved=names.filter(h=>(!cache[h]?.stale && cache[h]?.ips?.some(ip=>publicAddress(ip,{}))) ||
      (!cache[h]?.stale6 && cache[h]?.ips6?.some(public6))).length;
    const v4=targets(r,cache).length,v6=targets(r,cache,true).length;
    result[r.uid]={resolved,total:names.length,addresses:v4+v6,v4,v6,pending6:pending6(r,cache)};
  }
  return result;
}
function targets(r,cache,six=false) {
  const ips=new Set();
  const interfaces={};
  for (const host of hosts(r,cache)) for (const ip of cache[host]?.[six?'ips6':'ips']||[])
    if (six?public6(ip):publicAddress(ip,interfaces)) ips.add(ip);
  return [...ips].sort();
}
module.exports={public6,pending6,classify,catalog,describe,managed,selected,extraLimit,hosts,observations,discover,targets};
