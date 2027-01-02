'use strict';

const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {isIPv4} = require('node:net');
const {Address4} = require('ip-address');
const ids=require('./intrusion');
const intel=require('./protect');
const quotaCore=require('./quotas');
const qosCore=require('./qos');
const stats = require('./rule-stats');
const customCore = require('./custom-rules');
const incoming = require('./geo-inbound');
const groupsCore = require('./groups');
const PolicyCore = require('../alarm/PolicyCore');
const {Rule} = require('../net2/Iptables');
const isMac = require('../net2/isMacAddress');

const quarantine = require('./quarantine');
const chain = 'FIREWALLA_POLICY';
const fields = new Set(['type', 'target', 'action', 'scope', 'seq', 'disabled', 'protocol', 'remotePort']);
const validMac = mac => typeof mac === 'string' && isMac(mac) &&
  !(parseInt(mac.slice(0, 2), 16) & 1) && mac !== '00:00:00:00:00:00';

function normalize(raw, index) {
  const check = (ok, field) => {
    if (!ok) throw Error('Invalid policy ' + (index + 1) + ' (' + field + ')');
  };
  check(raw && Object.getPrototypeOf(raw) === Object.prototype &&
    Object.keys(raw).every(k => fields.has(k)), 'fields');
  const {type, target, action, seq = 2, disabled = false, protocol, remotePort} = raw;
  check(['allow', 'block'].includes(action), 'action');
  check([1, 2, 3].includes(seq) && [true,false,0,1,'0','1'].includes(disabled), 'flags');
  check(protocol === undefined || ['tcp','udp'].includes(protocol), 'protocol');
  check(remotePort === undefined || (protocol && Number.isInteger(remotePort) &&
    remotePort > 0 && remotePort <= 65535), 'remotePort');
  let scope = raw.scope;
  if (type === 'mac') {
    check(scope === undefined && validMac(target), 'device MAC');
    scope = [target];
  } else if (type === 'ip') {
    check(isIPv4(target), 'destination');
  } else {
    check(type === 'net' && typeof target === 'string' &&
      /^[0-9.]+\/(?:[0-9]|[12]\d|3[0-2])$/.test(target) && isIPv4(target.split('/')[0]) &&
      new Address4(target).startAddress().correctForm() === target.split('/')[0], 'destination subnet');
  }
  check(scope === undefined || (Array.isArray(scope) && scope.length > 0 &&
    scope.length <= 128 && scope.every(validMac)), 'scope');
  return Object.assign(new PolicyCore(), {type, target, action, seq, disabled, scope, protocol, remotePort});
}

function orderedManual(input) {
  if (!Array.isArray(input) || input.length > 1024) throw Error('Expected at most 1024 policies');
  return input.map((raw,index)=>Object.assign(normalize(raw,index),{number:index+1})).filter(p => !p.isDisabled()).sort((a,b) => a.priorityCompare(b));
}

function compile(input) {
  const active=orderedManual(input);
  const lines = ['*filter', '-F ' + chain];
  for (const p of active) {
    for (const mac of p.scope || [null]) {
      const rule = new Rule().chn(chain);
      if (mac) rule.mdl('mac', '--mac-source ' + mac.toUpperCase());
      if (p.type !== 'mac') rule.dst(p.target);
      if (p.protocol) rule.pro(p.protocol);
      if (p.remotePort) rule.dport(String(p.remotePort));
      // RETURN leaves forwarding and connection-state checks in FireRouter's hands.
      rule.jmp(p.isBlockAction() ? 'DROP' : 'RETURN');
      lines.push('-A ' + rule.essential());
    }
  }
  if (lines.length > 4098) throw Error('Too many expanded rules');
  return {count: active.length, rules: lines.length - 2, input: [...lines,'COMMIT',''].join('\n')};
}

function apply(plan, execute = execFileSync) {
  const restore=(input,args)=>execute('/usr/sbin/iptables-restore',['--wait','5','--noflush',...args],
    {input, timeout:10000,stdio:['pipe','pipe','pipe']});
  const {ingress=[],priorIngress=[]}=plan;
  const guard=incoming.transaction(ingress,priorIngress);
  const prepare=sample=>{
    const input=stats.instrument(plan.input,sample);
    const inbound=guard&&stats.instrument(guard,sample);
    restore(input,['--test']);
    if (inbound) restore(inbound,['--test']);
    return {input,inbound};
  };
  let prepared;
  try { prepared=prepare(true); }
  catch (err) {
    if (!(stats.instrument(plan.input,true)+stats.instrument(guard,true)).includes(' -j LOG ')) throw err;
    console.error('Rule audit sampling unavailable. Using packet counters only.');
    prepared=prepare(false);
  }
  if (prepared.inbound) restore(prepared.inbound,[]);
  try { restore(prepared.input,[]); }
  catch (err) {
    if (prepared.inbound) {
      const rollback=incoming.transaction(priorIngress,ingress);
      try { restore(stats.instrument(rollback,true),[]); }
      catch { restore(stats.instrument(rollback,false),[]); }
    }
    throw err;
  }
}

