'use strict';

// Only pass normalized device hints to the flow consumer. Never persist the
// user agent, full vendor class, DHCP identifiers, URLs or browser versions.
const {isIPv4}=require('node:net');
const isMac=require('../../net2/isMacAddress');
const max=512;
const hour=3600;

function clientHint(text) {
  if (typeof text!=='string' || text.length>128) return;
  if (/^android-dhcp/i.test(text)) return {os:'Android'};
  if (/^MSFT 5\.0/i.test(text)) return {os:'Windows'};
  if (/^PXEClient/i.test(text)) return {type:'computer'};
  if (/^udhcp\b/i.test(text)) return {client:'BusyBox DHCP'};
  if (/^dhcpcd\b/i.test(text)) return {client:'dhcpcd'};
}
let parser;
function agentHint(text) {
  if (typeof text!=='string' || !text || text.length>384 || /[^ -~]/.test(text)) return;
  // Use the parser in the pinned Firewalla bundle. Never call its online updater.
  parser??=require(require.resolve('useragent',{paths:[__dirname+'/../../firerouter']}));
  const agent=parser.parse(text);
  const hint={};
  const os=agent.os.family;
  if (['Windows','Android','iOS','Mac OS X','Linux','Chrome OS','Ubuntu'].includes(os)) hint.os=os;
  const model=agent.device.family;
  if (/^(iPhone|iPad|iPod)$/.test(model)) {
    hint.type=model==='iPad'?'tablet':'phone';
    hint.brand='Apple';
    hint.model=model;
  } else if (/^Pixel [0-9]{1,2}a?(?: Pro| XL| Pro XL)?$/.test(model)) {
    hint.type='phone';
    hint.brand='Google';
    hint.model=model;
  } else if (/^SM-[A-Z][0-9]{3}[A-Z0-9]{0,4}$/.test(model)) {
    hint.brand='Samsung';
    hint.model=model;
  } else if (os==='Android' && /\bMobile\b/.test(text)) hint.type='phone';
  if (Object.keys(hint).length) return hint;
}

function collector() {
  const http=new Map(),dhcp=new Map();
  function put(map,key,value) {
    map.delete(key);
    map.set(key,value);
    if (map.size>max) map.delete(map.keys().next().value);
  }
  function ingest(type,r) {
    if (type==='dhcp') {
      if (typeof r.mac!=='string'||!isMac(r.mac)||!isIPv4(r.assigned_addr)) return;
      const hint=clientHint(r.client_software);
      const mac=r.mac.toUpperCase();
      if (hint) put(dhcp,mac,{source:type,ts:r.ts,ip:r.assigned_addr,mac,hint});
    } else if (type==='http' && isIPv4(r['id.orig_h']) && !http.has(r.uid)) {
      let hint;
      try { hint=agentHint(r.user_agent); }
      catch { return; } // Optional client evidence must never interrupt flow accounting.
      if (hint) put(http,r.uid,{source:type,ts:r.ts,ip:r['id.orig_h'],hint});
    }
  }
  function samples(connections,now) {
    const out=[];
    for (const [key,s] of dhcp) {
      if (now-s.ts>hour) dhcp.delete(key);
      else out.push(s);
    }
    for (const [uid,s] of http) {
      if (now-s.ts>hour) {http.delete(uid);continue;}
      const c=connections.get(uid);
      if (c?.smac && c.sh===s.ip && c.pr==='tcp' && c.ts<=s.ts+1 && s.ts<=c.ts+c.du+1)
        out.push({...s,mac:c.smac});
    }
    return out;
  }
  return {ingest,samples};
}
module.exports={collector,clientHint,agentHint};
