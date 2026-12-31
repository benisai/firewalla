'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
process.env.FIREWALLA_STANDALONE='1';
const base=process.cwd();
const backup=require(base+'/standalone/backup');
const network=require(base+'/firerouter/network/ubuntu.example.json');
const mac='02:00:00:00:00:01', password='testing local recovery';
const mock=()=>({
  version:1,created:Date.now(),network:structuredClone(network),names:{[mac]:'Pixel'},
  quality:{enp1s0:{enabled:true,target:'1.1.1.1',minutes:5}},
  policy:{intrusion:{revision:2,mode:'prevent'},protect:{revision:1,mode:'monitor',targets:['example.test']},quotas:{revision:0,rules:[],over:{}},manual:[],blocked:[mac],isolated:[],auto:{enabled:true,approved:[mac],pending:[]},
    groups:{revision:4,items:[{uid:'2',name:'Family',type:'group',createTs:1,blocked:false,schedule:null,members:[mac]}]},
    schedules:{},rules:{revision:3,items:[{uid:'1',target:'example.com',type:'domain',port:'',action:'block',protocol:'any',disabled:false,scope:'tag:2'}]},
    queue:{revision:1,enabled:true,upload:10,download:100,rules:[{priority:'high',scope:'tag:2',upload:null,download:20}]}},
  dns:{mode:'local',normal:'',block:'example.org',allow:'',subscriptions:[],provider:'off',
    settings:{default:true,protect:true,encrypted:false,devices:{[mac]:1},family:{default:false,devices:{[mac]:1}}}}
});
function temp(t) {
  const dir=fs.mkdtempSync(os.tmpdir()+'/firebackup-');
  t.after(()=>fs.rmSync(dir,{force:true,recursive:true}));
  return dir;
}
test('authenticated settings round trip and verification from the packaged CLI',t=>{
  const path=temp(t)+'/test.fwb',data=mock();
  backup.save(path,data,password);
  const bytes=fs.readFileSync(path);
  assert.equal(fs.statSync(path).mode&0o777,0o600);
  assert.ok(!bytes.includes('Pixel'));
  assert.deepEqual(backup.load(path,password),data);
  assert.throws(()=>backup.save(path,data,password),/EEXIST/);
  assert.throws(()=>backup.open(bytes,'incorrect password'),/damaged/);
  bytes[50]^=1;
  assert.throws(()=>backup.open(bytes,password),/damaged/);
  assert.throws(()=>backup.open(Buffer.from('bad'),password));
  assert.throws(()=>backup.seal(data,'short'));
  const result=require('node:child_process').execFileSync(process.execPath,
    ['--no-addons',base+'/standalone/backup.js','--verify-backup',path],{input:password,encoding:'utf8'});
  assert.match(result,/1 groups/);
  assert.doesNotMatch(result,/Pixel/);
});
test('recovery plan compares compatible sections without writing or exposing names',t=>{
  const before=mock(),next=structuredClone(before);
  const path=temp(t)+'/verified.fwb';
  backup.saveVerified(path,before,password);
  assert.match(backup.recoveryPlan(before,backup.load(path,password)),/sections: none/);
  next.names[mac]='Private tablet';
  next.policy.blocked=[];
  const plan=backup.recoveryPlan(before,next);
  assert.match(plan,/blocked, names/);
  assert.doesNotMatch(plan,/Pixel|Private tablet|02:00/);
  assert.deepEqual(before.policy.blocked,[mac]);
  next.dns=null;
  assert.throws(()=>backup.recoveryPlan(before,next));
});
test('reject invalid settings and unknown paths before writing',()=>{
  const data=mock();
  backup.validate(data);
  for (const mutate of [d=>d.version=2,d=>d.policy['../admin.sha256']='x',d=>d.names[mac]='bad\nname',
    d=>d.network.interface.phy.enp2s0.enabled=false,d=>d.policy.groups.items[0].members=['bad'],
    d=>d.policy.auto.pending=[mac],d=>d.policy.rules.items[0].target='bad',d=>d.policy.queue.upload=-1,
    d=>d.dns.block='server=/bad/',d=>d.dns.provider='untrusted',d=>d.dns.settings.devices[mac]=3,
    d=>d.quality.enp1s0.target='10.0.0.1',d=>d.policy.manual=[{action:'unknown'}]]) {
    const copy=structuredClone(data);
    mutate(copy);
    assert.throws(()=>backup.validate(copy));
  }
});
test('preserve interface roles and reject different LAN or unavailable DNS',()=>{
  const before=mock(), next=mock();
  next.network=JSON.parse(JSON.stringify(network).replaceAll('enp1s0','wan1'));
  next.quality={wan1:before.quality.enp1s0};
  const mapped=backup.compatible(before,next);
  assert.deepEqual(mapped.quality,before.quality);
  assert.equal(mapped.network,before.network);
  next.network=JSON.parse(JSON.stringify(network).replaceAll('10.10.0.','10.11.0.'));
  assert.throws(()=>backup.compatible(before,next),/gateway/);
  assert.throws(()=>backup.compatible(before,{...before,dns:null}),/DNS policy/);
});
test('rollback reverses applied operations and continues if an undo step fails',async()=>{
  const log=[];
  await assert.rejects(backup.transaction(async undo=>{
    undo(()=>log.push('first'));
    undo(()=>{throw Error('error');});
    undo(()=>log.push('last'));
    throw Error('apply failed');
  }),/Rollback incomplete/);
  assert.deepEqual(log,['last','first']);
});