// A dashboard pause always precedes manual exceptions. Never edit policies.json.
function combined(manual, blocked, scheduled={}, lines=[]) {
  if (!Array.isArray(blocked) || blocked.length > 512 || !blocked.every(validMac))
    throw Error('Invalid block list');
  const first = compile([...new Set([...blocked,...Object.keys(scheduled)])].map(target => ({type:'mac',target,action:'block'})));
  const base = compile(manual);
  // Existing administrator rules precede dashboard exceptions.
  const input=first.input.replace(/COMMIT\n$/, '') + base.input.split('\n').slice(2).join('\n');
  return {count:first.count + base.count, rules:first.rules + base.rules + lines.length,
    input:lines.length?input.replace(/COMMIT\n$/,lines.join('\n')+'\nCOMMIT\n'):input};
}

function automatic(request, {config='/etc/firewalla/',runtime='/run/firewalla-network/',
  isolate=quarantine.enforce, discover=quarantine.seen} = {}) {
  const file = config+'new-devices.json', status = runtime+'policies.json';
  const current = JSON.parse(fs.readFileSync(status,'utf8'));
  const prior = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file,'utf8')) : quarantine.defaults;
  quarantine.check(prior);
  if (JSON.stringify(current.auto || quarantine.defaults) !== JSON.stringify(prior))
    throw Error('Automatic quarantine state mismatch');
  const approved = new Set(prior.approved), pending = new Set(prior.pending);
  let enabled = prior.enabled;
  // Reserve the last queue slot for an explicit revocation before polling new arrivals.
  const revoking = Object.keys(request || {}).length === 1 && validMac(request?.revoke);
  if (revoking && (!approved.delete(request.revoke) || pending.size >= 512))
    throw Error('Approval unavailable or pending queue full');
  if (revoking) pending.add(request.revoke);
  if (enabled) {
    for (const mac of discover()) {
      if (pending.size < 512 && !approved.has(mac)) pending.add(mac);
    }
  }
  if (request === 'sync') {
    if (pending.size === prior.pending.length) return current;
  } else if (typeof request?.enabled === 'boolean' && Object.keys(request).length === 2 &&
             request.enabled !== enabled && Array.isArray(request.known)) {
    quarantine.validate(request.known);
    enabled = request.enabled;
    if (!enabled && request.known.length) throw Error('Unexpected trusted devices');
    for (const mac of request.known) if (!pending.has(mac)) approved.add(mac);
  } else if (Object.keys(request || {}).length === 1 && validMac(request?.approve) &&
             pending.delete(request.approve)) {
    approved.add(request.approve);
  } else if (!revoking) throw Error('Invalid automatic quarantine request');
  const auto = {enabled,approved:[...approved],pending:[...pending]};
  quarantine.check(auto);
  const next = {...current,auto};
  fs.writeFileSync(file+'.new',JSON.stringify(auto),{mode:0o600});
  fs.writeFileSync(status+'.new',JSON.stringify(next),{mode:0o644});
  if (request !== 'sync') isolate(current.quarantined || [],'device',auto);
  try {
    fs.renameSync(file+'.new',file);
    fs.renameSync(status+'.new',status);
  } catch (err) {
    if (request !== 'sync') isolate(current.quarantined || [],'device',prior);
    fs.writeFileSync(file+'.new',JSON.stringify(prior),{mode:0o600});
    fs.renameSync(file+'.new',file);
    throw err;
  }
  return next;
}

