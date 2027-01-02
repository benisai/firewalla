'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const clock=require('./lan-time'),ctx={wan:'wan0',links:[{lan:'lan0',gateway:'10.0.0.1',network:'10.0.0.0/24'},
  {lan:'fwv30',gateway:'10.30.0.1',network:'10.30.0.0/24',vid:30}]};
test('NTP redirect requires a synchronized matching LAN source and falls back to gateway only',()=>{
  const values={lan:'lan0',source:'pool.ntp.org',redirect:true};
  const live=clock.health(values,'',()=> 'Stratum : 3\nLeap status : Normal');
  assert.throws(()=>clock.validate(values,ctx,{},live));
  const s=clock.validate(values,ctx,values,live);
  assert.ok(clock.rules(s,ctx,{} )[1].includes('10.0.0.1'));
  assert.ok(!clock.rules(s,ctx,live)[1].includes('10.0.0.1'));
  assert.throws(()=>clock.validate({...values,lan:'wan0'},ctx,values,live));
  assert.throws(()=>clock.validate({...values,source:'a\nb'},ctx,values,live));
});
