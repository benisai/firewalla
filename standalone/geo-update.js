'use strict';

// DB-IP Country Lite, CC BY 4.0. Convert IPv4 and IPv6 to Firewalla's
// geoip-lite records. Never send an address or a policy to the publisher.
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {gunzipSync}=require('node:zlib');
const {isIPv4}=require('node:net');
const countries=require('../extension/countryCodes/en.json');
const folder='/var/lib/firewalla-geoip';
const bundled={release:'2027-01',digest:'2dc0f410433856de70b5f9b6ba994aa89ea7e8d2e27e4e913d3183cbd774ab82'};
const bundled6={release:bundled.release,digest:'c94dc1ca6a1a450adbef16eb3b6e57e62fac8931ba08be091f1a366eacad7926'};
const {number6}=require('../vendor_lib/geoip-lite/countryRecord');
const file=(v,six)=>v.release+'-'+v.digest+(six?'.dat6':'.dat');
const sha=(buffer,algorithm='sha256')=>createHash(algorithm).update(buffer).digest('hex');
const releasePattern=/^(\d{4}-(?:0[1-9]|1[012]))-([a-f0-9]{64})\.dat$/;
const number=ip=>ip.split('.').reduce((n,x)=>n*256+Number(x),0);

function manifest(html) {
  const link=html.match(/https:\/\/download\.db-ip\.com\/free\/dbip-country-lite-(\d{4}-(?:0[1-9]|1[012]))\.csv\.gz['"]/);
  const sums=link&&[...html.slice(0,link.index).matchAll(/SHA1SUM<\/dt>\s*<dd[^>]*>([a-f0-9]{40})<\/dd>/gi)];
  if (!sums?.length) throw Error('DB-IP CSV release metadata unavailable');
  return {release:link[1],checksum:sums.at(-1)[1].toLowerCase()};
}
const localRanges=['10.0.0.0 10.255.255.255','100.64.0.0 100.127.255.255','127.0.0.0 127.255.255.255',
  '169.254.0.0 169.254.255.255','172.16.0.0 172.31.255.255','192.168.0.0 192.168.255.255']
  .map(range=>range.split(' ').map(number));
function convert(archive,checksum,six=false) {
  const raw=gunzipSync(archive,{maxOutputLength:96*1024*1024});
  // DB-IP publishes SHA1SUM for the decompressed CSV. HTTPS authenticates
  // the source. A separate SHA-256 pins each locally converted table.
  if (sha(raw,'sha1')!==checksum) throw Error('DB-IP CSV checksum mismatch');
  if (six) return convert6(raw);
  const table=Buffer.alloc(10000000),seen=new Set();
  let previous=-1,offset=0,mapped=0;
  for (let start=0;start<raw.length;) {
    const end=raw.indexOf(10,start);
    const line=raw.toString('utf8',start,end===-1?raw.length:end).trimEnd();
    start=end===-1?raw.length:end+1;
    if (line.includes(':')) break;
    const fields=line.split(','),[first,last,code]=fields;
    if (fields.length!==3||!isIPv4(first)||!isIPv4(last)||!(code==='ZZ'||Object.hasOwn(countries,code)))
      throw Error('Invalid DB-IP country record');
    const a=number(first),b=number(last);
    if (a!==previous+1||a>b) throw Error('Invalid IPv4 coverage');
    previous=b;
    if (code==='ZZ') continue;
    if (a<0x01000000 || b>=0xe0000000 || b-a>=0x4000000 || localRanges.some(([lo,hi])=>a<=hi && b>=lo)) throw Error('Unexpected IPv4 allocation');
    mapped+=b-a+1;
    seen.add(code);
    table.writeUInt32BE(a,offset);
    table.writeUInt32BE(b,offset+4);
    table.write(code,offset+8,2,'ascii');
    offset+=10;
  }
  if (previous!==0xffffffff || offset<2000000 || seen.size<240 || mapped<3000000000)
    throw Error('Incomplete DB-IP IPv4 table');
  return table.subarray(0,offset);
}

function convert6(raw) {
  const table=Buffer.alloc(34*600000),seen=new Set();
  let previous=-1n,offset=0;
  const first=2n<<124n,last=(4n<<124n)-1n;
  for (let start=0;start<raw.length;) {
    const end=raw.indexOf(10,start);
    const line=raw.toString('ascii',start,end===-1?raw.length:end).trimEnd();
    start=end===-1?raw.length:end+1;
    if (!line.includes(':') && previous===-1n) continue;
    const [from,to,code,...rest]=line.split(',');
    const a=number6(from),b=number6(to);
    if (rest.length||a!==previous+1n||b<a||!(code==='ZZ'||Object.hasOwn(countries,code)))
      throw Error('Invalid IPv6 coverage');
    previous=b;
    // The publisher assigns some reserved space to a registry country.
    // Only install global unicast 2000::/3, never ULA, multicast or link-local.
    if (code==='ZZ'||a>last||b<first) continue;
    for (const n of [a<first?first:a,b>last?last:b]) {
      table.writeBigUInt64BE(n>>64n,offset);
      table.writeBigUInt64BE(BigInt.asUintN(64,n),offset+8);
      offset+=16;
    }
    table.write(code,offset,2,'ascii');
    offset+=2;
    seen.add(code);
  }
  if (previous!==(1n<<128n)-1n||offset<34*100000||seen.size<200) throw Error('Incomplete DB-IP IPv6 table');
  return table.subarray(0,offset);
}

function versions(dir=folder,six=false) {
  const base=six?bundled6:bundled;
  const result=[];
  if (fs.existsSync(dir)) for (const name of fs.readdirSync(dir).sort().reverse()) {
    if (six&&!name.endsWith('.dat6')) continue;
    const m=(six?name.slice(0,-1):name).match(releasePattern);
    if (m && m[1]>base.release) result.push({release:m[1],digest:m[2]});
  }
  return [...result,base];
}
function load(dir=folder,requested,six=false) {
  for (const v of versions(dir,six)) {
    if (requested && v.digest!==requested) continue;
    try {
      const path=v===(six?bundled6:bundled)?__dirname+(six?'/geoip-country6.dat':'/geoip-country.dat'):dir+'/'+file(v,six);
      if (fs.statSync(path).size>(six?34*600000:10000000)) continue;
      const table=fs.readFileSync(path);
      if (sha(table)===v.digest) return {...v,table};
    } catch { /* Also handles an old version pruned during a read. */ }
  }
  throw Error('No verified GeoIP release available');
}
function download(url,limit) {
  return execFileSync('/usr/bin/curl',['-q','--fail','--silent','--show-error','--proto','=https',
    '--connect-timeout','15','--max-time','120','--max-filesize',String(limit),url],
    {timeout:125000,maxBuffer:limit});
}
function refresh(dir=folder,get=download,now=new Date()) {
  const meta=manifest(get('https://db-ip.com/db/download/ip-to-country-lite',512*1024).toString());
  const prior=[load(dir),load(dir,undefined,true)];
  if (meta.release>now.toISOString().slice(0,7)) throw Error('Future GeoIP release. Check the system clock.');
  if (prior.every(v=>meta.release<=v.release)) return prior[0].release;
  const csv=get('https://download.db-ip.com/free/dbip-country-lite-'+meta.release+'.csv.gz',20*1024*1024);
  // Validate both families before publishing either. Each file is immutable
  // and atomic. A retry completes a partially published pair after power loss.
  const tables=[convert(csv,meta.checksum),convert(csv,meta.checksum,true)];
  const applied='/run/firewalla-network/policies.json';
  const state=fs.existsSync(applied)?JSON.parse(fs.readFileSync(applied)):{};
  for (const [i,current] of prior.entries()) {
    if (meta.release<=current.release) continue;
    const six=i===1,table=tables[i],next={release:meta.release,digest:sha(table)};
    const path=dir+'/'+file(next,six);
    fs.writeFileSync(path+'.new',table,{mode:0o644,flush:true});
    fs.renameSync(path+'.new',path);
    const active=six?state.geoData?.digest6:state.geoVersion;
    for (const v of versions(dir,six)) {
      if (v!==(six?bundled6:bundled) && ![active,next.digest,current.digest].includes(v.digest))
        fs.unlinkSync(dir+'/'+file(v,six));
    }
  }
  return meta.release;
}
module.exports={manifest,convert,load,refresh,versions,bundled,bundled6,sha};
if (require.main===module) console.log('Verified DB-IP Country Lite',refresh());
