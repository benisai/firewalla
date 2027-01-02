'use strict';
// Local counterpart of FreeRadiusSensor's post-auth device tagging.
// FreeRADIUS owns packet verification and PAP. Never grant its user the policy socket.
const fs=require('node:fs'),net=require('node:net');
const binary='/usr/sbin/freeradius',dir='/run/firewalla-extra-radius/';
const credentials='/etc/firewalla/radius-secrets.json';
const form=ctx=>({title:'Local RADIUS',note:'Trusted LAN only · PAP with Message-Authenticator and Calling-Station-Id. Configure the AP or switch for UDP 1812. Read its secret and the login password with sudo cat '+credentials+'. Successful logins add devices to the group until removed manually.',
  fields:[['lan','Network','lan'],['nas','AP or switch IPv4','text'],['user','Login','text','openwalla'],
    ['stations','Allowed MACs (comma separated, up to 16)','text'],['group','Assign group',ctx.groups.map(g=>[g.uid,g.name])]]});
function validate({lan,nas,user,stations,group},ctx) {
  const l=require('./services').link(ctx,lan);
  if (!require('./addressing').usable(l,nas)) throw Error('Select an AP or switch on this network');
  if (typeof user!=='string'||!/^[a-zA-Z0-9_.-]{1,48}$/.test(user)) throw Error('Invalid RADIUS login');
  if (!ctx.groups.some(g=>g.uid===group)||!/^\d+$/.test(group)) throw Error('Choose an existing device group');
  const list=stations.split(',').map(m=>m.trim().toUpperCase());
  try {require('./quarantine').validate(list,16);} catch {throw Error('Enter up to 16 distinct station MACs in AA:BB:CC:DD:EE:FF format');}
  return {lan,nas,user,stations:list.join(','),group};
}
function render(s,ctx,{secret,password}) {
  const {lan,nas,user,stations,group}=validate(s,ctx);
  if (![secret,password].every(v=>typeof v==='string'&&/^[a-f0-9]{48}$/.test(v))) throw Error('Invalid RADIUS credentials');
  const gateway=require('./services').link(ctx,lan).gateway;
  const matches=stations.split(',').map(mac=>'    if (&Calling-Station-Id =~ /^'+mac.replaceAll(':','[:-]?')+'$/i) {\n      update control {\n        Tmp-String-0 := "'+mac+'"\n      }\n    }').join('\n');
  return `prefix = /usr
libdir = /usr/lib/freeradius
raddbdir = ${dir}
run_dir = ${dir}
max_request_time = 20
log {
  destination = stdout
  auth = no
  auth_badpass = no
  auth_goodpass = no
}
client openwalla {
  ipaddr = ${nas}
  secret = ${secret}
  require_message_authenticator = yes
}
modules {
  always reject {
    rcode = reject
  }
  pap {
  }
  exec enroll {
    wait = yes
    timeout = 8
    program = "/opt/firewalla/bin/node --no-addons /opt/firewalla/standalone/radius-local.js %{control:Tmp-String-0}"
  }
}
server openwalla {
  listen {
    type = auth
    ipaddr = ${gateway}
    port = 1812
  }
  authorize {
    if (!&User-Name || &User-Name != "${user}" || !&User-Password || !&Calling-Station-Id) {
      reject
    }
${matches}
    if (!&control:Tmp-String-0) {
      reject
    }
    update control {
      Cleartext-Password := "${password}"
    }
    pap
  }
  authenticate {
    Auth-Type PAP {
      pap
    }
  }
  post-auth {
    enroll
    if (!ok && !updated) {
      reject
    }
    update reply {
      Filter-Id := "group-${group}"
    }
  }
}
`;
}
function enroll(s,mac,groups,apply) {
  if (!s.enabled||!s.stations.split(',').includes(mac)) throw Error('Unknown station');
  const g=groups.items.find(g=>g.uid===s.group);
  if (!g) throw Error('Missing group');
  if (!g.members.includes(mac)) {
    const {name,blocked,schedule}=g;
    const result=apply({group:{revision:groups.revision,uid:g.uid,value:{name,blocked,schedule,members:[...g.members,mac]}}});
    if (!result?.groups?.items.some(item=>item.uid===g.uid&&item.members.includes(mac))) throw Error('Assignment failed');
  }
  return {assigned:true};
}
function launch(s,ctx,root,spawn) {
  const id=flag=>Number(require('node:child_process').execFileSync('/usr/bin/id',[flag,'freerad'],{encoding:'utf8'}));
  const uid=id('-u'),gid=id('-g');
  if (!(uid>0&&gid>0)) throw Error('Missing FreeRADIUS service user');
  const conf=root+'radiusd.conf',path=root+'enroll.sock';
  if (!fs.existsSync(credentials)) {
    const generate=()=>require('node:crypto').randomBytes(24).toString('hex');
    fs.writeFileSync(credentials,JSON.stringify({secret:generate(),password:generate()})+'\n',{flag:'wx',mode:0o600,flush:true});
  }
  fs.writeFileSync(conf,render(s,ctx,JSON.parse(fs.readFileSync(credentials))),{mode:0o640});
  fs.chownSync(conf,0,gid);
  fs.writeFileSync(root+'dictionary','# Use system dictionaries\n');
  const args=['-d',root,'-f','-l','stdout'];
  require('node:child_process').execFileSync(binary,['-C',...args],{uid,gid,stdio:'ignore',timeout:4000});
  fs.rmSync(path,{force:true});
  const server=net.createServer({allowHalfOpen:true},socket=>{
    let mac='';
    socket.setTimeout(7500,()=>socket.destroy());
    socket.on('error',()=>socket.destroy());
    socket.on('data',chunk=>{mac+=chunk;if(mac.length>17) socket.destroy();});
    socket.on('end',async()=>{
      try {
        if (s.stations.split(',').includes(mac)) {
          const result=await require('./policies').sendDevice({radiusStation:{revision:s.revision,mac}});
          if (result.assigned===true) return socket.end('ok');
        }
      } catch { /* Never authorize if the policy service is down. */ }
      socket.end('deny');
    });
  });
  server.maxConnections=8;
  server.listen(path,()=>{fs.chownSync(path,0,gid);fs.chmodSync(path,0o660);});
  return spawn(binary,args,{uid,gid,stdio:'inherit'});
}
function rules(s,ctx) {
  const l=require('./services').link(ctx,s.lan);
  return [['filter','FIREWALLA_IN','-i',s.lan,'-s',s.nas,'-d',l.gateway,'-p','udp','--dport','1812','-j','RETURN']];
}
if (require.main===module) {
  process.exitCode=1;
  const socket=net.createConnection(dir+'enroll.sock');
  socket.setTimeout(7000,()=>socket.destroy());
  socket.on('error',()=>process.exit(1));
  socket.on('connect',()=>socket.end(process.argv[2]));
  let result='';
  socket.on('data',chunk=>{result+=chunk;});
  socket.on('end',()=>{if(result==='ok') process.exitCode=0;});
}
module.exports={form,validate,render,enroll,launch,rules,binary,missing:'Install Phase 14 services first.',
  health:s=>({healthy:true,message:s.lan+' · '+s.nas+' · UDP 1812'})};
