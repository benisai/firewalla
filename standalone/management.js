'use strict';
const fs=require('node:fs');
const {execFileSync:run}=require('node:child_process');
const {X509Certificate}=require('node:crypto');
const web=require('./lan-web');
const lan='firewalla-lan-web.service',wan='firewalla-wan-web.service';

function issue(dir,ip) {
  const tmp=fs.mkdtempSync(dir+'/issue-');
  try {
    run('openssl',['req','-x509','-newkey','rsa:3072','-nodes','-sha256','-days','365',
      '-subj','/CN='+ip,'-addext','subjectAltName=IP:'+ip,'-addext','extendedKeyUsage=serverAuth',
      '-addext','basicConstraints=critical,CA:FALSE','-keyout',tmp+'/key','-out',tmp+'/crt'],{stdio:'pipe'});
    const key=fs.readFileSync(tmp+'/key'),cert=fs.readFileSync(tmp+'/crt');
    require('node:tls').createSecureContext({key,cert});
    return {key,cert};
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
}

function put(file,data) {
  if(data==null) return fs.rmSync(file,{force:true});
  const temp=file+'.'+process.pid;
  fs.writeFileSync(temp,data,{mode:0o600,flag:'wx',flush:true});
  fs.renameSync(temp,file);
}

function transition(root,p,source,ctl,check) {
  if(source!==null) web.restricted(p,source);
  const dir=root+'/etc/firewalla/management',marker=root+'/etc/firewalla/wan-web.enabled';
  const units=root+'/etc/systemd/system/'+lan+'.d',conf=units+'/management.conf';
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  fs.mkdirSync(units,{recursive:true});
  const files=[dir+'/dashboard.key',dir+'/dashboard.crt',conf,marker];
  const previous=files.map(f=>fs.existsSync(f)?fs.readFileSync(f):null);
  const tls=source && issue(dir,p.gateway);
  const next=tls?[tls.key,tls.cert,[
    '[Service]','Environment=OPENWALLA_SOURCE='+source,
    ...['dashboard.key','dashboard.crt'].map(n=>'LoadCredential='+n+':'+dir+'/'+n),''
  ].join('\n'),null]:[null,null,null,null];
  const apply=values=>{
    ctl('stop',wan,lan);
    files.forEach((file,i)=>put(file,values[i]));
    ctl('daemon-reload');
    ctl('restart','firewalla@api.service');
    ctl('start',lan);
    if(values[3]) ctl('start',wan);
  };
  try {
    apply(next);
    check(p.gateway,tls?443:80);
  } catch(err) {
    try { apply(previous); }
    catch { throw Error('Dashboard rollback failed. Use --management-recover from the console.'); }
    throw err;
  }
  return tls?new X509Certificate(tls.cert).fingerprint256:null;
}

function ready(ip,port) {
  for(let i=0;i<30;i++){
    const pid=run('systemctl',['show','-p','MainPID','--value',lan],{encoding:'utf8'}).trim();
    if(+pid>0 && run('ss',['-Hlnpt'],{encoding:'utf8'}).split('\n').some(line=>
      line.trim().split(/\s+/)[3]===ip+':'+port && line.includes('pid='+pid+','))) return;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,200);
  }
  throw Error('Dashboard listener unavailable');
}

module.exports={transition,issue};
if(require.main===module) {
  const [action,cidr]=process.argv.slice(2);
  if(!['--management-https','--management-recover'].includes(action)) throw Error('Unknown mode');
  const p=web.profile();
  const fingerprint=transition('',p,action==='--management-recover'?null:cidr,
    (...args)=>run('systemctl',args,{stdio:'inherit'}),ready);
  console.log('WAN HTTP disabled. Sign in again at '+(fingerprint?'https':'http')+'://'+p.gateway+'/dashboard/');
  if(fingerprint) console.log('Verify certificate SHA-256 before signing in:',fingerprint);
}
