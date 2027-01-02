'use strict';

const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const updates=require('./geo-update');
const {eachNetwork4,countryCode4,eachNetwork6,countryCode6,number6,read6}=require('../vendor_lib/geoip-lite/countryRecord');
const {getCategory}=require('../control/CountryCore');
const countries=require('../extension/countryCodes/en.json');
const legacy='b8ec868dc486faee0d5b3e0adc3a02df6a55425ef46e6b90859408bc6f6966c8';
const regions={
  africa:'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW',
  asia:'AE AF AM AZ BD BH BN BT CN CY GE HK ID IL IN IO IQ IR JO JP KG KH KP KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ TL TM TR TW UZ VN YE',
  europe:'AD AL AT AX BA BE BG BY CH CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XK',
  northAmerica:'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI',
  southAmerica:'AR BO BR CL CO EC FK GF GY PE PY SR UY VE',
  oceania:'AS AU CC CK CX FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS',
  antarctica:'AQ BV GS HM TF'
};
const names={africa:'Africa',asia:'Asia',europe:'Europe',northAmerica:'North America',
  southAmerica:'South America',oceania:'Oceania',antarctica:'Antarctica and southern territories'};
const membership=new Map();
for (const [key,text] of Object.entries(regions)) for (const code of text.split(' ')) {
  if (!Object.hasOwn(countries,code) || membership.has(code)) throw Error('Invalid regional mapping '+code);
  membership.set(code,key);
}
if (membership.size!==Object.keys(countries).length) throw Error('Incomplete regional mapping');
const catalog={countries,regions:names,membership:Object.fromEntries(membership)};
const managed=v=>v.type==='country'||v.type==='region';
// One immutable database per policy transaction. FireApi reports the applied
// version from the runtime snapshot rather than assuming a download is live.
const cache=[];
function database(six=false) {
  const family=six?6:4;
  if (!cache[family]) {
    const db=updates.load(undefined,undefined,six);
    const codes=new Set();
    for (let i=0;i<db.table.length;i+=six?34:10) codes.add((six?countryCode6:countryCode4)(db.table,i));
    db.missing=[...membership.keys()].filter(code=>!codes.has(code));
    cache[family]=db;
  }
  return cache[family];
}
function info() {
  const {release,digest,missing}=database();
  const {release:release6,digest:digest6,missing:missing6}=database(true);
  return {release,digest,missing,release6,digest6,missing6};
}
const prefixFor=(digest,six)=>(six?'fw_geo6_':'fw_geo_')+digest.slice(0,8)+'_';
function setName(v,digest,six=false) {
  digest??=database(six).digest;
  const country=v.type==='country';
  if (!managed(v) || typeof v.target!=='string' || !Object.hasOwn(country?countries:names,v.target))
    throw Error('Unknown country or region');
  const key=country?getCategory(v.target):'r:'+v.target;
  return prefixFor(digest,six)+key.replace(':','_');
}
function country(ip,digest) {
  const six=ip.includes(':'),db=database(six);
  const buffer=digest && digest!==db.digest ? updates.load(undefined,digest,six).table : db.table;
  const n=six?number6(ip):ip.split('.').reduce((v,octet)=>v*256+Number(octet),0);
  const size=six?34:10,read=six?read6:(buf,i)=>buf.readUInt32BE(i);
  let lo=0,hi=buffer.length/size-1;
  while (lo<=hi) {
    const mid=Math.floor((lo+hi)/2),i=mid*size;
    if (n<read(buffer,i)) hi=mid-1;
    else if (n>read(buffer,i+(six?16:4))) lo=mid+1;
    else return (six?countryCode6:countryCode4)(buffer,i);
  }
  return null;
}
const is6=name=>name.startsWith('fw_geo6_');
function networks(wanted) {
  const records=new Map();
  for (const six of [false,true]) {
    const names=[...wanted].filter(name=>is6(name)===six);
    if (names.length) for (const [name,list] of ranges(names,six)) records.set(name,list);
  }
  return records;
}
function ranges(wanted,six) {
  const {table:buffer,digest}=database(six);
  const records=new Map([...wanted].map(name=>[name,[]]));
  const byCode=new Map([...membership].map(([code,region])=>[code,[
    records.get(setName({type:'country',target:code},digest,six)),records.get(setName({type:'region',target:region},digest,six))
  ].filter(Boolean)]));
  (six?eachNetwork6:eachNetwork4)(buffer,(code,ip,prefix)=>{
    const lists=byCode.get(code);
    if (!lists) throw Error('Unmapped country');
    if (!lists.length) return;
    const cidr=six?ip.toString(16).padStart(32,'0').match(/..../g).join(':')+'/'+prefix:
      [ip>>>24,ip>>>16&255,ip>>>8&255,ip&255].join('.')+'/'+prefix;
    for (const list of lists) list.push(cidr);
  },code=>byCode.get(code)?.length!==0);
  // A territory may have no allocations. Never borrow another country's ranges.
  return records;
}

