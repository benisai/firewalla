'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {change,manager,check}=require(process.cwd()+'/standalone/vlans');
const {add}=require(process.cwd()+'/firerouter/plugins/interface/vlan');
const parent='enp5s0';
const empty={parent,revision:0,items:[]};
const item={name:'Guest',vid:20,enabled:true};
const request={parent,revision:0,original:null,item};
const one=change(empty,request);

function kernel() {
  const links=[{ifname:parent,ifindex:3},{ifname:'enp4s0',ifindex:2}];
  const commands=[];
  const run=(...args)=>{
    if (args[0]==='-j') return JSON.stringify(links);
    commands.push(args);
    assert.equal(args[0],'link');
    if (args[1]==='add') {
      const value=key=>args[args.indexOf(key)+1];
      assert.equal(args[3],parent);
      links.push({ifname:value('name'),ifindex:links.length+2,link:parent,flags:[],stats64:{rx:{bytes:34},tx:{bytes:20}},
        linkinfo:{info_kind:'vlan',info_data:{id:Number(value('id')),protocol:'802.1q'}}});
    } else {
      assert.match(args[3],/^fwv\d+$/);
      const index=links.findIndex(i=>i.ifname===args[3]);
      assert.ok(index>=2);
      if (args[1]==='delete') links.splice(index,1);
      else if (args[4]==='alias') links[index].ifalias=args[5];
      else if (args.at(-1)==='up') links[index].flags=['UP','LOWER_UP'];
      else if (args.at(-1)==='down') links[index].flags=[];
      else assert.deepEqual(args.slice(4),['arp','off','addrgenmode','none']);
    }
  };
  return {links,commands,run,driver:manager(parent,run)};
}

test('FireRouter 802.1Q command and strict parent, tag, revision and label validation',()=>{
  assert.deepEqual(add('eth0','eth0.100',100),['link','add','link','eth0','name','eth0.100','type','vlan','id','100','protocol','802.1Q']);
  for (const vid of [0,-1,4095,1.5,'20',true]) assert.throws(()=>change(empty,{...request,item:{...item,vid}}));
  for (const name of ['','x\ny','<guest>','a'.repeat(33)]) assert.throws(()=>change(empty,{...request,item:{...item,name}}));
  for (const edit of [{parent:'enp4s0'},{revision:1},{original:2},{item:null},{extra:true}])
    assert.throws(()=>change(empty,{...request,...edit}));
  for (const edit of [{vid:30},{name:'other'}])
    assert.throws(()=>change(one,{...request,revision:1,item:{...item,...edit}}));
  assert.throws(()=>check({...empty,items:Array.from({length:33},(_,i)=>({vid:i+1,enabled:false,name:'v'+i}))},parent));
});

test('create, reapply, rename, retag, disable, restore and remove leave both physical ports intact',()=>{
  const {driver,links,commands}=kernel();
  let state=empty;
  function save(next) { return driver.apply(state,next,s=>{state=s;}); }
  const [live]=save(one).items;
  assert.equal(live.status,'enabled');
  assert.equal(live.rx,34);
  assert.equal(live.carrier,true);
  save(one);
  save(change(state,{...request,revision:1,original:20,item:{...item,name:'Guest 2'}}));
  assert.equal(commands.length,4);
  const retagged=change(state,{...request,revision:2,original:20,item:{...item,vid:4094}});
  save(retagged);
  assert.equal(links[2].ifname,'fwv4094');
  assert.equal(save(change(state,{...request,revision:3,original:4094,item:{...item,enabled:false}})).items[0].status,'disabled');
  assert.equal(links.length,2);
  save(one);
  save(change(one,{...request,revision:1,original:20,item:null}));
  assert.equal(links.length,2);
});

test('foreign names, other owners and existing tags are never removed',()=>{
  for (const replacement of [{ifalias:undefined},{ifalias:'external'},{ifname:'other'},{master:'br0'},{link:'enp4s0'}]) {
    const {driver,links,commands}=kernel();
    driver.apply(empty,one,()=>{});
    Object.assign(links[2],replacement);
    assert.throws(()=>driver.apply(empty,one,()=>{}),/in use/);
    driver.apply(one,empty,()=>{});
    assert.equal(links.length,3);
    assert.equal(commands.length,4);
  }
});

test('failure to persist a retag restores the prior interface',()=>{
  const {driver,links}=kernel();
  driver.apply(empty,one,()=>{});
  const next=change(one,{...request,revision:1,original:20,item:{...item,vid:30}});
  assert.throws(()=>driver.apply(one,next,()=>{throw Error('disk full');}),/disk full/);
  assert.equal(links.length,3);
  assert.equal(driver.view(one).items[0].status,'enabled');
});

test('tag only the newly created down link and verify the alias before activation',()=>{
  const {driver,commands,links}=kernel();
  driver.apply(empty,one,()=>{});
  assert.ok(!commands[0].includes('alias'));
  assert.deepEqual(commands[1],['link','set','dev','fwv20','alias','firewalla:enp5s0:20']);
  assert.equal(links[2].ifalias,'firewalla:enp5s0:20');
  assert.equal(commands.at(-1).at(-1),'up');
});

test('a failed alias command keeps the initial error and never deletes an unowned link',()=>{
  const {run,commands}=kernel();
  const driver=manager(parent,(...args)=>{
    if (args[4]==='alias') throw Error('alias command failed');
    return run(...args);
  });
  assert.throws(()=>driver.apply(empty,one,()=>assert.fail()),/alias command failed/);
  assert.equal(commands.length,1);
});
