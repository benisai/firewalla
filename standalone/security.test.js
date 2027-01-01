'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const root=process.cwd();
const bundle=require(root+'/standalone/bundle-integrity');
const {firewall,listeners}=require(root+'/standalone/security');
const {rules}=require(root+'/standalone/hardening');
const web=require(root+'/standalone/lan-web');
const dns=require(root+'/standalone/dns-policy');
const profile=require(root+'/firerouter/network/ubuntu.example.json');
const plan=require(root+'/firerouter/core/ubuntu').render(profile);
const hash=obj=>createHash('sha256').update(JSON.stringify(obj)).digest('hex');

test('Gold tree and pin match the reviewed checkout, including nested packages and native files',()=>{
  assert.equal(fs.readFileSync('scripts/NODE_MODULES_REVISION.gold','utf8').trim(),bundle.pin);
  const result=bundle.inspect('.standalone/'+bundle.pin);
  assert.equal(result.digest,bundle.expected);
  assert.equal(result.packages.length,555);
  assert.equal(result.addons,4);
  assert.equal(bundle.direct.length,8);
});
test('bundle fingerprint changes for modified content and redirected symlinks',t=>{
  const dir=fs.mkdtempSync(require('node:os').tmpdir()+'/bundle-');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  fs.mkdirSync(dir+'/node_modules');
  const file=dir+'/node_modules/module.js';
  fs.writeFileSync(file,'a');
  fs.symlinkSync('module.js',file+'.link');
  const original=bundle.inspect(dir).digest;
  fs.writeFileSync(file,'b');
  assert.notEqual(bundle.inspect(dir).digest,original);
  fs.writeFileSync(file,'a');
  fs.unlinkSync(file+'.link');
  fs.symlinkSync('changed',file+'.link');
  assert.notEqual(bundle.inspect(dir).digest,original);
});
test('private backends and explicit dashboard listeners only',()=>{
  const lan='10.10.0.1',wan='192.168.1.2';
  const output=['127.0.0.1:6379','[::1]:6379','127.0.0.1:8837','127.0.0.1:8838',lan+':80']
    .map(s=>'LISTEN 0 128 '+s+' *:*').join('\n');
  listeners(output,[lan]);
  for(const extra of ['*:80','[::]:8838','0.0.0.0:6379',wan+':80'])
    assert.throws(()=>listeners(output+'\nLISTEN 0 128 '+extra+' *:*',[lan]));
  listeners(output+'\nLISTEN 0 128 '+wan+':80 *:*',[lan,wan]);
});
test('read-only firewall audit checks approved rules, hook order, exceptions and policy before ACCEPT',()=>{
  const connection={client:'192.0.2.2',port:'22'};
  const guards=Object.fromEntries(['ip6tables','iptables'].map(t=>[t,rules(profile,connection,t)]));
  const settings={connection,approved:hash(guards),profile:hash(profile)};
  const hooks=dns.rules({...plan,nativeCapable:true,familyCapable:true,bypassCapable:true},dns.defaults);
  const wan={lan:plan.wan,network:'0.0.0.0/0',gateway:'192.0.2.1',isWan:true};
  const fixture={INPUT:['-j FIREWALLA_IN'],FORWARD:['-j FIREWALLA_FWD']};
  for(const line of guards.iptables.concat(guards.ip6tables)){
    const [,c,...args]=line.split(' ');
    (fixture[c]??=[]).push(args.join(' '));
  }
  fixture.FIREWALLA_IN.unshift(web.rule(plan).join(' '));
  fixture.FIREWALLA_FWD=require(root+'/firerouter/core/ubuntu-network').forwarding(plan).map(a=>a.join(' '));
  for(const hook of hooks.filter.hooks){
    const [c,...args]=hook.split(' ');
    fixture[c].unshift(args.join(' '));
  }
  const check=(tables,remote=null,vlans=[],access=[],backup=null,staticRows=[],nat=false,ipv6=false)=>firewall(JSON.stringify(profile),settings,plan,remote,(tool,w,timeout,op,c,...args)=>{
    assert.equal(w,'-w');
    if(op==='-t') {assert.equal(c,'nat');assert.equal(args[0],'-C');return;}
    if(op==='-C') {assert.ok(tables[c].includes(args.join(' ')));return;}
    assert.equal(op,'-S');
    return tables[c].map(line=>'-A '+c+' '+(tool==='ip6tables'?line.replace('FIREWALLA_','FIREWALLA6_'):line)).join('\n');
  },vlans,access,backup,staticRows,nat,ipv6);
  check(fixture);
  const sampled=structuredClone(fixture);
  const sampler=require('./blocked').logArgs('FIREWALLA_FWD').join(' ');
  sampled.FIREWALLA_FWD.splice(-1,0,sampler);
  check(sampled);
  sampled.FIREWALLA_FWD.splice(-2,1,sampler.replace('12/minute','50/minute'));
  assert.throws(()=>check(sampled));
  const dualStack=structuredClone(fixture);
  for (const line of require('./ipv6').hooks) {
    const [chain,...rest]=line.split(' ');
    dualStack[chain].unshift(rest.join(' '));
  }
  const check6=()=>check(dualStack,null,[],[],null,[],false,true);
  check6();
  dualStack.FIREWALLA6_FWD.unshift('-j ACCEPT');
  assert.throws(check6,/IPv6 hook/);
  const translated=structuredClone(fixture);
  const checkNat=()=>check(translated,null,[],[],null,[],true);
  const jump=require('./nat').hook.split(' ').slice(1).join(' ');
  translated.FIREWALLA_FWD.unshift(jump);
  checkNat();
  translated.FIREWALLA_FWD.shift();
  translated.FIREWALLA_FWD.splice(1,0,jump);
  checkNat();
  translated.FIREWALLA_FWD.splice(1,1);
  translated.FIREWALLA_FWD.splice(2,0,jump);
  assert.throws(checkNat,/DNAT guard/);
  const downstream=structuredClone(fixture);
  const staticRows=require('./addressing').filterRows({dst:'192.0.2.0/24'},plan);
  downstream.FIREWALLA_FWD.splice(2,0,...staticRows.map(r=>r.slice(1).join(' ')));
  check(downstream,null,[],[],null,staticRows);
  assert.throws(()=>check(downstream),/expected/);
  downstream.FIREWALLA_FWD.splice(2,2,...downstream.FIREWALLA_FWD.slice(2,4).reverse());
  assert.throws(()=>check(downstream,null,[],[],null,staticRows),/device policy/);
  const segmented=structuredClone(fixture);
  const guest={vid:20,enabled:true,ipv4:{gateway:'10.20.0.1',from:'10.20.0.100',to:'10.20.0.249'}};
  const access=[{from:0,to:20,protocol:'tcp',port:443}];
  for (const [chain,...args] of require('../firerouter/core/vlan_lan').plan(guest,plan.wan).filter)
    segmented[chain].splice(chain==='FIREWALLA_IN'?0:2,0,args.join(' '));
  const rows=require('./segments').rules({items:[guest],access},plan);
  segmented.FIREWALLA_FWD.splice(2,0,...rows.map(r=>r.slice(1).join(' ')));
  check(segmented,null,[guest],access);
  const dual=structuredClone(segmented);
  const core=require('../firerouter/core/standby');
  const extra=core.extra([plan,require('../firerouter/core/vlan_lan').plan(guest,plan.wan)],'backup');
  dual.FIREWALLA_FWD.splice(2,0,...extra.filter.map(r=>r.slice(1).join(' ')));
  dual.FIREWALLA_IN.unshift(...core.host(plan.network,'backup').map(r=>r.slice(1).join(' ')));
  check(dual,null,[guest],access,'backup');
  assert.throws(()=>check(dual,null,[guest],access),/expected/);
  assert.throws(()=>check(segmented,null,[guest]),/expected/);
  segmented.FIREWALLA_FWD.splice(2,2,...segmented.FIREWALLA_FWD.slice(2,4).reverse());
  assert.throws(()=>check(segmented,null,[guest],access),/device policy/);
  const remote=structuredClone(fixture);
  remote.FIREWALLA_IN.splice(-1,0,web.rule(wan).join(' '));
  check(remote,wan);
  assert.throws(()=>check(remote));
  for(const chain of ['INPUT','FORWARD','FIREWALLA6_FWD','FIREWALLA_IN','FIREWALLA6_IN']){
    assert.throws(()=>check({...fixture,[chain]:['-j ACCEPT',...fixture[chain]]}));
  }
  const moved=structuredClone(fixture);
  moved.FIREWALLA_FWD.unshift(moved.FIREWALLA_FWD.splice(2,1)[0]);
  assert.throws(()=>check(moved),/precede/);
  settings.approved='';
  assert.throws(()=>check(fixture),/approval/);
});

test('only repeated copies of scoped native DNS returns get a warning',()=>{
  const {inputRules}=require(root+'/standalone/security');
  const lan={lan:'enp5s0',network:'10.10.0.0/24',gateway:'10.10.0.1'};
  const pair=['tcp','udp'].map(p=>'-A FIREWALLA_IN -s 10.10.0.0/24 -d 10.10.0.1/32 -i enp5s0 -p '+p+
    ' -m '+p+' --dport 1054 -m conntrack --ctstate DNAT --ctproto '+(p==='tcp'?6:17)+' --ctorigdstport 53 -j RETURN');
  const family='-A FIREWALLA_IN -j FW_DNS_FAMILY';
  const extra=pair[0].replace('enp5s0','enp4s0');
  const warnings=[];
  assert.deepEqual(inputRules([family,...pair,...pair,...pair,extra,extra],lan,m=>warnings.push(m)),
    [family,...pair,extra,extra]);
  assert.match(warnings[0],/4 duplicate/);
  assert.throws(()=>inputRules([...pair,family,...pair],lan),/before family/);
});