function update(action, request, {config='/etc/firewalla/', runtime='/run/firewalla-network/', geography=customCore.geo.manager(runtime), shape=qosCore.manager(runtime).apply, install=apply, lookup=customCore.lookup, now=Date.now(), isolate=quarantine.enforce} = {}) {
  const manual = config + 'policies.json', blocks = config + 'device-blocks.json';
  const isolated = config + 'device-quarantine.json';
  const changingIsolation = action === 'device' && typeof request?.quarantined === 'boolean';
  const threatFile=config+'protect.json';
  const protecting=action==='device' && Object.hasOwn(request||{},'protect');
  const timeCore=require('./budgets'),timeFile=config+'budgets.json';
  const timing=action==='device' && Object.hasOwn(request||{},'budgets');
  const quotaFile=config+'quotas.json';
  const metering=action==='device' && Object.hasOwn(request||{},'quotas');
  const priorQuotas=fs.existsSync(quotaFile)?quotaCore.check(JSON.parse(fs.readFileSync(quotaFile,'utf8'))):quotaCore.empty;
  let quotas=priorQuotas;
  const qosFile=config+'qos.json';
  const shaping=action==='device' && Object.hasOwn(request||{},'qos');
  const ruleFile=config+'custom-rules.json';
  const editing=action==='device' && Object.hasOwn(request||{},'rule');
  const groupFile=config+'device-groups.json';
  const grouping=action==='device' && Object.hasOwn(request||{},'group');
  const scheduleFile=config+'device-schedules.json';
  const scheduling=action==='device' && Object.hasOwn(request||{},'schedule');
  const idsFile=config+'intrusion.json';
  const configuring=action==='device' && Object.hasOwn(request||{},'intrusion');
  const containing=action==='device' && Object.hasOwn(request||{},'contain');
  const file = timing ? timeFile : configuring ? idsFile : protecting ? threatFile : metering ? quotaFile : shaping ? qosFile : editing ? ruleFile : grouping ? groupFile : scheduling ? scheduleFile : changingIsolation ? isolated : blocks;
  const status = runtime + 'policies.json';
  const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));
  const auto = fs.existsSync(config+'new-devices.json') ? read(config+'new-devices.json') : quarantine.defaults;
  quarantine.check(auto);
  const base = action !== 'reload' && !fs.existsSync(manual) ? [] : read(manual);
  const digest = require('node:crypto').createHash('sha256').update(JSON.stringify(base)).digest('hex');
  const saved = fs.existsSync(blocks) ? read(blocks) : [];
  const priorIsolation = fs.existsSync(isolated) ? read(isolated) : [];
  quarantine.validate(priorIsolation);
  let quarantined = priorIsolation;
  const oldQos=fs.existsSync(qosFile)?qosCore.check(read(qosFile)):qosCore.empty;
  let qos=oldQos;
  const priorGroups=fs.existsSync(groupFile)?read(groupFile):groupsCore.empty;
  let groups=priorGroups;
  const priorTime=fs.existsSync(timeFile)?timeCore.check(read(timeFile),groups):timeCore.empty;
  let budgets=priorTime;
  const original=fs.existsSync(scheduleFile)?read(scheduleFile):{};
  const schedules={...original};
  const current=action==='device'||action==='tick'?read(status):null;
  const savedIntel=fs.existsSync(threatFile)?read(threatFile):{protect:intel.empty};
  let protect=intel.check(savedIntel.protect);
  const previousMaps=current?.threatMaps||savedIntel.threatMaps||{};
  const disk=fs.existsSync(ruleFile)?read(ruleFile):{custom:customCore.empty,addresses:{}};
  let custom=disk.custom;
  const cache=current?.addresses||disk.addresses;
  const priorIds=fs.existsSync(idsFile)?ids.check(read(idsFile)):ids.empty;
  let intrusion=priorIds;
  const priorHolds=current?.containment||[];
  let containment=changingIsolation?priorHolds:ids.active(priorHolds,now);
  const applied=current||(action==='reload'&&fs.existsSync(status)?read(status):null);
  const previousGeo=applied?.geoVersion || customCore.geo.legacy;
  const priorRules=customCore.effective(applied?.custom||custom,applied?.ruleContext);
  const nets=customCore.networks(config);
  const oldLines=ids.lines(priorHolds).concat(intel.lines(intel.effective(protect,current?.ipsum),previousMaps),customCore.expand(priorRules,priorGroups,cache,validMac,true,previousGeo));
  const previous=combined(base,saved,current?.scheduled,oldLines);
  const prior=timing?priorTime:configuring?priorIds:protecting?savedIntel:metering?priorQuotas:shaping?oldQos:editing?disk:grouping?priorGroups:scheduling?original:changingIsolation?priorIsolation:saved;
  let blocked = saved;
  if (current) {
    if (current.digest !== digest && !(current.digest === undefined && current.rules === 0 &&
        !fs.existsSync(manual) && !saved.length)) throw Error('Reload manual policies first');
    if (JSON.stringify(current.blocked || []) !== JSON.stringify(saved)) throw Error('Block state mismatch');
    if (JSON.stringify(current.quarantined || []) !== JSON.stringify(priorIsolation)) throw Error('Quarantine state mismatch');
    if (JSON.stringify(current.intrusion||ids.empty)!==JSON.stringify(priorIds)) throw Error('Intrusion state mismatch');
    if (JSON.stringify(current.protect||intel.empty)!==JSON.stringify(protect)) throw Error('Active Protect state mismatch');
    if (JSON.stringify(current.quotas||quotaCore.empty)!==JSON.stringify(priorQuotas)) throw Error('Quota state mismatch');
    if (JSON.stringify(current.qos||qosCore.empty)!==JSON.stringify(oldQos)) throw Error('Queue state mismatch');
    if (JSON.stringify(current.custom||customCore.empty)!==JSON.stringify(custom)) throw Error('Custom rule state mismatch');
    if (JSON.stringify(current.groups||groupsCore.empty)!==JSON.stringify(priorGroups)) throw Error('Group state mismatch');
    if (JSON.stringify(current.schedules||{})!==JSON.stringify(original)) throw Error('Schedule state mismatch');
  }
  if (timing) {
    if (Object.keys(request).length!==2||request.groupRevision!==groups.revision||
        request.budgets.revision!==priorTime.revision) throw Error('Refresh time budgets');
    budgets=timeCore.check({...request.budgets,revision:priorTime.revision+1},groups);
    const end=quotaCore.cycle('daily',now).end;
    if (budgets.rules.some(r=>r.until&&r.until!==end)||budgets.grants.some(g=>g.until>end||g.until>now+3600000))
      throw Error('Invalid time boundary');
  } else if (configuring) {
    if (Object.keys(request).length!==1 || ids.check(request.intrusion).revision!==priorIds.revision)
      throw Error('Refresh intrusion settings');
    intrusion=ids.check({revision:priorIds.revision+1,mode:request.intrusion.mode});
    if (intrusion.mode!=='prevent') containment=[];
    else if (install===apply) {
      // Refuse to enable prevention if the running kernel lacks timed matches.
      const probe=ids.lines([{mac:'02:00:00:00:00:01',port:22,until:now+600000}]);
      execFileSync('/usr/sbin/iptables-restore',['--wait','5','--noflush','--test'],
        {input:combined([],[],{},probe).input,timeout:10000});
    }
  } else if (containing) {
    if (Object.keys(request).length!==2 || request.revision!==intrusion.revision || intrusion.mode!=='prevent')
      throw Error('Prevention disabled or changed');
    containment=ids.add(containment,request.contain,now);
  } else if (protecting) {
    if (Object.keys(request).length!==1) throw Error('Invalid Active Protect request');
    protect=intel.change(protect,request.protect);
  } else if (metering) {
    if (Object.keys(request).length!==2 || request.groupRevision!==groups.revision) throw Error('Refresh quota groups');
    quotas=quotaCore.change(priorQuotas,request.quotas,groups);
  } else if (shaping) {
    if (Object.keys(request).length!==1) throw Error('Invalid queue request');
    qos=qosCore.change(oldQos,request.qos,groups);
  } else if (editing) {
    if (Object.keys(request).length!==1) throw Error('Invalid rule request');
    custom=customCore.change(custom,request.rule,groups,null,validMac,nets);
  } else if (grouping) {
    if (Object.keys(request).length!==1) throw Error('Invalid group request');
    if (request.group.value===null && fs.existsSync(config+'service-radius.json')) {
      const radius=read(config+'service-radius.json');
      if (radius.enabled&&radius.group===request.group.uid) throw Error('Disable RADIUS or change its assigned group first');
    }
    groups=groupsCore.change(priorGroups,request.group,null,now);
    timeCore.check(budgets,groups);
    if (request.group.value===null && require('./policy-routing').referenced('tag:'+request.group.uid,config))
      throw Error('Remove the WAN preference before deleting this group');
    if (request.group.value===null && require('./vpn-routing').referenced('tag:'+request.group.uid,config))
      throw Error('Remove the VPN preference before deleting this group');
  } else if (action==='device') {
    if (!request || (!scheduling && !changingIsolation && typeof request.blocked !== 'boolean') || !validMac(request.mac) ||
        Object.keys(request).length !== 2) throw Error('Invalid device request');
    const mac = request.mac.toUpperCase();
    if (scheduling) {
      if (request.schedule===null) delete schedules[mac];
      else schedules[mac]=request.schedule;
    } else if (changingIsolation) {
      quarantined = priorIsolation.filter(m => m !== mac);
      if (request.quarantined) quarantined.push(mac);
      quarantine.validate(quarantined);
    } else {
      blocked = saved.filter(m => m !== mac);
      if (request.blocked) blocked.push(mac);
    }
  }
  const {scheduled,reasons}=changingIsolation?
    {scheduled:current.scheduled||{},reasons:current.groupReasons||{}}:groupsCore.evaluate(groups,schedules,now,validMac);
  if (!changingIsolation) quotaCore.enforce(quotas,groups,now,scheduled,reasons);
  const ruleContext=changingIsolation?current.ruleContext:customCore.context(custom,nets,now);
  if (!changingIsolation&&budgets.rules.length) ruleContext.timeRules=timeCore.compile(budgets,groups,now);
  const activeRules=customCore.effective(custom,ruleContext);
  const query=action==='tick'||action==='reload'||editing||timing?lookup:null;
  const rows=action==='tick' && activeRules.items.some(r=>!r.disabled && customCore.apps.managed(r))?
    customCore.apps.observations(now):[];
  // Warm scheduled names before their window opens, but retire expired names.
  const warm={...custom,networks:nets,items:custom.items.concat(ruleContext?.timeRules||[]).filter(r=>!r.expiresAt||r.expiresAt>now)};
  const addresses=customCore.refresh(warm,cache,query,now,groups,rows);
  if (action==='init') for (const entry of Object.values(addresses)) entry.stale=entry.stale6=true;
  const threatMaps=intel.resolve(protect,previousMaps,protecting?lookup:query,now);
  if (action==='init') for (const record of Object.values(threatMaps)) record.stale=true;
  const ipsum=changingIsolation?current.ipsum:intel.feed(config,now);
  const lines=ids.lines(containment).concat(intel.lines(intel.effective(protect,ipsum),threatMaps),customCore.expand(activeRules,groups,addresses,validMac,true));
  const collecting=install===apply && (custom.items.length || disk.custom.items.length);
  function sample(state) {
    try { stats.collect(state); }
    catch { console.error('Rule statistics unavailable. Keeping the last saved totals.'); }
  }
  const geoContext=changingIsolation?current.geoContext:incoming.context(activeRules,groups,config,validMac);
  // A-only snapshots and DNS timestamps must not hide AAAA-only changes.
  const dns6=records=>JSON.stringify(Object.entries(records).map(([name,r])=>[name,r.ips6,r.stale6,r.seen]));
  const same=action==='tick' && JSON.stringify(ruleContext)===JSON.stringify(current.ruleContext) &&
    dns6(cache)===dns6(addresses) && JSON.stringify(current.geoContext||null)===JSON.stringify(geoContext) && current.geoData?.digest6===customCore.geo.info().digest6 && current.geoVersion===customCore.geo.info().digest && current.statVersion===2 && JSON.stringify(current.scheduled||{})===JSON.stringify(scheduled) &&
    JSON.stringify(oldLines)===JSON.stringify(lines);
  if (same && JSON.stringify(current.ipsum)===JSON.stringify(ipsum) && JSON.stringify(previousMaps)===JSON.stringify(threatMaps) && JSON.stringify(current.groupReasons||{})===JSON.stringify(reasons) &&
      JSON.stringify(cache)===JSON.stringify(addresses)) {
    if (collecting) sample(custom);
    return current;
  }
  const plan=combined(base,blocked,scheduled,lines);
  const rebuild=shaping || action==='init' || action==='reload' || (grouping && qos.enabled &&
    JSON.stringify(qosCore.classes(qos,groups))!==JSON.stringify(qosCore.classes(oldQos,priorGroups)));
  const geoData=changingIsolation?current.geoData:customCore.geo.info();
  if (!changingIsolation) {
    plan.ingress=previous.priorIngress=incoming.render(activeRules,groups,geoContext,config,validMac,geoData.digest);
    previous.ingress=plan.priorIngress=incoming.render(priorRules,priorGroups,applied?.geoContext,config,validMac,previousGeo);
  }
  const geoIncoming=changingIsolation?current.geoIncoming:!!plan.ingress.length;
  const next = {budgets,ruleContext,geoContext,geoIncoming,geoData,geoVersion:geoData?.digest,statVersion:changingIsolation?current.statVersion:2,intrusion,containment,protect,ipsum,threatMaps,quotas,qos,qosActive:!!current?.qosActive,count:plan.count,rules:plan.rules,custom,addresses,blocked,quarantined,auto,schedules,scheduled,groups,groupReasons:reasons,digest,appliedAt:Date.now()};
  const changed = action === 'device' && !containing;
  const content=timing?budgets:configuring?intrusion:protecting?{protect,threatMaps}:metering?quotas:shaping?qos:editing?{custom,addresses}:grouping?groups:scheduling?schedules:changingIsolation?quarantined:blocked;
  if (changed) fs.writeFileSync(file+'.new',JSON.stringify(content),{mode:0o600});
  // Restore quarantine before replacing FireRouter's initial forwarding guard.
  if ((!changed && !containing && action!=='tick') || changingIsolation) isolate(quarantined,action,auto);
  const replaceFirewall=!changingIsolation && !same;
  const wanted=customCore.geo.required(activeRules,groups,geoData?.digest,geoData?.digest6);
  const priorSets=customCore.geo.required(priorRules,priorGroups,previousGeo,applied?.geoData?.digest6);
  if (replaceFirewall) {
    try {
      geography.prepare(wanted);
      if (collecting && action!=='init') sample(disk.custom);
      const dual=install===apply && fs.existsSync(runtime+'ipv6.json');
      if (dual) require('./ipv6').sync(undefined,plan.input,next);
      try { install(plan); }
      catch(err) { if (dual) require('./ipv6').sync(); throw err; }
    } catch (err) {
      geography.prune(priorSets);
      throw err;
    }
  }
  const refreshVpn=(grouping||action==='reload') && fs.existsSync(config+'vpn-routes.json');
  try {
    if (refreshVpn) require('./vpn-routing').sync(groups);
    if (rebuild) {
      try {
        shape(qos,groups,action);
        next.qosActive=qos.enabled;
      } catch (err) {
        if (changed) throw err;
        // An optional queue must never prevent protected routing from starting.
        console.error('Smart Queue inactive:',err.message);
        next.qosActive=false;
      }
    }
    fs.writeFileSync(status+'.new',JSON.stringify(next),{mode:0o644});
    if (changed) fs.renameSync(file + '.new', file);
    fs.renameSync(status + '.new', status);
  } catch (err) {
    if ((action==='tick' && !same) || containing) install(previous);
    if (changed) {
      if (refreshVpn) {
        try {require('./vpn-routing').sync(priorGroups);}
        catch {console.error('VPN group rollback failed');}
      }
      if (rebuild) {
        try { shape(oldQos,priorGroups,action); }
        catch (rollback) {
          console.error('Smart Queue rollback failed:',rollback.message);
          fs.writeFileSync(status+'.new',JSON.stringify({...current,qosActive:false}),{mode:0o644});
          fs.renameSync(status+'.new',status);
        }
      }
      if (changingIsolation) isolate(priorIsolation,action,auto);
      if (!changingIsolation) install(previous);
      fs.writeFileSync(file + '.new', JSON.stringify(prior), {mode:0o600});
      fs.renameSync(file + '.new', file);
    }
    if (install===apply && fs.existsSync(runtime+'ipv6.json')) require('./ipv6').sync();
    geography.prune(priorSets);
    throw err;
  }
  if (replaceFirewall) geography.prune(wanted);
  if (collecting && (replaceFirewall||action==='tick')) sample(custom);
  return next;
}

