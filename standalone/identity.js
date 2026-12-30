'use strict';

const fs=require('node:fs');
const WlanVendorInfo=require('../util/WlanVendorInfo');
const {matchName,userAgentDetect,isPrivateMacAddress}=require('../sensor/detectionCore');
const vendorFile='/usr/share/nmap/nmap-mac-prefixes';
// The appliance downloads keywordToType. Keep a small inspectable local map instead.
const keywords={
  iphone:{type:'phone',brand:'Apple',os:'iOS'},ipad:{type:'tablet',brand:'Apple',os:'iPadOS'},
  macbook:{type:'computer',brand:'Apple',os:'macOS'},imac:{type:'computer',brand:'Apple',os:'macOS'},
  'apple-tv':{type:'TV',brand:'Apple',os:'tvOS'},appletv:{type:'TV',brand:'Apple',os:'tvOS'},
  'pixel-tablet':{type:'tablet',brand:'Google',os:'Android'},'galaxy-tab':{type:'tablet',brand:'Samsung',os:'Android'},
  'galaxy-':{type:'mobile',brand:'Samsung',os:'Android'},chromebook:{type:'computer',os:'Chrome OS'},
  'desktop-':{type:'computer'},'laptop-':{type:'computer'},raspberrypi:{type:'computer',brand:'Raspberry Pi'},
  'android-tv':{type:'TV',os:'Android'},'smart-tv':{type:'TV'},'smarttv':{type:'TV'},
  roku:{type:'media player',brand:'Roku'},chromecast:{type:'media player',brand:'Google'},
  firetv:{type:'media player',brand:'Amazon'},'fire-tv':{type:'media player',brand:'Amazon'},
  xbox:{type:'console',brand:'Microsoft'},playstation:{type:'console',brand:'Sony'},
  'nintendo-switch':{type:'console',brand:'Nintendo'},sonos:{type:'speaker',brand:'Sonos'},
  homepod:{type:'speaker',brand:'Apple'},printer:{type:'printer'},laserjet:{type:'printer',brand:'HP'},
  airprint:{type:'printer'},'hue-bridge':{type:'smart hub'},'ipcam':{type:'camera'},
  'ring-doorbell':{type:'doorbell',brand:'Ring'},openwrt:{type:'router',os:'OpenWrt'},
  'unifi-ap':{type:'access point',brand:'Ubiquiti'},synology:{type:'NAS',brand:'Synology'}
};
function nameHint(name) {
  if (typeof name!=='string'||name.length>253) return {};
  const normalized=name.toLowerCase().replace(/[_ .]+/g,'-');
  const pixel=normalized.match(/(?:^|-)pixel-?(\d{1,2}a?)(-pro)?(-xl)?(?:-|$)/);
  if (pixel) return {type:'phone',brand:'Google',os:'Android',
    model:'Pixel '+pixel[1]+(pixel[2]?' Pro':'')+(pixel[3]?' XL':'')};
  if (/^gl-[a-z]{1,4}\d{2,5}[a-z0-9-]{0,8}$/.test(normalized))
    return {type:'router / AP',brand:'GL.iNet',model:normalized.toUpperCase()};
  return matchName(normalized,keywords)||{};
}
function vendorIndex(text) {
  const entries=new Map();
  for (const line of text.split('\n')) {
    const parsed=WlanVendorInfo.parseOuiLine(line,6);
    if (parsed && parsed.vendorName && /^[0-9A-F]{6,12}$/i.test(parsed.oui.toString()))
      entries.set(parsed.oui.toString().toUpperCase(),parsed.vendorName.slice(0,100));
  }
  return mac=>{
    if (isPrivateMacAddress(mac)) return;
    const key=mac.replaceAll(':','').toUpperCase();
    for (let i=key.length;i>=6;i--) if (entries.has(key.slice(0,i))) return entries.get(key.slice(0,i));
  };
}
let vendors;
function lookup(mac) {
  if (!vendors) {
    try { vendors=vendorIndex(fs.readFileSync(vendorFile,'utf8')); }
    catch { vendors=()=>undefined; }
  }
  return vendors(mac);
}
function identify(device,samples=[],vendor=lookup) {
  const privateMac=isPrivateMacAddress(device.mac);
  const macVendor=privateMac?undefined:vendor(device.mac);
  const named=nameHint(device.bname);
  const http=samples.filter(s=>s.source==='http');
  const ua=userAgentDetect(http.map(({hint})=>({device:hint,os:{name:hint.os}})));
  if (ua.os==='Mac OS X') ua.os='macOS';
  if (ua.model==='iPad' && ua.os==='iOS') ua.os='iPadOS';
  const dhcp=samples.find(s=>s.source==='dhcp')?.hint||{};
  const detect={...ua,...named};
  if (dhcp.os) detect.os=dhcp.os;
  if (!detect.type && dhcp.type) detect.type=dhcp.type;
  const sources=[];
  function evidence(label,hint) {
    const value=[hint.brand,hint.model,hint.type,hint.os,hint.client].filter(Boolean).join(' · ');
    if (value) sources.push({label,value});
  }
  evidence('DHCP hostname',named);
  evidence('DHCP client',dhcp);
  evidence('HTTP client',ua);
  const conflict=['brand','os','model'].some(key=>
    new Set([ua[key],named[key],dhcp[key]].filter(Boolean)).size>1);
  // Do not combine contradictory observations into a fictional model.
  if (conflict) for (const key of Object.keys(detect)) delete detect[key];
  return {detect,macVendor,fingerprint:{privateMac,sources,conflict,hostname:device.bname,
    observedAt:samples[0]?.at}};
}
module.exports={identify,vendorIndex,nameHint};
