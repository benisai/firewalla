'use strict';

// Original GeoIP IPv4 country table: inclusive start, inclusive end, two-byte code.
function countryCode4(buffer, offset) {
  return buffer.toString('utf8', offset + 8, offset + 10);
}
function eachNetwork4(buffer, visit) {
  if (!buffer.length || buffer.length%10) throw Error('Invalid GeoIP table length');
  let previous=-1;
  for (let offset=0;offset<buffer.length;offset+=10) {
    const start=buffer.readUInt32BE(offset),end=buffer.readUInt32BE(offset+4);
    if (start<=previous || end<start) throw Error('Invalid GeoIP range');
    previous=end;
    const code=countryCode4(buffer,offset);
    // Split arbitrary ranges without rounding into an adjacent country or a gap.
    for (let ip=start;ip<=end;) {
      const bits=Math.min(ip===0?31:31-Math.clz32(ip & -ip),Math.floor(Math.log2(end-ip+1)));
      visit(code,ip,32-bits);
      ip+=2**bits;
    }
  }
}
module.exports={countryCode4,eachNetwork4};

// geoip-lite country6 records have two inclusive 128-bit bounds and a code.
// Preserve the low 64 bits even for ranges smaller than a LAN prefix.
function number6(ip) {
  if (!require('node:net').isIPv6(ip)||!/^[:a-f0-9]+$/i.test(ip)) throw Error('Invalid IPv6 address');
  const [left,right]=ip.split('::');
  const words=s=>s?s.split(':'):[];
  const a=words(left),b=words(right);
  return BigInt('0x'+[...a,...Array(8-a.length-b.length).fill('0'),...b].map(w=>w.padStart(4,'0')).join(''));
}
const read6=(buf,i)=>(buf.readBigUInt64BE(i)<<64n)|buf.readBigUInt64BE(i+8);
const countryCode6=(buf,i)=>buf.toString('ascii',i+32,i+34);
function eachNetwork6(buffer,visit,wanted=()=>true) {
  if (!buffer.length || buffer.length%34) throw Error('Invalid IPv6 GeoIP table length');
  let previous=-1n;
  for (let i=0;i<buffer.length;i+=34) {
    let ip=read6(buffer,i);
    const end=read6(buffer,i+16),code=countryCode6(buffer,i);
    if (ip<=previous || end<ip) throw Error('Invalid IPv6 GeoIP range');
    previous=end;
    if (!wanted(code)) continue;
    while (ip<=end) {
      let size=ip===0n?1n<<127n:ip & -ip;
      while (size>end-ip+1n) size>>=1n;
      visit(code,ip,129-size.toString(2).length);
      ip+=size;
    }
  }
}
Object.assign(module.exports,{number6,read6,countryCode6,eachNetwork6});