function sendDevice(message, path = '/run/firewalla-device.sock') {
  return new Promise((resolve,reject) => {
    const socket = require('node:net').createConnection(path);
    let response = '';
    socket.setTimeout(30000, () => socket.destroy(Error('Policy timeout')));
    socket.on('error', reject);
    socket.on('connect', () => socket.end(JSON.stringify(message)));
    socket.on('data', chunk => { response += chunk; });
    socket.on('end', () => {
      try { resolve(JSON.parse(response)); } catch (err) { reject(err); }
    });
  });
}

function setWanWeb(enable, marker='/etc/firewalla/wan-web.enabled', run=execFileSync) {
  const unit = 'firewalla-wan-web.service';
  if (!enable) {
    fs.rmSync(marker,{force:true});
    run('/usr/bin/systemctl',['stop',unit]);
    return;
  }
  if (fs.existsSync('/etc/systemd/system/firewalla-lan-web.service.d/management.conf'))
    throw Error('WAN HTTP disabled in HTTPS mode');
  const existing = fs.existsSync(marker);
  if (!existing) fs.writeFileSync(marker,'enabled\n',{flag:'wx',mode:0o600,flush:true});
  try {
    run('/usr/bin/systemctl',['start',unit]);
    run('/usr/bin/systemctl',['is-active','--quiet',unit]);
  } catch (error) {
    if (!existing) {
      fs.rmSync(marker,{force:true});
      run('/usr/bin/systemctl',['stop',unit]);
    }
    throw error;
  }
}