const ipset=(args,input)=>execFileSync('/usr/sbin/ipset',args,{input,encoding:'utf8',timeout:15000});

function manager(runtime='/run/firewalla-network/',run=ipset) {
  const marker=name=>runtime+'owned-'+name;
  const valid=name=>/^fw_geo6?_[a-f0-9]{8}_[a-zA-Z_]{2,15}$/.test(name);
  // Called inside the policy lock. Populate immutable sets before iptables-restore
  // and keep the previous ones until the rule and state commits both succeed.
  function prepare(wanted) {
    if (!wanted.size) return;
    const existing=new Set(run(['list','-name']).trim().split('\n'));
    const missing=[];
    for (const name of wanted) {
      if (!valid(name) || !name.startsWith(prefixFor(database(is6(name)).digest,is6(name)))) throw Error('Invalid geographic set');
      if (!existing.has(name)) missing.push(name);
      else if (!fs.existsSync(marker(name))) throw Error('Geographic set name already in use');
    }
    if (!missing.length) return;
    for (const [name,list] of networks(missing)) {
      const temp='fw_build_'+randomBytes(8).toString('hex');
      const size=Math.max(1024,2**Math.ceil(Math.log2(list.length)));
      run(['create',temp,'hash:net','family',is6(name)?'inet6':'inet','hashsize',String(size),'maxelem',String(size)]);
      try {
        if (list.length) run(['restore'],list.map(cidr=>'add '+temp+' '+cidr+'\n').join(''));
        run(['rename',temp,name]);
      } catch (error) {
        run(['destroy',temp]);
        throw error;
      }
      fs.writeFileSync(marker(name),'owned\n',{mode:0o600});
    }
  }
  function prune(keep) {
    // The kernel also refuses to destroy a set referenced by any other chain.
    for (const file of fs.readdirSync(runtime)) {
      if (!file.startsWith('owned-')) continue;
      const name=file.slice(6);
      if (!valid(name) || keep.has(name)) continue;
      try {
        if (run(['list','-name']).split('\n').includes(name)) run(['destroy',name]);
        fs.unlinkSync(marker(name));
      } catch (error) { console.error('Keeping geographic set',name,error.message); }
    }
  }
  return {prepare,prune};
}
function required(custom,groups,digest,digest6) {
  const active=custom.items.filter(r=>managed(r) && !r.disabled &&
    (!r.scope.startsWith('tag:') || groups.items.some(g=>'tag:'+g.uid===r.scope && g.members.length)));
  const names=new Set(active.map(r=>setName(r,digest)));
  if (digest6) for (const r of active)
    if (r.scope==='firewall'||r.scope.startsWith('intf:')||r.direction!=='inbound') names.add(setName(r,digest6,true));
  return names;
}
module.exports={legacy,info,country,catalog,managed,setName,networks,required,manager};

if (require.main===module && process.argv[2]==='selftest') {
  if (fs.readlinkSync('/proc/self/ns/net')===fs.readlinkSync('/proc/1/ns/net'))
    throw Error('Isolated network namespace required');
  const dir=fs.mkdtempSync('/run/firewalla-geo.')+'/';
  const sets=manager(dir);
  const name=setName({type:'country',target:'AD'});
  try {
    const name6=setName({type:'country',target:'AD'},undefined,true);
    sets.prepare(new Set([name,name6]));
    for (const side of ['src','dst']) execFileSync('/usr/sbin/ip6tables',['-A','FORWARD',
      '-m','set','--match-set',name6,side,'-j','DROP']);
    execFileSync('/usr/sbin/iptables',['-A','FORWARD','-m','mac','--mac-source','02:00:00:00:00:01',
      '-m','set','--match-set',name,'dst','-j','DROP']);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
}
