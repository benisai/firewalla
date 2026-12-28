'use strict';

// Replay a synthetic DNS exchange locally. No packet is sent on the wire.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');

function fixture() {
  const pcap = [Buffer.from('d4c3b2a1020004000000000000000000ffff000001000000','hex')];
  for (const answer of [false,true]) {
    const dns = Buffer.from((answer ? 'abcd81800001000100000000' : 'abcd01000001000000000000') +
      '04666c6f7704746573740000010001' + (answer ? 'c00c000100010000003c0004c0000209' : ''),'hex');
    const eth = Buffer.from(answer ? '0200000000010200000000020800' : '0200000000020200000000010800','hex');
    const ip = Buffer.from('450000000001000040110000' + (answer ? 'c0000202c0000201' : 'c0000201c0000202'),'hex');
    const udp = Buffer.from(answer ? '0035d43100000000' : 'd431003500000000','hex');
    ip.writeUInt16BE(28 + dns.length,2);
    udp.writeUInt16BE(8 + dns.length,4);
    const frame = Buffer.concat([eth,ip,udp,dns]);
    const hdr = Buffer.alloc(16);
    hdr.writeUInt32LE(1700000000,0);
    hdr.writeUInt32LE(answer ? 1000 : 0,4);
    hdr.writeUInt32LE(frame.length,8);
    hdr.writeUInt32LE(frame.length,12);
    pcap.push(hdr,frame);
  }
  return Buffer.concat(pcap);
}

function probe(binary = '/opt/zeek/bin/zeek') {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(),'firewalla-zeek-'));
  try {
    fs.writeFileSync(path.join(cwd,'probe.pcap'),fixture());
    // Replay can advance Zeek's clock far enough to rotate dns.log before we read it.
    // Override the live policy only for this isolated, two-packet capture.
    execFileSync(binary,['-C','-r','probe.pcap',path.join(__dirname,'local.zeek'),
      'Log::default_rotation_interval=0secs'],
      {cwd,timeout:30000,stdio:'inherit'});
    const records = name => fs.readFileSync(path.join(cwd,name+'.log'),'utf8').trim().split('\n').map(JSON.parse);
    assert(records('dns').some(r => r.query === 'flow.test' && r.orig_l2_addr === '02:00:00:00:00:01'));
    assert(records('conn').some(r => r['id.orig_h'] === '192.0.2.1' && r['id.resp_p'] === 53));
    assert(records('heartbeat').length);
    const flows = require('./flows');
    const reader = flows.reader(cwd,'probe',0,()=>1700000001000);
    try {
      const device = {ipv4:'192.0.2.1',mac:'02:00:00:00:00:01'};
      const rows = flows.forDevice(reader.poll(),{},device);
      assert(rows.some(r=>r.host === 'flow.test' && r.port === 53 && r.direction === 'Outbound'));
    } finally { reader.close(); }
    console.log('Zeek offline DNS, MAC, connection, flow and heartbeat replay passed');
  } finally {
    fs.rmSync(cwd,{recursive:true,force:true});
  }
}

module.exports = {fixture,probe};
if (require.main === module) probe();
