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
