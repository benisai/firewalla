'use strict';

// Serialized by the policy socket's flock.
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {add}=require('../firerouter/plugins/interface/vlan');
const segments=require('./segments');
const file='/etc/firewalla/vlans.json';
const read=path=>JSON.parse(fs.readFileSync(path,'utf8'));
const ip=(...args)=>execFileSync('/usr/sbin/ip',args,{encoding:'utf8',timeout:3000});
const name=id=>'fwv'+id;
const alias=(parent,id)=>'firewalla:'+parent+':'+id;
const exact=(v,keys)=>v && typeof v==='object' && Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
function check(state,parent) {
  if (!exact(state,['revision','parent','items',...(state?.access!==undefined?['access']:[])]) || !Number.isSafeInteger(state.revision) ||
      state.revision<0 || state.parent!==parent || !/^[A-Za-z][A-Za-z0-9_-]{0,14}$/.test(parent) ||
      !Array.isArray(state.items) || state.items.length>32) throw Error('Invalid VLAN profile');
  const ids=new Set(),labels=new Set();
  for (const v of state.items) {
    if (!exact(v,['vid','name','enabled',...(v?.ipv4?['ipv4']:[])]) || !Number.isInteger(v.vid) || typeof v.enabled!=='boolean' ||
      typeof v.name!=='string' || !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,31}$/.test(v.name) ||
      v.name.trim()!==v.name || ids.has(v.vid) || labels.has(v.name.toLowerCase())) throw Error('Invalid or duplicate VLAN');
    add(parent,name(v.vid),v.vid);
    ids.add(v.vid);
    labels.add(v.name.toLowerCase());
  }
  if (state.items.some(v=>v.ipv4)) require('./routed-lan').validate(state,'uplink',[]);
  if (state.access!==undefined) segments.validate(state);
  return state;
}
function change(state,request) {
  if (exact(request,['revision','parent','grant']) || exact(request,['revision','parent','revoke'])) {
    if (request.parent!==state.parent || request.revision!==state.revision) throw Error('Refresh VLANs');
    const access=[...(state.access||[])];
    if (Object.hasOwn(request,'grant')) access.push(request.grant);
    else {
      if (!Number.isInteger(request.revoke) || !access[request.revoke]) throw Error('Unknown access rule');
      access.splice(request.revoke,1);
    }
    return check({...state,revision:state.revision+1,access},state.parent);
  }
  if (!exact(request,['revision','parent','original','item']) || request.parent!==state.parent ||
      request.revision!==state.revision) throw Error('Refresh VLANs');
  const {original,item}=request;
  if (original===null ? item===null : !state.items.some(v=>v.vid===original)) throw Error('Unknown VLAN');
  if (state.access?.some(r=>r.from===original || r.to===original) &&
      (item?.vid!==original || item.ipv4?.gateway!==state.items.find(v=>v.vid===original).ipv4.gateway))
    throw Error('Revoke access before changing the network');
  const items=state.items.filter(v=>v.vid!==original);
  if (item!==null) items.push(item);
  return check({...state,revision:state.revision+1,items},state.parent);
}

