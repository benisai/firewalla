'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
test('WAN diagnostics distinguish unknown, upstream NAT, carrier NAT and direct IPv4',()=>{
  const {compare}=require('./public-ip');
  assert.match(compare('192.168.0.9','8.8.8.8').message,/double NAT/);
  assert.match(compare('100.127.1.2','8.8.8.8').message,/carrier/);
  assert.match(compare('8.8.8.8','8.8.8.8').message,/No upstream/);
  assert.equal(compare('10.0.0.1','127.0.0.1').address,undefined);
  const {observe}=require('./alerts'),now=Date.now();
  const sample={observedAt:now,publicAddress:'8.8.8.8'};
  const first=observe({},sample,now);
  assert.equal(first.events.length,0);
  const next=observe(first.state,{...sample,publicAddress:'1.1.1.1'},now);
  assert.equal(next.events.length,1);
  assert.equal(observe(next.state,{...sample,publicAddress:'1.1.1.1'},now).events.length,0);
});
