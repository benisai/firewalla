'use strict';

// Adapt scripts/sanity_check.sh service checks to the standalone systemd units.
// Only fixed, non-routing workers can be restarted. Never act on a saved unit name.
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {config} = require('./runtime');
const {health} = require('./zeek/capture');
const workers = ['router','main','api','monitor','speed'].map(n=>'firewalla@'+n+'.service');
const zeek = 'firewalla-zeek.service';
const allowed = [...workers,zeek];
const critical = ['firewalla-hardening','firewalla-network','firewalla-dns-policy',
  'firewalla-dns-native','firewalla-dns-plain','firewalla-lan-web','redis-server'].map(n=>n+'.service');
const file = '/run/firewalla-watchdog/status.json';
const run = (cmd,...args)=>execFileSync(cmd,args,{encoding:'utf8',timeout:4000,stdio:['ignore','pipe','pipe']}).trim();
const attempt = fn=>{ try { return fn(); } catch { return null; } };

function sample(exec=run,capture=health) {
  const states = {};
  for (const unit of [...critical,...allowed]) {
    const text = exec('systemctl','show','-p','ActiveState','-p','UnitFileState','-p','ExecMainStatus','-p','InvocationID',unit);
    const props = Object.fromEntries(text.split('\n').map(line=>line.split('=')));
    states[unit]={active:props.ActiveState,enabled:props.UnitFileState==='enabled',
      configError:props.ExecMainStatus==='78',id:props.InvocationID};
  }
  const http=(port,path)=>attempt(()=>exec('curl','-q','--noproxy','*','--max-time','3',
    '-s','-o','/dev/null','-w','%{http_code}','http://'+config.host+':'+port+path));
  const redis=(...args)=>attempt(()=>exec('redis-cli','-h',config.host,'-p',String(config.redisPort),'--raw',...args));
  const router=http(config.routerPort,'/v1/config/interfaces')==='200';
  const api=http(config.apiPort,'/v1/system/status');
  const db=redis('ping')==='PONG';
  const info=capture();
  states[workers[0]].bad=!router;
  states[workers[1]].bad=!(Number(redis('ttl',config.snapshot))>0);
  states[workers[2]].bad=api!=='401';
  states[zeek].bad=!info || !['running','waiting'].includes(info.state);
  const warnings=critical.filter(name=>states[name].active!=='active');
  if (!db) warnings.push('Redis unavailable');
  if (api==='200') warnings.push('Unexpected unauthenticated API response');
  return {states,warnings,ready:db && !warnings.some(name=>critical.includes(name)),
    router:router && states[workers[0]].active==='active'};
}

function evaluate(snapshot,previous,now) {
  const {states,ready,router,warnings}=snapshot;
  const report={at:now,warnings:[...warnings],workers:{},actions:[]};
  for (const name of allowed) {
    const current=states[name];
    const old=previous?.workers?.[name];
    const history=(old?.history||[]).filter(t=>t>now-3600);
    const state=report.workers[name]={history,misses:0,id:current.id,status:current.active};
    if (!current.enabled || current.configError || !['active','failed'].includes(current.active)) {
      report.warnings.push(name+' disabled, transitioning, stopped or misconfigured');
      continue;
    }
    if (current.active==='active' && !current.bad) continue;
    if (!ready || (name===workers[1] && !router)) { state.status='dependency unavailable'; continue; }
    state.misses=old?.id===current.id && now>=previous.at && now-previous.at<150 ? old.misses+1 : 1;
    state.status='unhealthy';
    if (state.misses<3) continue;
    if (history.length>=3 || (history.length && now-history.at(-1)<300)) { state.status='rate limited'; continue; }
    history.push(now);
    state.misses=0;
    state.status='recovery requested';
    report.actions.push({name,action:current.active==='failed'?'start':'try-restart'});
  }
  return report;
}

function tick({exec=run,capture=health,load,save,now,log=console.log}) {
  const report=evaluate(sample(exec,capture),load(),now);
  if (require.main===module)
    report.warnings.push(...(attempt(()=>require('./service-health').warnings())||['Optional service status unavailable']));
  // Persist the budget before issuing even a failed systemd request.
  save(report);
  for (const msg of report.warnings) log(msg);
  for (const [name,state] of Object.entries(report.workers))
    if (state.status!=='active') log(name+' '+state.status+' misses='+state.misses);
  for (const {name,action} of report.actions) {
    const state=report.workers[name];
    const current=attempt(()=>exec('systemctl','show','-p','ActiveState','--value',name));
    if (current!==(action==='start'?'failed':'active') ||
        attempt(()=>exec('systemctl','is-enabled',name))!=='enabled') { state.status='skipped after state change'; continue; }
    try { exec('systemctl','--no-block',action,name); }
    catch { state.status='request failed'; log(name+' recovery request failed'); }
  }
  save(report);
  return report;
}
module.exports={sample,evaluate,tick,allowed,critical};
if (require.main===module) {
  tick({now:Math.floor(require('node:os').uptime()),
    load:()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null,
    save:report=>{
      fs.writeFileSync(file+'.new',JSON.stringify({...report,checkedAt:Date.now()})+'\n',{mode:0o600});
      fs.renameSync(file+'.new',file);
    }});
}