function manager(parent,run=ip) {
  const list=()=>JSON.parse(run('-j','-s','-d','link','show'));
  function inspect(links,id,justCreated=false) {
    const lower=links.find(i=>i.ifname===parent);
    const matches=links.filter(i=>i.ifname===name(id) || (lower &&
      (i.link===parent || i.link_index===lower.ifindex) && i.linkinfo?.info_kind==='vlan' && i.linkinfo.info_data?.id===id));
    if (!matches.length) return {status:'missing'};
    const i=matches[0];
    if (matches.length!==1 || !lower || i.ifname!==name(id) ||
        (i.link!==parent && i.link_index!==lower.ifindex) || i.master ||
        i.linkinfo?.info_kind!=='vlan' || i.linkinfo.info_data?.id!==id ||
        i.linkinfo.info_data.protocol?.toLowerCase()!=='802.1q') return {status:'conflict'};
    if (justCreated && !i.ifalias && !i.flags.includes('UP') && Number.isInteger(i.ifindex))
      return {status:'new',index:i.ifindex};
    if (i.ifalias!==alias(parent,id)) return {status:'conflict'};
    const stats=i.stats64||i.stats;
    return {index:i.ifindex,status:i.flags.includes('UP')?'enabled':'down',carrier:i.flags.includes('LOWER_UP'),
      rx:stats?.rx?.bytes,tx:stats?.tx?.bytes};
  }
  function view(state) {
    const links=list();
    return {...state,items:state.items.map(v=>{
      const live=inspect(links,v.vid);
      if (!v.enabled && live.status==='missing') live.status='disabled';
      return {...v,...live,interface:name(v.vid)};
    })};
  }
  function apply(before,after,persist) {
    check(before,parent);
    check(after,parent);
    const undo=[];
    const get=id=>inspect(list(),id).status;
    function remove(id) {
      if (!['down','enabled'].includes(get(id))) throw Error('VLAN ownership changed');
      run('link','delete','dev',name(id));
    }
    function create(id) {
      run(...add(parent,name(id),id));
      try {
        // Linux may ignore IFLA_IFALIAS on NEWLINK. Set it on the verified
        // down link, then require normal ownership before bringing it up.
        const created=inspect(list(),id,true);
        if (created.status!=='new') throw Error('Unexpected VLAN after creation: '+created.status);
        run('link','set','dev',name(id),'alias',alias(parent,id));
        const owned=inspect(list(),id);
        if (owned.status!=='down' || owned.index!==created.index)
          throw Error('VLAN alias or interface index verification failed');
        // An unnumbered link must not advertise the main LAN's addresses.
        const boot='/run/firewalla-network/ipv6-boot.json';
        const dual=run===ip&&fs.existsSync(boot)&&read(boot).vlans.some(v=>v.vid===id);
        run('link','set','dev',name(id),'arp','off','addrgenmode',dual?'eui64':'none');
        run('link','set','dev',name(id),'up');
        if (get(id)!=='enabled') throw Error('VLAN activation failed');
      } catch(err) {
        try { remove(id); }
        catch (cleanup) { console.error('VLAN cleanup skipped or failed:',cleanup.message); }
        throw err;
      }
    }
    try {
      const links=list();
      const wanted=new Set(after.items.filter(v=>v.enabled).map(v=>v.vid));
      for (const id of wanted) {
        const status=inspect(links,id).status;
        if (status==='conflict') throw Error('VLAN already in use');
        if (status==='missing') {
          create(id);
          undo.push(()=>remove(id));
        } else if (status==='down') {
          run('link','set','dev',name(id),'up');
          undo.push(()=>run('link','set','dev',name(id),'down'));
        }
      }
      for (const {vid,enabled} of before.items) {
        if (!enabled || wanted.has(vid)) continue;
        const old=inspect(links,vid).status;
        if (!['enabled','down'].includes(old)) continue;
        remove(vid);
        undo.push(()=>{
          create(vid);
          if (old==='down') run('link','set','dev',name(vid),'down');
        });
      }
      const result=view(after);
      if (result.items.some(v=>v.enabled && v.status!=='enabled')) throw Error('VLAN verification failed');
      persist(after);
      return result;
    } catch(err) {
      for (const fn of undo.reverse()) try { fn(); } catch { console.error('VLAN rollback incomplete'); }
      throw err;
    }
  }
  return {view,apply};
}