// Called under the policy lock. Only the root helper can replace the systemd
// credential. Verify the current secret again against the live file.
function replaceOwner({current,next},file='/etc/firewalla/admin.sha256') {
  const {scryptSync,timingSafeEqual,randomBytes,createHash}=require('node:crypto');
  if (typeof current!=='string' || !current || current.length>512 ||
      typeof next!=='string' || !/^scrypt-v1:[a-f0-9]{32}:[a-f0-9]{64}$/.test(next))
    throw Error('Invalid owner request');
  const stat=fs.lstatSync(file);
  if (!stat.isFile() || stat.uid!==process.getuid() || (stat.mode&0o777)!==0o600)
    throw Error('Unsafe owner credential');
  const saved=fs.readFileSync(file,'utf8').trim();
  if (!/^(?:scrypt-v1:[a-f0-9]{32}:)?[a-f0-9]{64}$/.test(saved)) throw Error('Invalid owner credential');
  const [,salt,hash]=saved.split(':');
  const proof=salt?scryptSync(current,Buffer.from(salt,'hex'),32,{N:131072,r:8,p:1,maxmem:192*1024*1024}):
    createHash('sha256').update(current).digest();
  if (!timingSafeEqual(proof,Buffer.from(hash||saved,'hex'))) throw Error('Owner verification failed');
  const tmp=file+'.'+randomBytes(16).toString('hex');
  try {
    fs.writeFileSync(tmp,next+'\n',{flag:'wx',mode:0o600,flush:true});
    fs.renameSync(tmp,file);
  } finally { fs.rmSync(tmp,{force:true}); }
  return {changed:true};
}