test('capture and restore only selected files, restore exact originals after policy failure',async t=>{
  const dir=temp(t);
  const path='/etc/firewalla/';
  for (const key of ['existsSync','readFileSync','writeFileSync','renameSync','chmodSync','rmSync','unlinkSync']) {
    const original=fs[key];
    t.mock.method(fs,key,(...args)=>original(...args.map((v,i)=>
      (i===0 || key==='renameSync') && typeof v==='string' && v.startsWith(path)?dir+'/'+v.slice(path.length):v)));
  }
  fs.writeFileSync(dir+'/network.json',JSON.stringify(network));
  fs.writeFileSync(dir+'/admin.sha256','exclude-me');
  fs.writeFileSync(dir+'/device-blocks.json','[]\n');
  const state=new Map();
  const call=async (op,key,value)=>{
    if (op==='set') state.set(key,value);
    else if (op==='del') state.delete(key);
    else if (op==='get') return state.get(key);
    else if (op==='hgetall') return {};
    else if (op!=='eval') assert.fail(op);
  };
  const before=await backup.capture(call);
  assert.ok(!JSON.stringify(before).includes('exclude-me'));
  const next={...mock(),dns:null};
  const core=require(base+'/standalone/policies');
  t.mock.method(require(base+'/standalone/lan-web'),'profile',()=>({}));
  let fail=true;
  t.mock.method(core,'update',action=>{
    assert.equal(action,'reload');
    if (fail) {fail=false;throw Error('simulated failure');}
    return {qos:JSON.parse(fs.readFileSync(dir+'/qos.json','utf8')||'{}'),qosActive:true};
  });
  const original=fs.readdirSync(dir);
  fs.writeFileSync(dir+'/qos.json',JSON.stringify(before.policy.queue));
  await assert.rejects(backup.restore(before,next,call),/reapplied/);
  assert.equal(fs.readFileSync(dir+'/device-blocks.json','utf8'),'[]\n');
  assert.deepEqual(fs.readdirSync(dir).sort(),[...original,'qos.json'].sort());
  assert.equal(state.size,0);
  await backup.restore(before,next,call);
  const after=await backup.capture(call);
  assert.deepEqual(after.policy,next.policy);
  assert.deepEqual(after.quality,next.quality);
  assert.equal(fs.readFileSync(dir+'/admin.sha256','utf8'),'exclude-me');
});