function handle(request,locked=false) {
  const accessEdit=request && typeof request==='object' && ('grant' in request || 'revoke' in request);
  if (accessEdit && !locked)
    return JSON.parse(segments.locked(__filename,['access'],JSON.stringify(request)));
  if (locked && !accessEdit) throw Error('Expected access request');
  const {lan,network}=require('./lan-web').profile();
  const current=check(fs.existsSync(file)?read(file):{revision:0,parent:lan,items:[]},lan);
  const driver=manager(lan);
  const routing=require('./routed-lan');
  function status(result) {
    for (const v of result.items) if (routing.routed(v))
      v.online=fs.existsSync('/run/firewalla-network/vlan-'+v.vid+'.ready');
    return result;
  }
  if (request==='list') return status(driver.view(current));
  if (fs.existsSync('/etc/firewalla/safeguard-checkpoint')) throw Error('Network trial pending');
  let next;
  try {
    next=change(current,request);
    if (request.original && require('./services').referenced(name(request.original)))
      throw Error('Disable LAN services on this VLAN first');
    if (request.original && !next.items.some(v=>v.vid===request.original && routing.routed(v)) &&
        fs.existsSync('/etc/firewalla/custom-rules.json') &&
        read('/etc/firewalla/custom-rules.json').custom.items.some(r=>r.scope==='intf:'+request.original))
      throw Error('Remove network rules for this VLAN first');
    if (request.original && require('./ipv6').referenced(request.original) &&
        !next.items.some(v=>v.vid===request.original && routing.routed(v)))
      throw Error('Remove the IPv6 subnet and reboot before changing this VLAN');
    if (request.original && require('./nat').referenced(name(request.original)) &&
        !next.items.some(v=>v.vid===request.original && routing.routed(v) &&
          JSON.stringify(v.ipv4)===JSON.stringify(current.items.find(old=>old.vid===request.original).ipv4)))
      throw Error('Remove NAT rules for this VLAN first');
    if (request.original && require('./addressing').referenced(name(request.original)) &&
        !next.items.some(v=>v.vid===request.original && routing.routed(v) &&
          v.ipv4.gateway===current.items.find(old=>old.vid===request.original).ipv4.gateway))
      throw Error('Remove static routes and reservations first');
    if (request.original && !next.items.some(v=>v.vid===request.original && routing.routed(v)) &&
        require('./policy-routing').referenced('vlan:'+request.original))
      throw Error('Remove the WAN preference first');
    if (!accessEdit && next.items.some(v=>v.ipv4)) {
      const {wan}=read('/run/firewalla-network/active.json');
      const old=current.items.find(v=>v.vid===request.original);
      const routes=routing.routes().filter(r=>!(routing.routed(old) && r.dev===name(old.vid) &&
        r.protocol==='kernel' && r.prefsrc===old.ipv4.gateway));
      routing.validate(next,wan,[...routes,{dst:network}]);
    }
  } catch { return {error:'invalid'}; }
  function persist(data) {
    fs.writeFileSync(file+'.new',JSON.stringify(data)+'\n',{mode:0o600,flush:true});
    fs.renameSync(file+'.new',file);
  }
  if (accessEdit) {
    const view=driver.view(next);
    if (request.grant && view.items.some(v=>[request.grant.from,request.grant.to].includes(v.vid) && v.status!=='enabled'))
      return {error:'offline'};
    segments.edit(current,next,{lan,network},persist);
    return status(view);
  }
  return status(routing.transition(current,next,request.original,request.item,driver.apply,persist));
}
function lifecycle(action) {
  if (!fs.existsSync(file)) return;
  const saved=read(file);
  const state=check(saved,saved.parent);
  const empty={...state,items:[]};
  const driver=manager(state.parent);
  if (action==='cleanup') return driver.apply(state,empty,()=>{});
  const pending=read('/run/firewalla-network/pending.json');
  if (state.parent!==pending.lan || pending.id!==fs.readFileSync('/etc/firewalla/confirmed','utf8').trim())
    throw Error('VLAN parent differs from confirmed LAN');
  driver.apply(empty,state,()=>{});
  const routing=require('./routed-lan');
  for (const v of state.items.filter(routing.routed)) routing.start(v,true);
}
module.exports={check,change,manager,handle,lifecycle};
if (require.main===module) {
  if (process.argv[2]==='access' && process.argv[3]==='locked') {
    fs.writeFileSync(1,JSON.stringify(handle(JSON.parse(fs.readFileSync(0,'utf8')),true)));
    return;
  }
  if (process.argv[2]!=='selftest' || fs.readlinkSync('/proc/self/ns/net')===fs.readlinkSync('/proc/1/ns/net'))
    throw Error('Isolated network namespace required');
  ip('link','add','testlan','type','dummy');
  ip('link','set','testlan','up');
  const test=manager('testlan');
  const empty={revision:0,parent:'testlan',items:[]};
  const one={...empty,items:[{vid:20,name:'Test',enabled:true}]};
  try { test.apply(empty,one,()=>{}); }
  catch (err) {
    console.error('Isolated VLAN test:',ip('-j','-d','link','show'));
    throw err;
  }
  if (JSON.parse(ip('-j','address','show','dev',name(20)))[0].addr_info?.length)
    throw Error('Unexpected address on VLAN');
  const routing=require('./routed-lan');
  const p=require('../firerouter/core/vlan_lan').plan({vid:20,ipv4:{
    gateway:'10.20.0.1',from:'10.20.0.100',to:'10.20.0.249'}},'testwan');
  ip('link','set','dev',p.lan,'arp','on');
  ip('address','add',p.gateway+'/24','dev',p.lan);
  execFileSync('/usr/sbin/dnsmasq',['--test','--conf-file=-'],{input:p.dnsmasq});
  const ipt=(...args)=>execFileSync('/usr/sbin/iptables',args);
  for (const chain of ['FIREWALLA_IN','FIREWALLA_FWD','FIREWALLA_POLICY']) ipt('-N',chain);
  for (let i=0;i<3;i++) ipt('-A','FIREWALLA_FWD','-j','DROP');
  routing.nat(p,'-A');
  const state={...one,items:[{...one.items[0],ipv4:{gateway:p.gateway,from:'10.20.0.100',to:'10.20.0.249'}}],
    access:[{from:0,to:20,protocol:'tcp',port:443},{from:20,to:0,protocol:'icmp',port:null}]};
  check(state,'testlan');
  p.filter.push(...segments.rules(state,{lan:'testlan',network:'10.10.0.0/24'}));
  require('./nat').selftest();
  require('./ipv6').selftest();
  const addressing=require('./addressing');
  const route={lan:p.lan,dst:'192.0.2.0/24',via:'10.20.0.2'};
  const hosts=addressing.hostText({reservations:[{lan:p.lan,mac:'02:00:00:00:00:01',ip:'10.20.0.8'}]},p);
  execFileSync('/usr/sbin/dnsmasq',['--test','--conf-file=-'],{input:p.dnsmasq+'dhcp-host='+hosts});
  ip(...addressing.args(route,true));
  if (!routing.routes().some(row=>addressing.matches(route,row))) throw Error('Static route missing');
  ip(...addressing.args(route,false));
  p.filter.push(...addressing.filterRows(route,p));
  routing.filter(p,true);
  for (const rule of p.filter) ipt('-C',...rule);
  routing.filter(p,false);
  routing.nat(p,'-D');
  test.apply(one,empty,()=>{});
  if (test.view(one).items[0].status!=='missing') throw Error('Test VLAN removal failed');
}