function main(action, arg) {
  if (action === 'probe') {
    const current = JSON.parse(fs.readFileSync('/run/firewalla-network/policies.json','utf8'));
    return sendDevice('status').then(reply => {
      if (reply.appliedAt !== current.appliedAt) throw Error('Device service status mismatch');
    });
  }
  if (action === 'preview') return process.stdout.write(compile(JSON.parse(fs.readFileSync(arg,'utf8'))).input);
  if (action === 'selftest') {
    if (fs.readlinkSync('/proc/self/ns/net') === fs.readlinkSync('/proc/1/ns/net'))
      throw Error('Isolated network namespace required');
    quarantine.selftest();
    incoming.selftest(apply,validMac);
    const example={uid:'1',type:'ip',target:'192.0.2.0/24',port:'8000-8100',protocol:'any',
      scope:'tag:1',action:'block',disabled:false};
    const timed={items:[{...example,uid:'9',scope:'intf:0',type:'port',target:'',protocol:'tcp',
      schedule:{zone:'UTC',windows:[{mode:'access',days:[1],start:'22:00',end:'06:00'}]}}]};
    const at=Date.UTC(2026,0,6,1),nets={'intf:0':{lan:'testlan'}};
    const active=customCore.effective(timed,customCore.context(timed,nets,at));
    if (active.items.length!==1||customCore.effective(timed,customCore.context(timed,nets,at+6*3600000)).items.length)
      throw Error('Rule schedule self-test failed');
    const trial=customCore.expand(active,{items:[]},{},validMac);
    apply(combined([],[],{},trial));
    execFileSync('/usr/sbin/iptables',['-C',...trial[0].slice(3).split(' ')]);
    const lines=customCore.expand({items:[example]},
      {items:[{uid:'1',members:['02:00:00:00:00:02']}]},{},validMac,true);
    // Verify the actual IPv6 compiler, group expansion and /128 host matches
    // inside the installer's isolated network namespace.
    const test6={items:[{...example,target:'2001:db8::/64'},
      {...example,uid:'2',type:'domain',target:'host.example',protocol:'tcp',port:'443'}]};
    const rules6=customCore.expand(test6,{items:[{uid:'1',members:['02:00:00:00:00:02']}]},
      {'host.example':{ips6:['2001:db8:1::1']}},validMac,true,undefined,true);
    rules6.push(...customCore.expand(active,{items:[]},{},validMac,true,undefined,true));
    if (rules6.length!==4) throw Error('IPv6 rule expansion failed');
    require('./ipv6').restore('*filter\n-N FW6_POLICY\n'+rules6.join('\n')+'\nCOMMIT\n');
    for (const line of rules6) execFileSync('/usr/sbin/ip6tables',['-C',...line.slice(3).split(' ')]);
    apply(combined([],[],{},lines));
    if (stats.counters(execFileSync('/usr/sbin/iptables',['-nvxL','FIREWALLA_POLICY'],{encoding:'utf8'})).size!==1)
      throw Error('Rule counter self-test failed');
    return apply(combined([],['02:00:00:00:00:01'],{},lines.map(l=>l.replace(/ -m comment --comment ow_[a-f0-9]{16}/,''))));
  }
  if (!['init','reload','device','cleanup','tick'].includes(action) || process.platform !== 'linux' || process.getuid() !== 0)
    throw Error('Ubuntu policy helper only');
  if (arg !== 'locked') {
    execFileSync('/usr/bin/flock',['-w','5','/run/firewalla-policy.lock',process.execPath,
      '--no-addons',__filename,action,'locked'],{stdio:'inherit'});
    return;
  }
  // Also protect older FireRouter units upgraded via the device controls
  // installer. Never swallow a missing strict guard as an optional VPN error.
  if (action==='init') require('./vpn-routing').prepare();
  if (action==='cleanup' || action==='init') {
    if (action==='init' && fs.existsSync('/run/firewalla-network/ipv6-boot.json')) {
      try { execFileSync('/usr/bin/systemctl',['--no-block','start','firewalla-ipv6.service']); }
      catch (err) { console.error('IPv6 startup:',err.message); }
    }
    if (action==='init' && fs.existsSync('/etc/firewalla/standby.json')) {
      try { execFileSync('/usr/bin/systemctl',['--no-block','start','firewalla-standby.service']); }
      catch (err) { console.error('Standby startup:',err.message); }
    }
    if (action==='init') {
      if (fs.existsSync('/etc/firewalla/confirmed')) {
        try {
          require('./vpn-routing').sync();
          require('./wireguard').lifecycle(true);
          require('./openvpn').boot();
        } catch(err) {console.error('VPN startup skipped:',err.message);}
      }
      try { require('./nat').lifecycle(true); }
      catch (err) { console.error('NAT startup:',err.message); }
      try { require('./addressing').lifecycle(true); }
      catch (err) { console.error('Static route startup:',err.message); }
    }
    // A missing VLAN or controller must never prevent primary LAN recovery.
    try { require('./vlans').lifecycle(action); }
    catch (err) { console.error('VLAN '+action+':',err.message); }
  }
  if (action === 'cleanup') {
    customCore.geo.manager().prune(new Set());
    try { qosCore.manager().remove(); }
    finally { quarantine.enforce([],action); }
    return;
  }
  if (action==='tick') execFileSync('/usr/bin/systemctl',['is-active','--quiet','firewalla-network.service']);
  if (action !== 'device') return update(action);
  // One bounded message per systemd socket instance. No paths or rule text.
  const buffer = Buffer.alloc(12289);
  let size = 0;
  while (size < buffer.length) {
    const n = fs.readSync(0,buffer,size,buffer.length-size,null);
    if (!n) break;
    size += n;
  }
  if (size > 12288) throw Error('Oversized device request');
  execFileSync('/usr/bin/systemctl',['is-active','--quiet','firewalla-network.service']);
  const message = JSON.parse(buffer.toString('utf8',0,size));
  if (message?.resetRuleStats) {
    const {uid,revision}=message.resetRuleStats;
    const {custom}=JSON.parse(fs.readFileSync('/run/firewalla-network/policies.json','utf8'));
    if (!custom || custom.revision!==revision || typeof uid!=='string') throw Error('Refresh rules');
    stats.collect(custom,uid);
    return fs.writeSync(1,'{"reset":true}');
  }
  if (message?.ownerPassword)
    return fs.writeSync(1,JSON.stringify(replaceOwner(message.ownerPassword)));
  if (['update-check','update-enable','update-disable','update-apply','update-rollback'].includes(message)) {
    if (!fs.existsSync('/etc/firewalla/confirmed')||fs.existsSync('/etc/firewalla/safeguard-checkpoint'))
      throw Error('Finish router setup before managing updates');
    const action=message.slice(7);
    execFileSync('/usr/bin/systemctl',['--no-block','start','firewalla-update@'+action+'.service'],{timeout:8000,stdio:'ignore'});
    return fs.writeSync(1,JSON.stringify({requested:true}));
  }
  if (message === 'system-reboot') {
    if (!fs.existsSync('/etc/firewalla/confirmed')||fs.existsSync('/etc/firewalla/safeguard-checkpoint'))
      throw Error('Finish router setup before rebooting');
    execFileSync('/usr/bin/systemctl',['--no-block','reboot'],{timeout:8000,stdio:'ignore'});
    return fs.writeSync(1,JSON.stringify({rebooting:true}));
  }
  if (message === 'wan-web-on' || message === 'wan-web-off') {
    // Fixed unit and verbs only. A WAN client may be closing its own connection.
    const enable = message === 'wan-web-on';
    setWanWeb(enable);
    return fs.writeSync(1,JSON.stringify({enabled:enable}));
  }
  if (message?.wake && Object.keys(message).length===1)
    return require('./discovery').wake(message.wake).then(result=>fs.writeSync(1,JSON.stringify(result)));
  if (message?.radiusStation && Object.keys(message).length===1) {
    const {revision,mac}=message.radiusStation;
    const radius=JSON.parse(fs.readFileSync('/etc/firewalla/service-radius.json'));
    if (radius.revision!==revision) throw Error('RADIUS settings changed');
    const groups=JSON.parse(fs.readFileSync('/etc/firewalla/device-groups.json'));
    const result=require('./radius-local').enroll(radius,mac,groups,request=>update(action,request));
    return fs.writeSync(1,JSON.stringify(result));
  }
  const state = Object.hasOwn(message||{},'lanServices') && Object.keys(message).length===1 ?
    require('./services').handle(message.lanServices) :
    Object.hasOwn(message||{},'vpnRoutes') && Object.keys(message).length===1 ?
    require('./vpn-routing').handle(message.vpnRoutes) :
    Object.hasOwn(message||{},'openvpn') && Object.keys(message).length===1 ?
    require('./openvpn').handle(message.openvpn) :
    Object.hasOwn(message||{},'wgSite') && Object.keys(message).length===1 ?
    require('./wireguard').handle(require('./wireguard').site,message.wgSite) :
    Object.hasOwn(message||{},'wgClient') && Object.keys(message).length===1 ?
    require('./wireguard').handle(require('./wireguard').client,message.wgClient) :
    Object.hasOwn(message||{},'wgServer') && Object.keys(message).length===1 ?
    require('./wireguard').handle(require('./wireguard').server,message.wgServer) :
    Object.hasOwn(message||{},'localDns') && Object.keys(message).length===1 ?
    require('./local-dns').handle(message.localDns) :
    Object.hasOwn(message||{},'ipv6') && Object.keys(message).length===1 ?
    require('./ipv6').handle(message.ipv6) :
    Object.hasOwn(message||{},'nat') && Object.keys(message).length===1 ?
    require('./nat').handle(message.nat) :
    Object.hasOwn(message||{},'addressing') && Object.keys(message).length===1 ?
    require('./addressing').handle(message.addressing) :
    Object.hasOwn(message||{},'wanPolicies') && Object.keys(message).length===1 ?
    require('./policy-routing').handle(message.wanPolicies) :
    Object.hasOwn(message||{},'standby') && Object.keys(message).length===1 ?
    require('./standby').handle(message.standby) :
    Object.hasOwn(message||{},'vlan') && Object.keys(message).length===1 ?
    require('./vlans').handle(message.vlan) :
    Object.hasOwn(message||{},'diagnose') ? require('./diagnostics').read(message.diagnose) :
    message === 'status' ? JSON.parse(fs.readFileSync('/run/firewalla-network/policies.json','utf8')) :
    message === 'sync' || message?.enabled !== undefined || message?.approve !== undefined || message?.revoke !== undefined ?
      automatic(message) : update(action,message);
  // The socket already holds the policy lock. Reconcile newly assigned
  // addresses or a changed WAN before the next periodic policy refresh.
  if (!state?.error && typeof message?.vlan==='object') update('tick');
  if (!state?.error && (message?.addressing?.kind==='reservations'||typeof message?.standby==='object') &&
      JSON.parse(fs.readFileSync('/run/firewalla-network/policies.json')).geoContext) update('tick');
  const response = Buffer.from(JSON.stringify(state));
  let offset = 0;
  while (offset < response.length) offset += fs.writeSync(1,response,offset,response.length-offset);
}

module.exports = {replaceOwner,setWanWeb, orderedManual, compile, apply, combined, update, validMac, sendDevice, automatic};
if (require.main === module) main(process.argv[2], process.argv[3]);
