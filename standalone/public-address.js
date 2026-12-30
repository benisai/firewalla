'use strict';
const {BlockList,isIPv4}=require('node:net');
const {networkInterfaces}=require('node:os');
const excluded=new BlockList();
for (const cidr of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16',
  '172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16',
  '198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']) {
  const [ip,bits]=cidr.split('/');
  excluded.addSubnet(ip,Number(bits));
}
function publicAddress(ip,interfaces=networkInterfaces()) {
  return isIPv4(ip) && !excluded.check(ip) &&
    !Object.values(interfaces).flat().some(entry=>entry.address===ip);
}

module.exports={publicAddress};
