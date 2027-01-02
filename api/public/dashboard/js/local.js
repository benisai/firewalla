'use strict';
const el = id => document.getElementById(id);
const densityKey = 'openwalla.density';
const densityButtons = el('uiDensity').querySelectorAll('button');
const scale = el('uiScale');
function applyDensity(value) {
  // Phase 10L stored preset names. Unknown values use the Compact default.
  const size = value === 'normal' ? 100 : Number(value);
  scale.value = Number.isInteger(size) && size >= +scale.min && size <= +scale.max ? size : scale.defaultValue;
  document.body.style.setProperty('--density', scale.valueAsNumber / 100);
  el('scaleValue').value = scale.value + '%';
  scale.setAttribute('aria-valuetext', el('scaleValue').value);
  for (const button of densityButtons) button.setAttribute('aria-pressed', String(button.value === scale.value));
}
function readDensity() {
  try { return localStorage.getItem(densityKey); } catch { return null; }
}
applyDensity(readDensity());
function saveDensity() {
  try {
    localStorage.setItem(densityKey, scale.value);
    el('densityNote').textContent = 'Saved in this browser.';
  } catch {
    el('densityNote').textContent = 'Browser storage unavailable. Applies to this tab until reload.';
  }
}
scale.oninput = () => { applyDensity(scale.value); markSection(); };
scale.onchange = saveDensity;
for (const button of densityButtons) button.onclick = () => {
  applyDensity(button.value);
  saveDensity();
  markSection();
};

let data, generation = 0, lastActivity = 0;
async function api(path, body) {
  return fetch(path, body === undefined ? {} : {
    method:'POST',headers:{'Content-Type':'application/json','X-Firewalla':'1'},body:JSON.stringify(body)
  });
}
const narrow = matchMedia('(max-width: 900px)');
const navLinks = [...el('navigation').querySelectorAll('a')];
const bottomLinks = [...document.querySelectorAll('#bottomNav a')];
const panels = [...document.querySelectorAll('[data-pages]')];
let detailMac, detailSeq=0;
let page = '', deviceScroll = 0, navIndex = -1;
history.scrollRestoration = 'manual';

// Share the navigation artwork with cards, including nested Ad Block panels.
// Keep each live heading intact so labels can still be updated in place.
el('loginBrand').append(document.querySelector('.brand > svg').cloneNode(true));
const pageIcons=new Map(navLinks.map(link=>[link.hash.slice(2),link.querySelector('svg')]));
for (const card of document.querySelectorAll('section.panel[data-pages], #adPanel .panel')) {
  const name=card.dataset.pages?.split(' ').at(-1)||'adblock';
  if (name==='dashboard') continue;
  card.classList.add('qCard','featureCard');
  const heading=card.querySelector('h2');
  const icon=pageIcons.get(card.dataset.icon||name)||pageIcons.get('devices');
  if (!heading || !icon) continue;
  const title=document.createElement('div');
  title.className='featureTitle';
  const badge=document.createElement('span');
  badge.className='featureIcon';
  badge.setAttribute('aria-hidden','true');
  badge.append(icon.cloneNode(true));
  if (heading.parentElement.classList.contains('bar')) heading.parentElement.classList.add('featureHeader');
  heading.before(title);
  title.append(badge,heading);
}

const sections=el('pageSections');
let destinations=[];
function markSection() {
  if (sections.hidden) return;
  const edge=sections.getBoundingClientRect().height+30;
  const end=window.scrollY>0 && window.scrollY+innerHeight>=document.documentElement.scrollHeight-2;
  const last=destinations.findLastIndex(card=>card.getBoundingClientRect().top<=edge);
  const index=end?destinations.length-1:Math.max(0,last);
  const current=sections.children[index];
  if (!current.hasAttribute('aria-current')) {
    sections.querySelector('[aria-current]')?.removeAttribute('aria-current');
    current.setAttribute('aria-current','location');
  }
}
function sectionLinks() {
  destinations=page==='dashboard'?[]:panels.filter(card=>!card.hidden && card.dataset.section);
  sections.hidden=destinations.length<2;
  sections.replaceChildren();
  if (sections.hidden) return;
  for (const card of destinations) {
    const button=document.createElement('button');
    button.type='button';
    button.textContent=card.dataset.section;
    button.onclick=()=>{
      if (card.tagName==='DETAILS') card.open=true;
      if (card.id==='settingsPanel') el('administrators').open=true;
      card.tabIndex=-1;
      card.focus({preventScroll:true});
      card.scrollIntoView({block:'start'});
      sections.querySelector('[aria-current]')?.removeAttribute('aria-current');
      button.setAttribute('aria-current','location');
    };
    sections.append(button);
  }
  sections.scrollLeft=0;
  markSection();
}
window.addEventListener('scroll',markSection,{passive:true});

function searchMenu() {
  const query=el('navSearch').value.trim().toLowerCase();
  for (const a of navLinks) a.hidden=!a.getAttribute('aria-label').toLowerCase().includes(query);
  for (const title of el('navigation').querySelectorAll('.navLabel')) title.hidden=!!query;
  el('navEmpty').hidden=navLinks.some(a=>!a.hidden);
  el('navigation').scrollTop=0;
}
el('navSearch').oninput=searchMenu;
el('navSearch').onkeydown=event=>{
  if (event.key==='Enter') {
    event.preventDefault();
    navLinks.find(a=>!a.hidden)?.click();
  }
};
el('navClose').onclick=el('navShade').onclick=()=>{
  menu();
  el('menuToggle').focus();
};
function menu(open = false) {
  const signedIn = !el('dashboard').hidden;
  const overlay=open && signedIn && narrow.matches;
  el('navShade').hidden=!overlay;
  document.querySelector('main').inert=overlay;
  el('bottomNav').inert=overlay;
  document.body.classList.toggle('menuOpen',overlay);
  if (!open) {
    el('navSearch').value='';
    searchMenu();
  }
  el('menuToggle').hidden = !signedIn;
  el('navigation').hidden = !signedIn || !open;
  el('menuToggle').setAttribute('aria-expanded',String(open && signedIn));
  if (overlay) el('navClose').focus({preventScroll:true});
}
el('menuToggle').onclick = () => menu(el('navigation').hidden);
narrow.addEventListener('change',()=>menu());
document.addEventListener('keydown',event=>{
  if (event.key === 'Escape' && !el('navigation').hidden) {
    menu();
    el('menuToggle').focus();
  }
});
document.addEventListener('click',event=>{
  if (!el('navigation').hidden && !event.target.closest('header,#bottomNav')) menu();
});
el('navigation').onclick = event=>{
  if (event.target.closest('a')) menu();
};
el('bottomNav').onclick = event=>{
  const tab=event.target.closest('a');
  if (!tab) return;
  menu();
  if (tab.hash===location.hash) window.scrollTo(0,0);
};
function goBack() {
  if (navIndex > 0) history.back();
  else location.hash = '#/dashboard';
}
el('pageBack').onclick = event => {
  if (event.button > 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  goBack();
};
for (const button of document.querySelectorAll('dialog .modalBack')) {
  button.onclick = () => button.closest('dialog').close();
}

let wanBusy = false;
async function wanWeb(change) {
  if (wanBusy) return;
  const button = el('wanWeb'), status = el('wanWebStatus');
  if (location.protocol === 'https:') {
    button.disabled = true;
    status.textContent = 'LAN HTTPS is active. WAN HTTP is disabled.';
    return;
  }
  wanBusy = true;
  button.disabled = true;
  try {
    if (change !== undefined) {
      const result = await api('/v1/wan-web',{enabled:change});
      if (!result.ok) throw Error();
    }
    const response = await api('/v1/wan-web');
    if (!response.ok) throw Error();
    const {enabled,address} = await response.json();
    button.setAttribute('aria-checked',String(enabled));
    button.textContent = enabled ? 'On · Turn off' : 'Off · Turn on';
    button.disabled = false;
    status.textContent = !enabled ? 'WAN access is off.' : address ? 'Available at http://'+address+'/' :
      'WAN access is enabled but unavailable. Check the WAN address and port 80.';
  } catch {
    button.textContent = 'Retry';
    button.removeAttribute('aria-checked');
    button.disabled = false;
    status.textContent = change === false ? 'Connection interrupted. Verify access from the LAN.' :
      'Check the router services, private WAN IPv4 address and port 80 availability.';
  } finally { wanBusy = false; }
}
el('wanWeb').onclick = () => {
  const state = el('wanWeb').getAttribute('aria-checked');
  if (state === null) return wanWeb();
  if (state === 'false' && !confirm('Allow anyone who can reach the WAN address to open the dashboard login until you turn it off, including after reboots? HTTP is unencrypted.')) return;
  wanWeb(state === 'false');
};

function refreshPage() {
  if (page === 'family') refreshFamily();
  if (page === 'dns') refreshDns();
  if (page === 'adblock') refreshAds();
  if (page === 'network') { wanWeb(); refreshDoh(); loadStandby(); loadLanServices(); }
  if (page === 'dashboard' || page === 'network') refreshTraffic();
  if (page === 'dashboard') refreshDashboardOverview();
  if (page === 'traffic') refreshHistory();
  if (page === 'app-usage') loadUsage();
  if (page === 'flows') refreshFlows();
  if (page === 'devices') devices();
  if (page === 'device') renderDetail();
  if (page === 'topology') renderTopology();
  if (page==='vpn-routing' && !vpnState) loadVpnRoutes();
  if (page==='openvpn' && !ovState) loadOpenvpn();
  if (page==='site-to-site' && !siteState) loadSite();
  if (page==='wireguard' && !wgState) {loadWg(); loadClient();}
  if (page==='local-dns' && !localDnsState) loadLocalDns();
  if (page==='ipv6' && !v6State) loadIPv6();
  if (page==='nat' && !natState) loadNat();
  if (page==='addressing' && !addressState) loadAddressing();
  if (page === 'groups') renderGroups();
  if (page === 'intrusion') renderIntrusion();
  if (page === 'protect') { renderProtect(); refreshThreats(); }
  if (page === 'quotas') renderQuotas();
  if (page === 'qos') renderQueue();
  if (page === 'rules') renderRules();
  if (page === 'geo') renderGeo();
  if (page === 'quality') refreshQuality();
  if (page === 'speed') {
    refreshSpeed();
    refreshLan();
  }
}
function route() {
  if (el('dashboard').hidden) return;
  const state = history.state;
  if (state && Number.isInteger(state.navIndex)) navIndex = state.navIndex;
  else {
    navIndex = navIndex < 0 ? 0 : navIndex + 1;
    history.replaceState({...state, navIndex}, '');
  }
  clearDetail();
  detailMac=/^#\/devices\/((?:[0-9a-f]{2}:){5}[0-9a-f]{2})$/i.exec(location.hash)?.[1].toUpperCase();
  const link = navLinks.find(a=>a.hash === (detailMac?'#/devices':location.hash)) || navLinks[0];
  const previous = page;
  if (previous === 'geo' && link.hash!=='#/geo') resetGeo();
  if (previous === 'devices') deviceScroll = window.scrollY;
  page = detailMac?'device':link.hash.slice(2);
  if (page==='vpn-routing') vpnState=null;
  if (page==='openvpn') ovState=null;
  if (page==='site-to-site') siteState=null;
  if (page==='wireguard') wcState=wgState=null;
  if (page==='local-dns') localDnsState=null;
  if (page==='ipv6') v6State=null;
  if (page==='nat') natState=null;
  if (page==='addressing') addressState=null;
  if (page==='vlans') refreshVlans();
  if (page==='storage') refreshStorage();
  if (page==='diagnostics') refreshDiagnostics();
  if (page==='blocked-traffic') loadDrops();
  if (page==='security-timeline') {
    el('alertBanner').hidden=true;
    loadEvents();
  }
  if (page==='alerts') { el('alertBanner').hidden=true; drawAlerts(); if (el('noticePreferences').open) loadNotices(); }
  for (const a of navLinks) {
    if (a === link) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  for (const a of bottomLinks) {
    if (a.getAttribute('href') === link.getAttribute('href')) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  for (const panel of panels) panel.hidden = !panel.dataset.pages.split(' ').includes(page);
  if (page === 'rules') el('editor').open = true;
  if (page !== 'settings') clearAdmins();
  if (page === 'settings') { el('alertBanner').hidden = true; loadUpdates(); }
  document.body.dataset.page = page;
  sectionLinks();
  closeAlertMenu();
  closeAlertFilterMenu();
  if (previous === 'devices' && page !== 'devices') closeDeviceDetails();
  if (page === 'settings' || page === 'devices') el('alertBanner').hidden = true;
  el('refresh').hidden = page === 'settings' || page === 'devices';
  el('status').hidden = page === 'settings' || page === 'devices';
  const title = detailMac?'Device details':link.getAttribute('aria-label');
  el('pageTitle').textContent = title;
  document.title = title+' · Openwalla';
  menu();
  if (data && !el('snapshot').hidden) refreshPage();
  el('pageTitle').focus({preventScroll:true});
  window.scrollTo(0,page === 'devices' && ['flows','rules','device'].includes(previous) ? deviceScroll : 0);
}
window.addEventListener('hashchange',route);
function session(active) {
  if (!active) {
    el('lanServices').replaceChildren();
    el('noticePreferences').open=false;
    for (const id of ['muteList','muteMac','muteType','noticeMac','timeScope','timeRows','timeRequests']) el(id).replaceChildren();
  }
  const entering = active && el('dashboard').hidden;
  document.body.classList.toggle('signedIn',active);
  el('login').hidden = active;
  el('dashboard').hidden = el('logout').hidden = !active;
  if (entering) route();
  if (!active) {
    menu();
    page = '';
    sections.hidden=true;
    sections.replaceChildren();
    document.body.dataset.page = '';
    navIndex = 0;
    try { history.replaceState({...history.state, navIndex: 0}, ''); } catch {}
    deviceScroll = 0;
    el('mapSearch').value='';
    el('mapTree').replaceChildren();
    el('mapCount').textContent='';
    mapLimits.clear();
    mapClosed.clear();
    clearDetail();
    document.title = 'Openwalla · Local firewall';
    clearDiagnostics();
    clearAlerts();
    clearEvents();
    clearDrops();
    resetVlan();
    addressState=null;
    natState=null;
    v6State=null;
    localDnsState=null;
    siteState=vpnState=ovState=wcState=wgState=null;
    el('vpnKillStatus').textContent='';
    el('vpnKill').disabled=true;
    vpnTarget='';
    for (const id of ['vpnRouteScope','vpnRouteRows','vpnRouteHint','vpnRouteError','vpnRouteStatus']) el(id).replaceChildren();
    for (const id of ['ovPeers','ovServerStatus','ovClientStatus','ovError']) el(id).replaceChildren();
    el('ovServerForm').reset();
    el('ovClientForm').reset();
    for (const id of ['wgServerForm','wgPeerForm','wgClientForm','siteForm']) el(id).reset();
    for (const id of ['wgPublic','wgTemplate','wcLocal','siteLocal','siteLan']) el(id).value='';
    for (const id of ['wgPeers','wcStatus','wgStatus','siteStatus','siteError']) el(id).replaceChildren();
    for (const id of ['reservationRows','staticRows','reservationDevice','reservationLan','staticLan','reservationStatus','staticStatus'])
      el(id).replaceChildren();
    el('reservationForm').reset();
    el('staticForm').reset();
    standbyState=null;
    wanPolicyState=null;
    for (const id of ['wanPolicyStatus','wanPolicyScope','wanPolicyRows']) el(id).replaceChildren();
    el('wanPolicySave').disabled=true;
    for (const id of ['standbyStatus','standbyNic','standbyPrimary']) el(id).replaceChildren();
    vlanState=null;
    for (const id of ['segmentRows','segmentFrom','segmentTo','segmentSummary']) el(id).replaceChildren();
    el('segmentForm').reset();
    segmentFields();
    el('vlanRows').replaceChildren();
    el('pendingCount').hidden = true;
    el('pendingCount').textContent = '';
    el('linkSummary').replaceChildren();
    generation++;
    flowPage = 0;
    clearAds();
    clearDoh();
    clearDns();
    clearFamily();
    if (el('vpnDialog').open) el('vpnDialog').close();
    if (el('deviceDialog').open) el('deviceDialog').close();
    openDeviceMac = null;
    vpnClients = null;
    vpnDialogBusy = false;
    vpnDialogError = '';
    vpnDialogRequest++;
    el('deviceDialogContent').replaceChildren();
    el('vpnDialogChoices').replaceChildren();
    el('vpnDialogStatus').textContent = '';
    el('vpnDialogError').textContent = '';
    deviceStatus = 'online';
    el('deviceStatOnline').setAttribute('aria-pressed', 'true');
    el('deviceStatBlocked').setAttribute('aria-pressed', 'false');
    el('deviceStatOffline').setAttribute('aria-pressed', 'false');
    deviceSort = 'hostname';
    el('deviceSort').value = 'hostname';
    el('identityDialog').close();
    for (const id of ['identityName','identityNote','identityFields']) el(id).replaceChildren();
    el('quotaDialog').close();
    if (el('qualitySettingsDialog').open) el('qualitySettingsDialog').close();
    if (el('rebootDialog').open) el('rebootDialog').close();
    rebootBusy = false;
    el('rebootRouter').disabled = false;
    el('rebootRouter').textContent = 'Reboot';
    el('rebootStatus').textContent = '';
    clearAdmins();
    updateSeq++;
    updateState=null;
    el('updateStatus').textContent=el('updateSource').textContent='';
    el('updateControls').hidden=true;
    el('quotaForm').reset();
    for (const id of ['quotaRows','quotaStatus','quotaScope','quotaError','quotaResult']) el(id).replaceChildren();
    idsRevision=null;
    el('idsForm').reset();
    for (const id of ['idsStatus','idsResult','idsRules']) el(id).replaceChildren();
    protectEdit=null;
    el('protectForm').reset();
    threatSeq++;
    el('threatForm').reset();
    el('threatRows').replaceChildren();
    el('threatStatus').textContent='';
    el('protectStatus').textContent=el('protectResult').textContent='';
    quotaEdit=null;
    queueDirty=false;
    el('queueForm').reset();
    for (const id of ['queueRows','queueStatus','queueResult']) el(id).replaceChildren();
    resetGeo();
    geoScope.replaceChildren();
    el('hitDialog').close();
    for (const id of ['hitTarget','hitMetrics','hitObserved','hitFlow','hitMessage','geoHits','statsTime']) el(id).replaceChildren();
    ruleDialog.close();
    ruleEdit=null;
    el('ruleForm').reset();
    el('traceForm').reset();
    el('connectionCheck').open=false;
    el('ruleSearch').value='';
    el('ruleFilter').value='all';
    selectedRules.clear();
    clearTrace();
    for (const id of ['traceMac','traceNetwork','ruleWindows','ruleZone','ruleTotal','ruleRows','ruleScope','ruleResult','ruleError']) el(id).replaceChildren();
    groupEdit=null;
    for (const id of ['groupResult','groupList','groupMembers']) el(id).replaceChildren();
    el('groupName').value=el('groupSearch').value='';
    editor.close();
    windowsList.replaceChildren();
    el('scheduleName').textContent='';
    delete editor.dataset.mac;
    clearQuality();
    dashboardOverviewSeq++;
    el('dashboardLatency').textContent = '—';
    el('dashboardPerfStatus').textContent = 'Waiting for quality monitor…';
    el('dashboardPerfBar').replaceChildren();
    el('dashboardPerfLabels').replaceChildren();
    el('dashboardPerfTip').hidden = true;
    for (const id of ['dashboardCpu','dashboardMem','dashboardLoad']) el(id).textContent = '—';
    for (const id of ['gaugeCpu','gaugeMem','gaugeLoad']) el(id).style.setProperty('--pct','0');
    usageSeq++;
    usageHours=24;
    el('usageDevice').replaceChildren(new Option('All devices','all'));
    el('usageCategory').replaceChildren(new Option('All categories',''));
    clearUsage('');
    historySeq++;
    historySelection='';
    historyHours=24;
    historyData=null;
    el('historySource').replaceChildren();
    resetHistory('');
    trafficSeq++;
    el('trafficChart').width = 1;
    for (const id of ['trafficNic','received','sent','scale','trafficInfo']) el(id).replaceChildren();
    el('uplink').replaceChildren(new Option('Default route',''));
    clearSpeed();
    clearLan();
    data = null;
    for (const id of ['devices','interfaces','cards','output','errors','status','flows','flowSummary','flowTarget']) el(id).replaceChildren();
    showTotals();
    delete el('flowTable').dataset.view;
    el('flowMetrics').hidden=true;
    for (const id of ['flowSent','flowReceived','flowCount']) el(id).textContent='';
    el('flowTable').hidden = true;
    devicePage = 0;
    el('draft').value = '[]';
    el('search').value = el('key').value = '';
    el('editor').open = false;
    el('snapshot').hidden = el('download').disabled = true;
    el('key').focus();
  }
}
function row(id, values) {
  const tr = el(id).insertRow();
  for (const value of values) tr.insertCell().textContent = value ?? '—';
  return tr;
}
function bytes(value) {
  if (!Number.isFinite(value)) return '—';
  const unit = Math.min(4, Math.floor(Math.log2(Math.max(value,1))/10));
  return (value/1024**unit).toFixed(unit ? 1 : 0) + ' ' + ['B','KiB','MiB','GiB','TiB'][unit];
}
let changing = false, devicePage = 0;
let deviceStatus = 'online', deviceSort = 'hostname', openDeviceMac = null;
const deviceLimit = 12;
el('prevDevices').onclick = () => { devicePage--; devices(); };
el('nextDevices').onclick = () => { devicePage++; devices(); };
el('deviceSort').onchange = () => { deviceSort = el('deviceSort').value; devicePage = 0; if (data) devices(); };
el('deviceRefresh').onclick = () => { refresh(); };
for (const id of ['approvedAccess','pendingAccess','isolatedAccess'])
  el(id).onclick=()=>selectDeviceStatus(deviceStatus===id?'online':id);
function selectDeviceStatus(status) {
  deviceStatus = status;
  devicePage = 0;
  el('deviceStatOnline').setAttribute('aria-pressed', String(status === 'online'));
  el('deviceStatBlocked').setAttribute('aria-pressed', String(status === 'blocked'));
  el('deviceStatOffline').setAttribute('aria-pressed', String(status === 'offline'));
  if (data) devices();
}
el('deviceStatOnline').onclick = () => selectDeviceStatus('online');
el('deviceStatBlocked').onclick = () => selectDeviceStatus('blocked');
el('deviceStatOffline').onclick = () => selectDeviceStatus('offline');
el('deviceDialog').addEventListener('close',()=>{ openDeviceMac = null; });
const editor=el('scheduleEditor');
const windowsList=el('scheduleWindows');
const zoneSelect=el('scheduleZone');
function addWindow(w={mode:'bedtime',days:[0,1,2,3,4,5,6],start:'21:00',end:'07:00'},list=windowsList) {
  const rule=list!==windowsList,button=el(rule?'addRuleWindow':'addWindow');
  const field=el('windowTemplate').content.firstElementChild.cloneNode(true);
  for (const key of ['mode','start','end']) field.querySelector('[name='+key+']').value=w[key];
  for (const day of [1,2,3,4,5,6,0]) {
    const label=document.createElement('label');
    const check=document.createElement('input');
    check.type='checkbox';
    check.value=day;
    check.checked=w.days.includes(day);
    label.append(check,['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][day]);
    field.querySelector('.weekdays').append(label);
  }
  if (rule) {
    const mode=field.querySelector('select');
    mode.replaceChildren(new Option('Active hours','access'));
    mode.disabled=true;
  }
  field.querySelector('button').onclick=()=>{field.remove();button.disabled=false;};
  list.append(field);
  button.disabled=list.children.length>=8;
}
let groupEdit=null,groupSaving=false;
function groupState() { return data?.policies?.groups||{revision:0,items:[]}; }
function groupValue(g) {
  const {name,members,blocked,schedule}=g;
  return {name,members,blocked,schedule};
}
function renderGroups() {
  const list=el('groupList');
  list.replaceChildren();
  const {items,revision}=groupState();
  el('newGroup').disabled=!data.blocks||groupSaving||items.length>=64;
  if (!data.blocks || !items.length) {
    list.textContent=data.blocks?'No groups yet. Create one to share internet rules.':'Device controls unavailable.';
    return;
  }
  for (const g of items) {
    const card=document.createElement('article');
    const title=document.createElement('h3');
    title.textContent=g.name;
    const summary=document.createElement('p');
    const reason=data.policies.groupReasons?.[g.uid];
    summary.textContent=[g.members.length+' devices',reason||'No active restriction',
      g.schedule?g.schedule.windows.length+' windows · '+g.schedule.zone:'No schedule'].join(' · ');
    const names=document.createElement('p');
    names.textContent=g.members.map(mac=>data.devices.find(d=>d.mac===mac)?.name||data.savedNames?.[mac]||mac).join(', ');
    const buttons=document.createElement('div');
    buttons.className='bar';
    const action=(label,fn)=>{
      const b=document.createElement('button');
      b.textContent=label;
      b.disabled=groupSaving;
      b.onclick=fn;
      buttons.append(b);
    };
    action('Edit group',()=>openGroup(g));
    action(g.blocked?'Resume internet':'Pause internet',()=>{
      if (!g.blocked && !confirm('Pause internet for all members of '+g.name+'?')) return;
      saveGroup({uid:g.uid,revision,value:{...groupValue(g),blocked:!g.blocked}});
    });
    action('Delete',()=>{
      if (confirm('Delete '+g.name+' and its shared rules? Individual policies stay in place.'))
        saveGroup({uid:g.uid,revision,value:null});
    });
    card.append(title,summary,names,buttons);
    list.append(card);
  }
}
function openGroup(g) {
  groupEdit={uid:g?.uid??null,revision:groupState().revision};
  el('groupFields').hidden=false;
  el('scheduleTitle').textContent=g?'Edit group':'New group';
  el('scheduleName').textContent='A pause or bedtime in any group takes priority over access hours.';
  el('groupName').value=g?.name||'';
  el('groupPaused').checked=!!g?.blocked;
  el('groupSearch').value='';
  const list=el('groupMembers');
  list.replaceChildren();
  const selected=new Set(g?.members||[]);
  const choices=new Set([...selected,...data.devices.filter(d=>data.interfaces.some(i=>
    i.type==='lan'&&i.uuid===d.intf)).map(d=>d.mac),...(data.auto?.approved||[])]);
  for (const mac of choices) {
    const d=data.devices.find(d=>d.mac===mac);
    const label=document.createElement('label');
    const box=document.createElement('input');
    box.type='checkbox';
    box.value=mac;
    box.checked=selected.has(mac);
    label.append(box,(d?.name||data.savedNames?.[mac]||'Offline')+' · '+mac);
    list.append(label);
  }
  if (!choices.size) list.textContent='No known LAN devices.';
  showWindows(g?.schedule,false);
}
el('newGroup').onclick=()=>openGroup(null);
el('groupSearch').oninput=e=>{
  const term=e.target.value.trim().toLowerCase();
  for (const label of el('groupMembers').children) label.hidden=!label.textContent.toLowerCase().includes(term);
};
async function saveGroup(edit,modal=false) {
  if (groupSaving) return;
  const result=el(modal?'scheduleError':'groupResult');
  result.textContent='';
  groupSaving=true;
  if (modal) editor.inert=true;
  try {
    const response=await api('/v1/policy/groups',edit);
    if (response.status===401) return session(false);
    if (response.status===409) {
      if (modal) editor.close();
      el('groupResult').textContent='Groups changed. Review the latest version and try again.';
    } else if (!response.ok) {
      result.textContent=response.status===400?'Check the name, devices and schedule. Group names must be unique.':'Could not apply the group. Check device controls.';
      return;
    } else {
      if (modal) editor.close();
      el('groupResult').textContent=edit.value?'Group saved.':'Group deleted.';
    }
  } catch { result.textContent='Could not verify the change. Refresh to check group settings.'; }
  finally {
    groupSaving=false;
    editor.inert=false;
    if (data) await refresh();
  }
}
function openSchedule(device) {
  groupEdit=null;
  el('groupFields').hidden=true;
  el('scheduleTitle').textContent='Internet schedule';
  const saved=data.policies?.schedules?.[device.mac];
  editor.dataset.mac=device.mac;
  el('scheduleName').textContent=device.name+' · '+device.mac;
  showWindows(saved,true);
}
function fillZones(select,zone=Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC') {
  select.replaceChildren();
  for (const z of new Set([zone,'UTC',...(Intl.supportedValuesOf?.('timeZone')||[])]))
    select.add(new Option(z,z));
}
function readWindows(list) {
  return Array.from(list.children,field=>({
    mode:field.querySelector('select').value,
    days:Array.from(field.querySelectorAll('input:checked'),c=>Number(c.value)),
    start:field.querySelector('[name=start]').value,end:field.querySelector('[name=end]').value
  }));
}
function showWindows(saved,initialWindow) {
  el('saveHours').textContent=groupEdit?'Save group':'Save schedule';
  el('scheduleError').textContent='';
  fillZones(zoneSelect,saved?.zone);
  windowsList.replaceChildren();
  if (saved) saved.windows.forEach(w=>addWindow(w));
  else if (initialWindow) addWindow();
  editor.showModal();
}
el('addWindow').onclick=()=>addWindow();
el('cancelSchedule').onclick=()=>editor.close();
el('scheduleForm').onsubmit=async e=>{
  e.preventDefault();
  const mac=editor.dataset.mac;
  const windows=readWindows(windowsList);
  const error=el('scheduleError');
  if (windows.some(w=>!w.days.length||w.start===w.end)) {
    error.textContent='Select a start day and two different times for each window.';
    return;
  }
  const schedule=windows.length?{zone:zoneSelect.value,windows}:null;
  if (groupEdit) {
    const name=el('groupName').value.trim();
    const members=Array.from(el('groupMembers').querySelectorAll('input:checked'),c=>c.value);
    if (!name || members.length>256) { error.textContent='Enter a name and choose up to 256 members.'; return; }
    return saveGroup({...groupEdit,value:{name,members,blocked:el('groupPaused').checked,schedule}},true);
  }
  editor.inert=true;
  try {
    const res=await api('/v1/host/'+encodeURIComponent(mac)+'/schedule',{schedule});
    if (res.status===401) return session(false);
    if (!res.ok) throw Error();
    editor.close();
    await refresh();
  } catch { error.textContent='Could not save. Check the device and policy service.'; }
  finally { editor.inert=false; }
};
function toggleInternet(device) {
  return controlDevice(device,'internet',{blocked:!data.blocks.includes(device.mac)});
}
function toggleQuarantine(device) {
  const quarantined = !data.quarantined.includes(device.mac);
  if (quarantined && !confirm('Quarantine '+device.name+' ('+device.mac+')?\n\nThis cuts off internet and router access, including DHCP and DNS. Shared Wi-Fi or switch traffic can continue. Avoid selecting your access point.')) return;
  return controlDevice(device,'quarantine',{quarantined});
}
el('autoAccess').onclick = () => {
  if (!data?.auto || changing) return;
  const enabled = !data.auto.enabled;
  const known = enabled ? data.devices.filter(d => !data.auto.pending.includes(d.mac) &&
    data.interfaces.some(i=>i.type==='lan' && i.uuid===d.intf)) : [];
  const message = enabled ? 'Trust these current LAN devices and require approval for new MAC addresses?\n\n'+
    (known.map(d=>d.name+' · '+d.mac).join('\n') || 'No current devices')+
    '\n\nOffline devices without prior approval will need approval when they return. Existing blocks stay in effect.' :
    'Stop quarantining new devices? Devices already pending will still need approval.';
  if (confirm(message)) return controlDevice(null,'new-devices',{enabled,known:known.map(d=>d.mac)});
};
function revokeDevice(device) {
  if (!confirm('Revoke approval and quarantine '+device.name+' ('+device.mac+')?\n\nThis blocks internet and router access until you approve this MAC again. Check that this is not your access point.')) return;
  return controlDevice(device,'revoke',{revoke:true});
}
function approveDevice(device) {
  return controlDevice(device,'approve',{approve:true});
}
async function controlDevice(device,action,body) {
  if (changing) return;
  changing = true;

  if (page==='device') renderDetail(false);
  else devices();
  try {
    const path = device ? '/v1/host/'+encodeURIComponent(device.mac)+'/'+action : '/v1/policy/'+action;
    const res = await api(path,body);
    if (res.status === 401) return session(false);
    if (res.status === 409 && action === 'revoke') {
      alert('Pending approval is full. Review the queue before revoking another device.');
      return;
    }
    if (!res.ok) throw Error();
    await refresh();
  } catch { alert('Unable to verify the change. Refresh and check the device policy service.'); }
  finally {
    changing = false;
    if (data && page==='device') renderDetail(false);
    else if (data) devices();
  }
}
function deviceInventory(reviewing,detail=false) {
  const approvedSet = new Set(data.auto?.approved || []);
  const pendingSet = new Set(data.auto?.pending || []);
  const blockedSet = data.blocks || [], isolatedSet = data.quarantined || [];
  const listed = [...data.devices,...(data.offlineDevices || [])];
  const live = new Set(listed.map(d=>d.mac));
  const saved = reviewing ? approvedSet : new Set([...blockedSet,...isolatedSet,...pendingSet,...Object.keys(data.policies?.schedules||{}),...groupState().items.flatMap(g=>g.members)]);
  if (detail) for (const mac of approvedSet) saved.add(mac);
  const offline = [...saved].filter(mac => !live.has(mac))
    .map(mac => ({mac,name:data.savedNames?.[mac] || (pendingSet.has(mac)?'New device':'Saved device'),status:'offline',saved:true}));
  return [...listed,...offline];
}
function deviceActions(d,actions,status,reviewing) {
  const pending=data.auto?.pending?.includes(d.mac);
  const blocked=data.blocks?.includes(d.mac), isolated=data.quarantined?.includes(d.mac);
  const buttons = d.saved ? [] : [['Flows',showFlows],['Rename',rename],['Draft block',draft]];
  if (data.blocks) {
    const pause=data.policies?.scheduled?.[d.mac];
    const scheduled=data.policies?.schedules?.[d.mac];
    if (scheduled || (!pending && !d.saved)) buttons.push([scheduled?'Edit schedule':'Schedule',openSchedule]);
    if (blocked || isolated || pending || pause) {
      status.textContent = '';
      for (const label of [pending && 'Pending approval',isolated && 'Quarantined',blocked && 'Internet blocked',pause].filter(Boolean)) {
        const badge = document.createElement('span');
        badge.textContent = label;
        badge.className = label === 'Quarantined' ? 'isolatedBadge' : 'blockedBadge';
        status.append(badge);
      }
    }
    if (data.quarantined && (isolated || (!reviewing && !d.saved)))
      buttons.unshift([isolated ? 'Release' : 'Quarantine',toggleQuarantine]);
    if (blocked || (!d.saved && !isolated))
      buttons.unshift([blocked ? 'Unblock' : 'Block internet',toggleInternet]);
  }
  if (!pending) buttons.push(['Ad Block',openAdDevice]);
  if (!pending && data.blocks && (data.auto?.approved?.includes(d.mac)||data.interfaces.some(i=>i.type==='lan'&&i.uuid===d.intf)))
    buttons.push(['VPN routing',device=>{vpnTarget=device.mac;location.hash='/vpn-routing';}]);
  if (reviewing) buttons.unshift(['Revoke & quarantine',revokeDevice]);
  if (pending) buttons.unshift(['Approve',approveDevice]);
  for (const [label,fn] of buttons) {
    const b = document.createElement('button');
    b.textContent = label;
    if (fn === revokeDevice) {
      b.disabled = changing || data.auto.pending?.length >= 512;
      b.className = 'quarantine';
    }
    if (fn === approveDevice) {
      b.disabled = changing;
      b.className = 'primary';
      b.title = 'Trust this MAC. Separate manual blocks remain in force.';
    }
    if (fn === toggleQuarantine) {
      b.disabled = changing;
      b.className = isolated ? 'primary' : 'quarantine';
      b.title = isolated && blocked ? 'Release keeps the separate internet block.' : 'Control access at the router for this MAC.';
    }
    if (fn === toggleInternet) {
      b.disabled = changing;
      b.title = 'Controls internet forwarding for this MAC. Local network access stays available.';
    }
    b.onclick = () => fn(d);
    actions.append(b);
  }
}
const DEVICE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>';
const WIFI_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 11.5a11 11 0 0 1 15 0"/><path d="M7.8 14.8a6.5 6.5 0 0 1 8.4 0"/><path d="M10.8 18a1.8 1.8 0 0 1 2.4 0"/></svg>';
const CHEVRON_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
const DEVICE_ACTION_ICONS = {
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 20 4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10z"/><path d="m13.5 5.5 3 3"/></svg>',
  lan: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="9" y="14" width="6" height="6" rx="1"/><path d="M7 10v2h10v-2M12 12v2"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v6"/></svg>',
  chip: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1"/><path d="M9 3v2M12 3v2M15 3v2M9 19v2M12 19v2M15 19v2M3 9h2M3 12h2M3 15h2M19 9h2M19 12h2M19 15h2"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>',
  ban: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="m6.4 6.4 11.2 11.2"/></svg>',
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 13 4 4L19 7"/></svg>',
  revoke: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/><path d="m9 12 2 2 4-4"/></svg>',
  flows: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M4 12h16M4 17h7"/><path d="m15 5 3 2-3 2M15 15l3 2-3 2"/></svg>',
  adblock: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/><path d="m9.5 9.5 5 5M14.5 9.5l-5 5"/></svg>',
  vpn: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 2.5 15 0 18M12 3c-2.5 2.5-2.5 15 0 18"/></svg>',
  draft: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h5"/></svg>',
  schedule: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  profile: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>'
};
function deviceUsage(d) {
  const number = (...values) => {
    for (const value of values) {
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    }
    return 0;
  };
  return {
    download: number(d.totalDownload, d.total_download, d.totalDownloadBytes, d.download, d.rxBytes),
    upload: number(d.totalUpload, d.total_upload, d.totalUploadBytes, d.upload, d.txBytes),
  };
}
function formatUsage(value) {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = value, unit = 0;
  while (size >= 1000 && unit < units.length - 1) { size /= 1000; unit++; }
  return (unit === 0 ? Math.round(size) : size.toFixed(2)) + ' ' + units[unit];
}
function deviceIsActive(d) {
  return ['recent', 'online', 'active'].includes(String(d.status || '').toLowerCase());
}
function deviceFlowCount(result) {
  if (!result) return null;
  const daily = result.summary?.daily;
  if (Array.isArray(daily) && daily.length)
    return daily.reduce((total, day) => total + (Number(day.connections) || 0), 0);
  if (Array.isArray(result.flows)) return result.flows.length;
  return null;
}
let deviceFlowRequest = 0;
function compareDeviceIp(a, b) {
  const parse = value => String(value || '').split('.').map(part => Number(part) || 0);
  const left = parse(a), right = parse(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] || 0) - (right[i] || 0);
    if (diff) return diff;
  }
  return String(a || '').localeCompare(String(b || ''));
}
function closeDeviceDetails() {
  if (el('vpnDialog').open) el('vpnDialog').close();
  if (el('deviceDialog').open) el('deviceDialog').close();
  openDeviceMac = null;
}
function deviceDetailItem(label, value, className = '') {
  const item = document.createElement('div');
  item.className = 'deviceDetailItem' + (className ? ' ' + className : '');
  const key = document.createElement('span'); key.className = 'label'; key.textContent = label;
  const val = document.createElement('span'); val.className = 'value'; val.textContent = value || '—';
  item.append(key, val);
  return item;
}
function renderDeviceDetails(d) {
  const host = el('deviceDialogContent');
  host.replaceChildren();
  const blockedSet = new Set(data.blocks || []);
  const isolatedSet = new Set(data.quarantined || []);
  const pendingSet = new Set(data.auto?.pending || []);
  const approvedSet = new Set(data.auto?.approved || []);
  const pending = pendingSet.has(d.mac), blocked = blockedSet.has(d.mac), isolated = isolatedSet.has(d.mac);
  const approved = approvedSet.has(d.mac);
  const paused = data.policies?.scheduled?.[d.mac];
  const scheduled = data.policies?.schedules?.[d.mac];
  const membership = groupState().items.filter(g => g.members.includes(d.mac)).map(g => g.name);
  const iface = (data.interfaces || []).find(i => i.uuid === d.intf);
  const det = d.detect || {};
  const fp = d.fingerprint || {sources: []};
  const usage = deviceUsage(d);

  function icon(name) {
    const span = document.createElement('span');
    span.className = 'deviceActionIcon';
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = DEVICE_ACTION_ICONS[name] || '';
    return span;
  }

  const titlebar = document.createElement('div');
  titlebar.className = 'deviceDetailTitlebar';
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'deviceDetailBack deviceDetailClose';
  back.setAttribute('aria-label', 'Close device details');
  back.innerHTML = DEVICE_ACTION_ICONS.back;
  back.onclick = closeDeviceDetails;
  const title = document.createElement('h2');
  title.id = 'deviceDialogName';
  title.className = 'deviceDetailTitle';
  title.textContent = 'Device Details';
  titlebar.append(back, title);
  host.append(titlebar);

  const metaParts = [];
  if (iface) {
    const ifaceType = String(iface.type || '').toLowerCase();
    metaParts.push(ifaceType === 'lan' ? 'LAN' : (ifaceType ? ifaceType.toUpperCase() : 'Network'));
    if (iface.name) metaParts.push(iface.name);
  } else if (d.intf) {
    metaParts.push('LAN', d.intf);
  }
  if (det.os) metaParts.push(det.os);
  else if (det.brand) metaParts.push(det.brand);
  if (!metaParts.length) metaParts.push(deviceIsActive(d) ? 'Online' : 'Offline');

  const identity = document.createElement('div');
  identity.className = 'deviceDetailIdentity';
  const iconWrap = document.createElement('div');
  iconWrap.className = 'deviceDetailIconWrap';
  const deviceIcon = document.createElement('div');
  deviceIcon.className = 'deviceDetailIcon';
  deviceIcon.innerHTML = DEVICE_ICON;
  iconWrap.append(deviceIcon);
  if (!d.saved) {
    const badge = document.createElement('span');
    badge.className = 'deviceDetailIconEdit';
    badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = DEVICE_ACTION_ICONS.pencil;
    iconWrap.append(badge);
  }
  const identityText = document.createElement('div');
  identityText.className = 'deviceDetailIdentityText';
  const name = document.createElement('h3');
  name.className = 'deviceDetailName';
  name.textContent = d.name || d.mac;
  const meta = document.createElement('p');
  meta.className = 'deviceDetailMeta';
  const metaIcon = document.createElement('span');
  metaIcon.className = 'deviceDetailMetaIcon';
  metaIcon.innerHTML = WIFI_ICON;
  const metaText = document.createElement('span');
  metaText.textContent = metaParts.join(' · ');
  meta.append(metaIcon, metaText);
  identityText.append(name, meta);
  identity.append(iconWrap, identityText);
  if (!d.saved) {
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'deviceDetailEdit';
    edit.title = 'Rename device';
    edit.setAttribute('aria-label', 'Rename device');
    edit.innerHTML = DEVICE_ACTION_ICONS.pencil;
    edit.onclick = () => rename(d);
    identity.append(edit);
  }
  host.append(identity);

  const badgeValues = [];
  if (pending) badgeValues.push(['Pending approval', 'warn']);
  if (isolated) badgeValues.push(['Quarantined', 'bad']);
  if (blocked) badgeValues.push(['Internet blocked', 'bad']);
  if (paused) badgeValues.push([String(paused), 'warn']);
  if (badgeValues.length) {
    const badges = document.createElement('div');
    badges.className = 'deviceDetailBadges';
    for (const [text, cls] of badgeValues) {
      const badge = document.createElement('span');
      badge.textContent = text;
      badge.className = cls;
      badges.append(badge);
    }
    host.append(badges);
  }

  const usageCard = document.createElement('div');
  usageCard.className = 'deviceUsageCard';
  const usageHalf = (kind, label, value) => {
    const half = document.createElement('div');
    half.className = 'deviceUsageHalf ' + kind;
    const lab = document.createElement('span');
    lab.className = 'deviceUsageLabel';
    lab.textContent = label;
    const val = document.createElement('span');
    val.className = 'deviceUsageValue';
    const arrow = document.createElement('span');
    arrow.className = 'deviceUsageArrow';
    arrow.textContent = kind === 'download' ? '↓' : '↑';
    const amount = document.createElement('span');
    amount.textContent = value;
    val.append(arrow, amount);
    half.append(lab, val);
    return half;
  };
  usageCard.append(usageHalf('download', 'Download · 24h', formatUsage(usage.download)),
    usageHalf('upload', 'Upload · 24h', formatUsage(usage.upload)));
  host.append(usageCard);

  const flowsCard = document.createElement('button');
  flowsCard.type = 'button';
  flowsCard.className = 'deviceFlowsCard';
  flowsCard.title = 'View flows for this device';
  const flowsIcon = document.createElement('span');
  flowsIcon.className = 'deviceFlowsIcon';
  flowsIcon.setAttribute('aria-hidden', 'true');
  flowsIcon.innerHTML = DEVICE_ACTION_ICONS.flows;
  const flowsText = document.createElement('span');
  flowsText.className = 'deviceFlowsText';
  const flowsTitle = document.createElement('strong');
  flowsTitle.textContent = 'Flows';
  const flowsSub = document.createElement('small');
  flowsSub.textContent = 'Connections for this device';
  flowsText.append(flowsTitle, flowsSub);
  const flowsCount = document.createElement('span');
  flowsCount.className = 'deviceFlowsCount';
  const flowsNumber = document.createElement('strong');
  flowsNumber.id = 'deviceFlowCount';
  flowsNumber.textContent = '…';
  const flowsUnit = document.createElement('small');
  flowsUnit.textContent = 'connections';
  flowsCount.append(flowsNumber, flowsUnit);
  const flowsChevron = document.createElement('span');
  flowsChevron.className = 'deviceFlowsChevron';
  flowsChevron.setAttribute('aria-hidden', 'true');
  flowsChevron.innerHTML = CHEVRON_ICON;
  flowsCard.append(flowsIcon, flowsText, flowsCount, flowsChevron);
  flowsCard.onclick = () => { closeDeviceDetails(); showFlows(d); };
  host.append(flowsCard);
  const flowSeq = ++deviceFlowRequest;
  api('/v1/flows/' + encodeURIComponent(d.mac) + '/0').then(async res => {
    if (res.status === 401) { session(false); return; }
    const result = await res.json().catch(() => null);
    if (flowSeq !== deviceFlowRequest || openDeviceMac !== d.mac) return;
    const count = res.ok ? deviceFlowCount(result) : null;
    flowsNumber.textContent = count === null ? '—' : String(count);
  }).catch(() => {
    if (flowSeq === deviceFlowRequest && openDeviceMac === d.mac) flowsNumber.textContent = '—';
  });

  const ipCard = document.createElement('div');
  ipCard.className = 'deviceIpCard';
  const ipIcon = document.createElement('span');
  ipIcon.className = 'deviceIpIcon';
  ipIcon.innerHTML = DEVICE_ACTION_ICONS.lan;
  const ipText = document.createElement('div');
  ipText.className = 'deviceIpText';
  const ipLabel = document.createElement('span');
  ipLabel.className = 'deviceIpLabel';
  ipLabel.textContent = 'IP Address';
  const ipValue = document.createElement('strong');
  ipValue.className = 'deviceIpValue';
  ipValue.textContent = d.ip || 'No IP address';
  ipText.append(ipLabel, ipValue);
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'deviceCopyButton';
  copy.setAttribute('aria-label', 'Copy IP address');
  copy.title = 'Copy IP address';
  copy.innerHTML = DEVICE_ACTION_ICONS.pin;
  copy.disabled = !d.ip;
  copy.onclick = async () => {
    if (!d.ip) return;
    try {
      await navigator.clipboard.writeText(d.ip);
      copy.classList.add('copied');
      copy.title = 'IP address copied';
      setTimeout(() => { copy.classList.remove('copied'); copy.title = 'Copy IP address'; }, 1200);
    } catch { copy.title = d.ip; }
  };
  ipCard.append(ipIcon, ipText, copy);
  host.append(ipCard);

  const macSection = document.createElement('div');
  macSection.className = 'deviceMacSection';
  const macLabel = document.createElement('span');
  macLabel.className = 'deviceMacLabel';
  macLabel.textContent = 'MAC Address';
  const macRow = document.createElement('div');
  macRow.className = 'deviceMacRow';
  const macIcon = document.createElement('span');
  macIcon.className = 'deviceMacIcon';
  macIcon.innerHTML = DEVICE_ACTION_ICONS.chip;
  const macValue = document.createElement('span');
  macValue.className = 'deviceMacValue';
  macValue.textContent = d.mac;
  macRow.append(macIcon, macValue);
  macSection.append(macLabel, macRow);
  host.append(macSection);

  const shortcuts = [];
  const addShortcut = (id, label, title, iconName, colorClass, fn, closeBefore = true) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = id;
    button.className = 'deviceShortcut ' + colorClass;
    button.title = title;
    button.setAttribute('aria-label', title);
    const iconBox = document.createElement('span');
    iconBox.className = 'deviceShortcutIcon';
    iconBox.setAttribute('aria-hidden', 'true');
    iconBox.innerHTML = DEVICE_ACTION_ICONS[iconName] || '';
    const labelEl = document.createElement('span');
    labelEl.className = 'deviceShortcutLabel';
    labelEl.textContent = label;
    button.append(iconBox, labelEl);
    button.disabled = changing;
    button.onclick = () => {
      if (closeBefore) closeDeviceDetails();
      fn(d);
    };
    shortcuts.push(button);
  };
  if (!pending) addShortcut('deviceShortcutAdBlock', 'Ad Block', 'Ad Block', 'adblock', 'green', openAdDevice);
  if (!pending && data.blocks && (approved || (data.interfaces || []).some(i => i.type === 'lan' && i.uuid === d.intf)))
    addShortcut('deviceShortcutVpn', 'VPN', 'Connect to VPN', 'vpn', 'blue', () => openVpnDialog(), false);
  if (data.blocks && (scheduled || (!pending && !d.saved)))
    addShortcut('deviceShortcutSchedule', 'Schedules', 'Schedules', 'schedule', 'yellow', openSchedule);
  if (shortcuts.length) {
    const grid = document.createElement('div');
    grid.className = 'deviceShortcuts';
    grid.append(...shortcuts);
    host.append(grid);
  }

  const moreInfo = document.createElement('details');
  moreInfo.className = 'deviceMoreInfo';
  const moreSummary = document.createElement('summary');
  moreSummary.textContent = 'More information';
  const grid = document.createElement('div');
  grid.className = 'deviceDetailGrid';
  grid.append(
    deviceDetailItem('Status', deviceIsActive(d) ? 'Active' : 'Idle'),
    deviceDetailItem('Interface', iface ? (iface.name + ' · ' + iface.type) : '—'),
    deviceDetailItem('Vendor', fp.privateMac ? 'Locally assigned · vendor lookup skipped' : (d.macVendor || 'Unknown')),
    deviceDetailItem('Device type', [det.type, det.brand, det.model, det.os].filter(Boolean).join(' · ') || 'Unknown'),
    deviceDetailItem('Last seen', d.lastActiveTimestamp ? new Date(d.lastActiveTimestamp * 1000).toLocaleString() : '—'),
    deviceDetailItem('Groups', membership.length ? membership.join(', ') : 'None'),
    deviceDetailItem('Schedule', scheduled ? scheduled.windows.length + ' window(s) · ' + scheduled.zone : 'None'),
    deviceDetailItem('Identity', fp.conflict ? 'Mixed signals' : (fp.sources?.length ? 'Estimated from local signals' : (fp.privateMac ? 'Private MAC' : 'Unknown')))
  );
  if (d.services?.length) grid.append(deviceDetailItem('Advertised services',d.services.join(' · ')));
  moreInfo.append(moreSummary, grid);
  const lans=data.interfaces.filter(i=>i.type==='lan'&&(!d.intf||d.intf===i.uuid));
  if (lans.length&&!pending) {
    const select=document.createElement('select'),wake=document.createElement('button'),status=document.createElement('p');
    select.setAttribute('aria-label','Wake network');
    for (const i of lans) select.add(new Option(i.name,i.name));
    wake.type='button';
    wake.textContent='Wake on LAN';
    wake.onclick=async()=>{
      wake.disabled=true;
      try {
        const r=await api('/v1/wake',{mac:d.mac,lan:select.value});
        status.textContent=r.ok?'Wake packet sent. Check device activity shortly.':'Could not send. Check the LAN or wait 10 seconds.';
      } catch { status.textContent='Wake service unavailable.'; }
      finally { wake.disabled=false; }
    };
    moreInfo.append(select,wake,status);
  }
  if (Array.isArray(fp.sources) && fp.sources.length) {
    const section = document.createElement('div');
    section.className = 'deviceDetailSection';
    const heading = document.createElement('h3');
    heading.textContent = 'Identity evidence';
    const list = document.createElement('ul');
    list.className = 'deviceEvidence';
    for (const source of fp.sources) {
      const li = document.createElement('li');
      const strong = document.createElement('strong');
      strong.textContent = source.label + ': ';
      li.append(strong, document.createTextNode(source.value || 'Unknown'));
      list.append(li);
    }
    section.append(heading, list);
    moreInfo.append(section);
  }
  const mainButtons = [], moreButtons = [];
  const addAction = (label, fn, style = '', closeBefore = true, opts = {}) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'deviceAction' + (style ? ' ' + style : '');
    const iconNode = icon(opts.icon || '');
    const labelNode = document.createElement('span');
    labelNode.className = 'deviceActionLabel';
    labelNode.textContent = label;
    button.append(iconNode, labelNode);
    if (fn === approveDevice) { button.disabled = changing; button.title = 'Trust this MAC. Separate manual blocks remain in force.'; }
    if (fn === revokeDevice) button.disabled = changing || pendingSet.size >= 512;
    if (fn === toggleInternet) button.title = 'Controls internet forwarding for this MAC. Local network access stays available.';
    if (fn === toggleQuarantine) button.title = isolated && blocked ? 'Release keeps the separate internet block.' : 'Control access at the router for this MAC.';
    button.onclick = () => {
      if (closeBefore) closeDeviceDetails();
      fn(d);
    };
    (opts.main ? mainButtons : moreButtons).push(button);
  };
  if (pending) addAction('Approve', approveDevice, 'approve', false, {main: true, icon: 'check'});
  if (!pending && approved) addAction('Revoke & quarantine', revokeDevice, 'danger', false, {icon: 'revoke'});
  if (data.blocks) {
    if (data.quarantined && (isolated || (!pending && !d.saved)))
      addAction(isolated ? 'Release quarantine' : 'Quarantine', toggleQuarantine, isolated ? 'release' : 'pause', false, {icon: 'shield', main: true});
    if (blocked || (!d.saved && !isolated && !pending))
      addAction(blocked ? 'Unblock internet' : 'Block internet', toggleInternet, blocked ? 'unblock' : 'block', false, {main: true, icon: blocked ? 'check' : 'ban'});
  }

  if (mainButtons.length) {
    const main = document.createElement('div');
    main.className = 'deviceMainActions' + (mainButtons.length === 1 ? ' single' : '');
    main.append(...mainButtons);
    host.append(main);
  }
  if (!mainButtons.length && !moreButtons.length) {
    const note = document.createElement('p');
    note.className = 'deviceNoActions';
    note.textContent = 'No actions available for this device.';
    host.append(note);
  }
  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'deviceDetailDone';
  done.textContent = 'Done';
  done.onclick = closeDeviceDetails;
  host.append(done);
  if (moreButtons.length) {
    const section = document.createElement('div');
    section.className = 'deviceDetailSection deviceMoreActions';
    const heading = document.createElement('h3');
    heading.textContent = 'More actions';
    const grid = document.createElement('div');
    grid.className = 'deviceActionGrid';
    grid.append(...moreButtons);
    section.append(heading, grid);
    host.append(section);
  }
  const reports=document.createElement('a');
  reports.id='deviceReports';
  reports.className='deviceAction';
  reports.href='#/devices/'+d.mac;
  reports.textContent='Traffic, applications and security events →';
  reports.onclick=closeDeviceDetails;
  host.append(reports,moreInfo);
}

let vpnClients = null, vpnDialogBusy = false, vpnDialogError = '', vpnDialogRequest = 0, vpnOthersOpen = false;
function vpnProfiles() {
  const state=vpnClients.state;
  const rule=state.rules.find(r=>r.scope===openDeviceMac);
  return [
    {target:'inherit',title:'Inherit',subtitle:'Use group or network preference',active:!rule},
    {target:'off',title:'Off',subtitle:'Use WAN for this device',active:rule?.state===null},
    {target:'vpn',title:'Active VPN',subtitle:vpnClients.client || 'No tunnel connected',active:!!rule?.state,icon:true}
  ];
}
function renderVpnDialog() {
  const list = el('vpnDialogChoices');
  list.replaceChildren();
  el('vpnDialogStatus').textContent = vpnDialogBusy ? 'Updating VPN…' : '';
  el('vpnDialogError').textContent = vpnDialogError || '';
  if (!vpnClients) return;
  const makeRow = (row, container) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'vpnChoice' + (row.active ? ' selected' : '') + (row.others ? ' vpnChoiceOthers' : '');
    button.disabled = vpnDialogBusy;
    if (row.target) button.dataset.vpn = row.target;
    if (row.settingsTarget) button.dataset.vpnSettings = row.settingsTarget;
    if (row.others) {
      button.dataset.vpnOthers = '1';
      button.setAttribute('aria-expanded', String(vpnOthersOpen));
    }
    const iconWrap = document.createElement('span');
    iconWrap.className = 'vpnChoiceIconWrap' + (row.icon ? '' : ' empty');
    iconWrap.setAttribute('aria-hidden', 'true');
    if (row.icon) {
      iconWrap.innerHTML = DEVICE_ACTION_ICONS.profile;
      const dot = document.createElement('span');
      dot.className = 'vpnChoiceDot';
      iconWrap.append(dot);
    }
    const text = document.createElement('span');
    text.className = 'vpnChoiceText';
    const title = document.createElement('strong');
    title.textContent = row.title;
    text.append(title);
    if (row.subtitle) {
      const small = document.createElement('small');
      small.textContent = row.subtitle;
      text.append(small);
    }
    const check = document.createElement('span');
    check.className = 'vpnChoiceCheck';
    check.setAttribute('aria-hidden', 'true');
    if (row.active) check.innerHTML = DEVICE_ACTION_ICONS.check;
    button.append(iconWrap, text, check);
    if (row.target) button.onclick = () => selectVpnClient(row.target);
    else if (row.others) button.onclick = () => { vpnOthersOpen = !vpnOthersOpen; renderVpnDialog(); };
    else if (row.settingsTarget) button.onclick = () => {
      el('vpnDialog').close();
      if (row.settingsTarget==='vpn-routing') vpnTarget=openDeviceMac;
      location.hash = '#/' + row.settingsTarget;
    };
    container.append(button);
  };
  const profiles = vpnProfiles();
  for (const row of profiles) makeRow(row, list);
  makeRow({title:'VPN Routing',subtitle:'Review group rules and kill switch',settingsTarget:'vpn-routing'},list);
  makeRow({title: 'Others...', subtitle: '', active: false, icon: false, others: true}, list);
  if (vpnOthersOpen) {
    const menu = document.createElement('div');
    menu.className = 'vpnOthersMenu';
    makeRow({title: 'WireGuard settings', subtitle: 'Configure a WireGuard client', settingsTarget: 'wireguard', active: false, icon: false}, menu);
    makeRow({title: 'OpenVPN settings', subtitle: 'Configure an OpenVPN client', settingsTarget: 'openvpn', active: false, icon: false}, menu);
    list.append(menu);
  }
}
function openVpnDialog() {
  vpnClients=null;
  vpnOthersOpen=false;
  el('vpnDialogChoices').replaceChildren();
  el('vpnDialog').showModal();
  selectVpnClient();
}
async function selectVpnClient(target) {
  if (vpnDialogBusy || !openDeviceMac) return;
  const seq=++vpnDialogRequest;
  vpnDialogBusy=true;
  vpnDialogError='';
  let update;
  if (target) {
    const state=vpnClients.state;
    const rules=state.rules.filter(r=>r.scope!==openDeviceMac);
    if (target!=='inherit') rules.push({scope:openDeviceMac,state:target==='vpn'?true:null});
    update={...state,rules};
  }
  renderVpnDialog();
  try {
    const reply=await api('/v1/policy/vpn-routes',update);
    if (reply.status===401) return session(false);
    if (!reply.ok) throw Error('Check device eligibility and reopen VPN to refresh the rules.');
    const result=await reply.json();
    if (seq===vpnDialogRequest) vpnClients=result;
  } catch (err) { if (seq===vpnDialogRequest) vpnDialogError=err.message; }
  finally {
    if (seq===vpnDialogRequest) {
      vpnDialogBusy=false;
      renderVpnDialog();
      el('vpnDialogStatus').textContent=vpnClients?.state.strictVPN?
        'Kill switch on. VPN devices lose internet without a tunnel.':'VPN devices may use WAN if the tunnel stops.';
    }
  }
}
el('vpnDialog').addEventListener('close', () => {
  vpnDialogRequest++;
  vpnClients = null;
  vpnDialogBusy = false;
  vpnDialogError = '';
});

function openDeviceDetails(d) {
  openDeviceMac = d.mac;
  renderDeviceDetails(d);
  if (!el('deviceDialog').open) el('deviceDialog').showModal();
}

function devices() {
  el('devices').replaceChildren();
  if (!data) return;
  const q = el('search').value.trim().toLowerCase();
  const blockedSet = new Set(data.blocks || []);
  const isolatedSet = new Set(data.quarantined || []);
  const approvedSet = new Set(data.auto?.approved || []);
  const pendingSet = new Set(data.auto?.pending || []);
  el('deviceStatOnline').setAttribute('aria-pressed', String(deviceStatus === 'online'));
  el('deviceStatBlocked').setAttribute('aria-pressed', String(deviceStatus === 'blocked'));
  el('deviceStatOffline').setAttribute('aria-pressed', String(deviceStatus === 'offline'));
  const enabled = !!data.auto?.enabled;
  el('autoAccess').disabled = changing || !data.auto;
  el('autoAccess').setAttribute('aria-checked',String(enabled));
  el('autoAccess').textContent = enabled ? 'On' : 'Off';
  el('autoInfo').textContent = enabled ? 'Approve each new MAC to allow router access. Reconnect Wi-Fi after approval.' :
    'New devices can connect.'+(pendingSet.size ? ' Existing requests still need approval.' : '');
  el('approvedAccess').textContent = 'Approved · '+approvedSet.size;
  el('approvalHelp').hidden = deviceStatus!=='approvedAccess';
  el('approvalHelp').textContent = pendingSet.size>=512 ? 'Pending approval is full. Review the queue before revoking another device.' :
    'Includes saved approvals for offline devices. Revoking moves a MAC to Pending approval, even when automatic quarantine is off.';
  el('pendingAccess').textContent = 'Pending approval · '+pendingSet.size;
  el('accessTools').hidden = !data.blocks;
  el('isolatedAccess').textContent='Quarantined · '+isolatedSet.size;
  for (const button of el('accessTools').querySelectorAll('.accessFilters button'))
    button.setAttribute('aria-pressed',String(deviceStatus===button.id));
  const listed = [...data.devices, ...(data.offlineDevices || [])];
  const live = new Set(listed.map(d => d.mac));
  const saved = new Set([...blockedSet, ...isolatedSet, ...pendingSet, ...approvedSet,
    ...Object.keys(data.policies?.schedules || {}), ...groupState().items.flatMap(g => g.members)]);
  const offline = [...saved].filter(mac => !live.has(mac))
    .map(mac => ({mac, name: data.savedNames?.[mac] || (pendingSet.has(mac) ? 'New device' : 'Saved device'), status: 'offline', saved: true}));
  const allDevices = [...listed, ...offline];
  const isBlocked = d => blockedSet.has(d.mac) || isolatedSet.has(d.mac) || pendingSet.has(d.mac) || !!data.policies?.scheduled?.[d.mac];
  const onlineCount = allDevices.filter(d => !isBlocked(d) && deviceIsActive(d)).length;
  const blockedCount = allDevices.filter(isBlocked).length;
  const offlineCount = allDevices.filter(d => !isBlocked(d) && !deviceIsActive(d)).length;
  el('deviceOnlineCount').textContent = onlineCount;
  el('deviceBlockedCount').textContent = blockedCount;
  el('deviceOfflineCount').textContent = offlineCount;
  el('deviceOnlineDot').hidden = onlineCount === 0;
  let matches = allDevices.filter(d => {
    const haystack = [d.name, d.ip, d.mac, d.macVendor, d.fingerprint?.hostname, d.fingerprint?.privateMac ? 'private MAC' : '',
      ...Object.values(d.detect || {})].join(' ').toLowerCase();
    if (!haystack.includes(q)) return false;
    const blockedState = isBlocked(d);
    if (deviceStatus==='approvedAccess') return approvedSet.has(d.mac);
    if (deviceStatus==='pendingAccess') return pendingSet.has(d.mac);
    if (deviceStatus==='isolatedAccess') return isolatedSet.has(d.mac);
    if (deviceStatus === 'online') return !blockedState && deviceIsActive(d);
    if (deviceStatus === 'blocked') return blockedState;
    if (deviceStatus === 'offline') return !blockedState && !deviceIsActive(d);
    return true;
  });
  matches.sort((a, b) => {
    if (deviceSort === 'usage') {
      const au = deviceUsage(a), bu = deviceUsage(b);
      const diff = (bu.download + bu.upload) - (au.download + au.upload);
      if (diff) return diff;
    }
    if (deviceSort === 'ip') return compareDeviceIp(a.ip, b.ip);
    if (deviceSort === 'status') {
      const diff = Number(deviceIsActive(b)) - Number(deviceIsActive(a));
      if (diff) return diff;
    }
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
  const last = Math.ceil(matches.length / deviceLimit) - 1;
  devicePage = Math.max(0, Math.min(last, devicePage));
  const first = devicePage * deviceLimit;
  el('devicePages').hidden = last < 1;
  el('deviceRange').textContent = matches.length ? (first + 1) + '–' + Math.min(first + deviceLimit, matches.length) + ' of ' + matches.length : '';
  el('prevDevices').disabled = !devicePage;
  el('nextDevices').disabled = devicePage >= last;
  for (const d of matches.slice(first, first + deviceLimit)) {
    const pending = pendingSet.has(d.mac), blocked = blockedSet.has(d.mac), isolated = isolatedSet.has(d.mac);
    const pause = data.policies?.scheduled?.[d.mac];
    const blockedState = isBlocked(d);
    const statusClass = pending ? 'pending' : (blockedState ? 'blocked' : (deviceIsActive(d) ? 'active' : 'offline'));
    const card = document.createElement('article');
    card.className = 'deviceCard' + (blockedState ? ' is-blocked' : '') + (deviceIsActive(d) ? ' is-online' : ' is-offline');
    card.tabIndex = 0;
    card.setAttribute('role', 'listitem');
    card.dataset.mac = d.mac;
    card.setAttribute('aria-label', [d.name, d.ip, d.mac].filter(Boolean).join(' · '));
    const iconWrap = document.createElement('div');
    iconWrap.className = 'deviceCardIconWrap';
    const iconBox = document.createElement('div');
    iconBox.className = 'deviceCardIcon';
    iconBox.innerHTML = WIFI_ICON;
    const dot = document.createElement('span');
    dot.className = 'deviceCardDot ' + statusClass;
    dot.setAttribute('aria-hidden', 'true');
    iconWrap.append(iconBox, dot);
    const body = document.createElement('div');
    body.className = 'deviceCardBody';
    const name = document.createElement('h3');
    name.textContent = d.name || d.mac;
    const addr = document.createElement('p');
    addr.textContent = d.ip || (deviceIsActive(d) ? '—' : 'Offline');
    body.append(name, addr);
    const flags = document.createElement('div');
    flags.className = 'deviceCardFlags';
    const addFlag = (text, cls = 'flag') => {
      if (!text) return;
      const flag = document.createElement('span');
      flag.className = cls;
      flag.textContent = text;
      flags.append(flag);
    };
    addFlag(pending && 'Pending approval', 'blockedBadge');
    addFlag(isolated && 'Quarantined', 'isolatedBadge');
    addFlag(blocked && 'Internet blocked', 'blockedBadge');
    addFlag(pause && String(pause), 'flag');
    if (flags.children.length) body.append(flags);
    const chevron = document.createElement('span');
    chevron.className = 'deviceCardChevron';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.innerHTML = CHEVRON_ICON;
    card.append(iconWrap, body, chevron);
    card.onclick = () => openDeviceDetails(d);
    card.onkeydown = event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openDeviceDetails(d); }
    };
    el('devices').append(card);
  }
  if (!el('devices').children.length) {
    const empty = document.createElement('div');
    empty.className = 'deviceEmpty';
    const statusEmpty = {approvedAccess:'No approved devices',pendingAccess:'No pending approvals',isolatedAccess:'No quarantined devices',online: 'No online devices', blocked: 'No blocked devices', offline: 'No offline devices'}[deviceStatus];
    empty.textContent = q ? 'No matching devices' : allDevices.length ? statusEmpty : 'No LAN devices observed';
    el('devices').append(empty);
  }
  if (el('deviceDialog').open && openDeviceMac) {
    const updated = allDevices.find(item => item.mac === openDeviceMac);
    if (updated) renderDeviceDetails(updated);
    else closeDeviceDetails();
  }
}
function showIdentity(d) {
  const fp=d.fingerprint,det=d.detect||{};
  el('identityName').textContent=d.name;
  el('identityNote').textContent=fp.conflict?'Conflicting evidence. The device type is uncertain.':
    fp.sources.length?'Estimated from local observations.':'No identifying client signals observed yet.';
  const fields=el('identityFields');
  fields.replaceChildren();
  function field(key,value) {
    const dt=document.createElement('dt'),dd=document.createElement('dd');
    dt.textContent=key;
    dd.textContent=value||'Unknown';
    fields.append(dt,dd);
  }
  field('Device type',det.type);
  field('Brand / model',[det.brand,det.model].filter(Boolean).join(' · '));
  field('Operating system',det.os);
  field('MAC address',d.mac);
  field('MAC vendor',fp.privateMac?'Locally assigned · vendor lookup skipped':d.macVendor);
  field('Lease name',fp.hostname);
  for (const source of fp.sources) field(source.label,source.value);
  if (fp.observedAt) field('Last client hint',new Date(fp.observedAt).toLocaleString());
  el('identityDialog').showModal();
}
function showFlows(device) {
  flowPage = 0;
  el('flowTarget').value = device.mac;
  location.hash = '/flows';
}
let flowRequest = 0, flowPage = 0;
function showTotals(totals) {
  el('flowTotals').hidden = !totals?.daily.length;
  const render = () => {
    const period = el('flowPeriod').value;
    el('trafficRows').replaceChildren();
    for (const t of totals?.[period] || []) {
      const start = new Date(t.start*1000).toISOString().slice(0,period==='daily' ? 10 : 16).replace('T',' ');
      row('trafficRows',[start,t.connections,bytes(t.upload),bytes(t.download)]);
    }
    if (!el('trafficRows').children.length && totals)
      row('trafficRows',['No activity in this interval']).cells[0].colSpan = 4;
  };
  el('flowPeriod').onchange = render;
  render();
}
async function refreshFlows() {
  const target = el('flowTarget').value;
  const seq = ++flowRequest, current = generation;
  const summary = el('flowSummary');
  const keep = el('flowTable').dataset.view === target+'/'+flowPage;
  if (!keep) {
    showTotals();
    el('flowMetrics').hidden=true;
    el('flowTable').scrollTop = 0;
    el('flows').replaceChildren();
    el('flowTable').hidden = el('flowPages').hidden = true;
    summary.textContent = 'Loading connections…';
  }
  const res = await api('/v1/flows/'+encodeURIComponent(target)+'/'+flowPage).catch(()=>null);
  const result = await res?.json().catch(()=>null);
  if (seq !== flowRequest || current !== generation) return;
  if (res?.status === 401) return session(false);
  el('flows').replaceChildren();
  el('flowTable').dataset.view = target+'/'+flowPage;
  el('flowHeading').textContent=result?.days ? 'Recent flows · '+(result.days===1?'24 hours':result.days+' days') : 'Recent flows';
  showTotals(result?.summary);
  if (!res?.ok || !result?.flows) {
    el('flowMetrics').hidden=el('flowTable').hidden = el('flowPages').hidden = true;
    summary.textContent = result?.error || 'Unable to load flows.';
    return;
  }
  let sent = 0, received = 0;
  for (const f of result.flows) {
    sent += f.upload;
    received += f.download;
    const ip = f.ip.includes(':') ? '['+f.ip+']' : f.ip;
    row('flows',[new Date(f.ts*1000).toLocaleString(),f.direction,ip+':'+f.port,f.source==='dns-answer' ? f.host+' (DNS hint)' : f.host,
      [f.protocol,f.service].filter(Boolean).join(' · '),bytes(f.upload),bytes(f.download),
      f.duration.toFixed(1)+' s'+(f.ongoing ? ' · active' : '')]);
  }
  el('flowCount').textContent=result.flows.length.toLocaleString();
  el('flowSent').textContent=bytes(sent);
  el('flowReceived').textContent=bytes(received);
  el('flowMetrics').hidden=el('flowTable').hidden=!result.flows.length;
  el('flowPages').hidden = !flowPage && !result.more;
  el('older').disabled = !result.more;
  el('newer').disabled = flowPage === 0;
  el('pageNumber').textContent = 'Page '+(flowPage+1);
  summary.textContent = result.flows.length ?
    (result.live ? 'Live capture' : 'Saved history')+' · Totals for this page' :
    flowPage ? 'This page has expired. Select Newer.' : result.summary?.daily.length ? 'Only traffic totals remain for this device.' : 'No matches in '+result.records+' captured connections on '+data.zeek?.interface+
      ' for '+(target === 'self' ? result.addresses.join(', ') || 'an unaddressed interface' : target)+'.';
}
el('flowTarget').onchange = () => { flowPage = 0; refreshFlows(); };
el('older').onclick = () => { flowPage++; refreshFlows(); };
el('newer').onclick = () => { flowPage--; refreshFlows(); };
function render() {
  el('snapshot').hidden = false;
  const oldSource = el('uplink').value;
  const oldNic = el('trafficNic').value;
  el('uplink').replaceChildren(new Option('Default route',''));
  el('trafficNic').replaceChildren();
  for (const i of data.interfaces) {
    el('trafficNic').add(new Option(i.name,i.name,false,i.name===oldNic));
    if (i.ip_address && ['wan','unassigned'].includes(i.type))
      el('uplink').add(new Option(i.name+' · '+i.ip_address,i.name,false,i.name===oldSource));
  }
  if (oldSource!==el('uplink').value) clearQuality();
  el('status').textContent = 'Updated ' + new Date(data.observedAt).toLocaleTimeString() + ' · Refreshes every 15 seconds';
  if (data.zeek) {
    const z = data.zeek;
    el('status').textContent += ' · Zeek ' + z.state + (z.interface ? ' on ' + z.interface : '') + (Number.isFinite(z.bytes) ? ' · ' + bytes(z.bytes) + ' of logs' : '');
  }
  el('errors').textContent = (data.errors || []).join(' · ');
  el('cards').replaceChildren();
  const pending = data.auto?.pending?.length ?? 0;
  el('pendingCount').hidden = !pending;
  el('pendingCount').textContent = pending;
  const cards = [
    {label:'Devices', value:data.devices.length, target:'devices', resetDevices:true, id:'cardDevicesValue'},
    {label:'Notifications', value:Array.isArray(alerts) ? alerts.length : '—', target:'alerts', id:'cardNotificationsValue'},
    {label:'Rules', value:data.policies?.rules ?? '—', target:'rules', id:'cardRulesValue'},
  ];
  const cardIcons = {
    Devices: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M10.5 18.5h3"/></svg>',
    Notifications: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z"/><path d="M10 20q2 2.5 4 0"/></svg>',
    Rules: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14"/><circle cx="8" cy="7" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
  };
  for (const {label,value,target,resetDevices,id:valueId} of cards) {
    const card = document.createElement('a');
    card.href = '#/'+target;
    if (resetDevices) card.onclick = () => {
      devicePage = 0;
      deviceStatus = 'online';
      el('search').value = '';
      deviceScroll = 0;
    };
    const icon = document.createElement('span');
    icon.className = 'cardIcon';
    icon.innerHTML = cardIcons[label] || '';
    const number = document.createElement('strong');
    number.id = valueId;
    number.textContent = value;
    const caption = document.createElement('span');
    caption.className = 'cardLabel';
    caption.textContent = label;
    card.append(icon, number, caption);
    el('cards').append(card);
  }
  const select = el('flowTarget'), selected = select.value;
  select.replaceChildren(new Option('This firewall','self'));
  for (const d of data.devices) select.add(new Option(d.name+' · '+d.ip,d.mac));
  for (const mac of data.pastDevices || []) select.add(new Option(mac+' · saved',mac));
  if ([...select.options].some(o=>o.value === selected)) select.value = selected;
  else flowPage = 0;
  el('linkSummary').replaceChildren();
  el('interfaces').replaceChildren();
  for (const i of data.interfaces) {
    const link = data.links?.find(l=>l.name===i.name);
    const entry = document.createElement('div');
    for (const [tag,text] of [['strong',i.type?.toUpperCase()],['span',i.name],['span',i.ip_address || i.subnet],['b',link?.state]]) {
      const part = document.createElement(tag);
      part.textContent = text || '—';
      if (tag === 'b' && text?.toUpperCase() === 'UP') part.className = 'recent';
      entry.append(part);
    }
    el('linkSummary').append(entry);
    row('interfaces',[i.name,i.type,i.subnet || i.ip6_subnets?.[0],link?.state,bytes(link?.rxBytes),bytes(link?.txBytes)]);
  }
  refreshPage();
}
async function refresh() {
  const request = ++generation;
  try {
    const res = await api('/dashboard/json/stats.json');
    if (request !== generation) return;
    if (res.status === 401) return session(false);
    if (!res.ok && res.status !== 503) throw Error();
    if (page==='diagnostics') refreshDiagnostics();
    if (page==='settings') loadUpdates();
    const updateEvents=page==='security-timeline';
    session(true);
    if (updateEvents) loadEvents();
    if (page==='blocked-traffic') loadDrops();
    refreshAlerts();
    if (res.status === 503) {
      el('snapshot').hidden = true;
      el('status').textContent = 'Waiting for FireMain and Redis. Retrying automatically.';
      return;
    }
    const snapshot = await res.json();
    if (request !== generation) return;
    data = snapshot;
    render();
  } catch {
    if (request !== generation) return;
    session(true);
    el('snapshot').hidden = true;
    el('status').textContent = 'Dashboard unavailable. Retrying automatically.';
  }
}
el('login').onsubmit = async event => {
  event.preventDefault();
  const key = el('key').value;
  el('key').value = '';
  const res = await api('/v1/session',{key}).catch(()=>null);
  el('loginError').textContent = res?.ok ? '' : res?.status===429 ? 'Try again in one minute.' :
    res?.status===401 ? 'Incorrect password or key.' : 'Cannot sign in. Check the local API.';
  if (res?.ok) refresh();
};
el('logout').onclick = async () => {
  const res = await api('/v1/session/logout',{}).catch(()=>null);
  if (res?.ok || res?.status===401) session(false);
  else alert('Sign-out failed. Close this browser session.');
};
let rebootBusy = false;
el('rebootRouter').onclick = () => {
  if (rebootBusy) return;
  el('rebootDialog').showModal();
};
el('rebootCancel').onclick = () => el('rebootDialog').close();
el('rebootConfirm').onclick = async () => {
  if (rebootBusy) return;
  el('rebootDialog').close();
  rebootBusy = true;
  el('rebootRouter').disabled = true;
  el('rebootRouter').textContent = 'Rebooting…';
  el('rebootStatus').textContent = 'Sending reboot request…';
  try {
    const res = await api('/v1/system/reboot',{confirm:true});
    if (res.status === 401) return session(false);
    if (!res.ok) throw Error();
    el('rebootStatus').textContent = 'Reboot requested. Sign in again when the router comes back online.';
    el('rebootRouter').textContent = 'Reboot requested';
  } catch (_) {
    el('rebootStatus').textContent = 'Unable to reboot the router. Check the connection and try again.';
    el('rebootRouter').disabled = false;
    el('rebootRouter').textContent = 'Reboot';
  } finally {
    rebootBusy = false;
  }
};
async function rename(d) {
  const name = prompt('Device name (clear to reset)',d.name);
  if (name === null) return;
  const res = await api('/v1/host/'+encodeURIComponent(d.mac)+'/name',{name}).catch(()=>null);
  if (res?.status===401) return session(false);
  if (!res?.ok) return alert('Unable to save this name. Use up to 64 characters.');
  refresh();
}
const ruleDialog=el('ruleDialog');
let ruleEdit,ruleSaving=false;
function ruleState() { return data?.policies?.custom||{revision:0,items:[]}; }
function ruleScopes() {
  const choices=new Map();
  for (const g of groupState().items) choices.set('tag:'+g.uid,'Group · '+g.name);
  for (const d of data.devices) if (data.interfaces.some(i=>i.type==='lan'&&i.uuid===d.intf))
    choices.set(d.mac,d.name+' · '+d.mac);
  for (const mac of data.auto?.approved||[]) if (!choices.has(mac))
    choices.set(mac,(data.savedNames?.[mac]||'Offline')+' · '+mac);
  return choices;
}
// Edit only one scope and one geographic rule type at a time. Keep drafts
// separate from the live status so polling cannot silently rebase an edit.
const firewallLabel='Firewall · All devices';
const ruleNetworks=()=>Object.entries(data?.policies?.ruleContext?.networks||{}).map(([id,n])=>[id,n.label+' · '+n.network]);
const policyScopes=()=>new Map([['firewall',firewallLabel],...ruleNetworks(),...ruleScopes()]);
const inactiveRule=uid=>data?.policies?.ruleContext?.inactive?.[uid];
function ruleTimingText(r) {
  const parts=[];
  if (r.schedule) {
    const days=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    for (const w of r.schedule.windows)
      parts.push((w.days.length===7?'Daily':w.days.map(i=>days[i]).join(', '))+' '+w.start+'–'+w.end);
    parts.push(r.schedule.zone);
  }
  if (r.expiresAt) parts.push('Expires '+new Date(r.expiresAt).toLocaleString());
  return parts.join(' · ');
}
let geoDraft, geoSelection;
const geoDirection=el('geoDirection');
const directionName={outbound:'Outbound',inbound:'Inbound',bidirection:'Both directions'};
const geoWay=r=>r.direction||'outbound';
function geoHelp(scope,direction) {
  const firewall=scope==='firewall';
  const help=[];
  if (direction!=='inbound') help.push(firewall?'Outbound IPv4 and routed IPv6 destinations for all LANs and VLANs.':
    scope.startsWith('intf:')?'Outbound IPv4 and routed IPv6 from the selected network.':'Outbound IPv4 and routed IPv6 destinations for selected devices.');
  if (direction!=='outbound') help.push(scope.startsWith('intf:')?
    'New forwarded WAN connections to this network, including routed IPv6. Router services are excluded.':firewall?
    'New IPv4 WAN connections including port forwards, plus new primary WAN IPv6 sources to the router and forwarded clients when IPv6 routing is active. The approved administrator retains SSH and web access.':
    'New IPv4 connections from WAN sources to reserved LAN addresses, including port forwards. Each device needs an IPv4 DHCP reservation under Addressing. For inbound IPv6 choose Firewall or a network.');
  if (direction!=='outbound') help.push('Existing replies and LAN traffic are unaffected by the inbound block.');
  return help.join(' ');
}
const geoScope=el('geoScope'), geoType=el('geoType'), geoPower=el('geoPower');
function resetGeo() {
  geoDraft=geoSelection=null;
  el('geoPicker').close();
  el('geoConfirm').close();
  for (const id of ['geoResult','geoSummary','geoList','geoChips','geoStatus','geoPending','geoDirections']) el(id).replaceChildren();
  el('geoSearch').value='';
}
function geoNames() {
  return geoType.value==='country'?data.catalog.countries:data.catalog.regions;
}
function geoLabel(code) {
  return geoNames()[code]+(geoType.value==='country'?' ('+code+')':'');
}
function geoRelease() {
  const db=data?.policies?.geoData;
  return db?.release?'DB-IP Country Lite · IPv4 '+db.release+' · IPv6 '+(db.release6||'pending'):'DB-IP · Waiting for policy refresh';
}
function unmapped(code) {
  const db=data?.policies?.geoData;
  return (db?.missing?.includes(code)?' · No IPv4 ranges':'')+(db?.missing6?.includes(code)?' · No IPv6 ranges':'');
}
function renderGeo() {
  el('geoRelease').textContent=geoRelease();
  const {revision,items}=ruleState(), scopes=policyScopes();
  const scope=geoDraft?.scope||geoScope.value, type=geoType.value;
  const available=!!(data.blocks && data.catalog && scopes.size);
  if (!geoDraft?.dirty && !geoSelection) {
    geoScope.replaceChildren(...Array.from(scopes,([id,label])=>new Option(label,id)));
    if (scopes.has(scope)) geoScope.value=scope;
  }
  geoScope.disabled=geoType.disabled=geoDirection.disabled=geoPower.disabled=!available||ruleSaving;
  const direction=geoDirection.value;
  el('geoCoverage').textContent=geoHelp(geoScope.value,direction);
  const lists=items.filter(r=>r.scope===geoScope.value && r.type===type);
  const rows=lists.filter(r=>geoWay(r)===direction);
  el('geoDirections').textContent='Independent lists · '+Object.entries(directionName)
    .map(([key,label])=>label+' '+lists.filter(r=>geoWay(r)===key&&!r.disabled).length).join(' · ');
  const pending=data.policies?.geoContext?.pending||{};
  const missing=rows.filter(r=>pending[r.uid]);
  el('geoPending').hidden=!missing.length;
  el('geoPending').textContent=missing.length?'Incomplete inbound coverage. Only reserved addresses are protected. Add missing DHCP reservations under Addressing.':'';
  el('geoHits').replaceChildren();
  if (available) for (const rule of rows) {
    const line=document.createElement('div');
    line.className='bar';
    line.append(geoLabel(rule.target)+(rule.disabled?' · Paused':inactiveRule(rule.uid)?' · '+inactiveRule(rule.uid):pending[rule.uid]?' · '+pending[rule.uid]+' unreserved':''));
    if (rule.schedule||rule.expiresAt) adLabel(line,ruleTimingText(rule));
    hitBadge(line,rule.uid);
    el('geoHits').append(line);
  }
  const active=rows.filter(r=>!r.disabled).length;
  const group=groupState().items.find(g=>'tag:'+g.uid===geoScope.value);
  const noun=type==='country'?'countries':'regions';
  el('geoStatus').textContent=!available ? (!data.blocks?'Device controls unavailable.':'Connect a LAN device or create a group first.') :
    active+' of '+rows.length+' '+type+' rules enabled for this selection. '+
    (group&&!group.members.length?'Empty group — no traffic affected. ':'')+items.length+' / 128 custom rules used.';
  if (!available) {
    el('geoState').textContent='Protection unavailable';
    geoPower.checked=false;
    el('geoEditor').hidden=true;
    return;
  }
  if (!geoDraft?.dirty && !geoSelection) geoDraft={scope:geoScope.value,type,direction,revision,targets:new Set(rows.map(r=>r.target)),enabled:active>0};
  const d=geoDraft, stale=d.revision!==revision||!scopes.has(d.scope);
  geoPower.checked=d.enabled;
  el('geoState').textContent=d.dirty ? (d.enabled?'Enable protection':'Pause protection')+' · Pending' :
    missing.length?'Reservations needed':active?'Protection enabled':'Protection off';
  el('geoEditor').hidden=!d.enabled&&!rows.length;
  el('geoHeading').textContent=el('geoTitle').textContent='Blocked '+noun;
  el('geoChoose').textContent='Select '+noun+' · '+d.targets.size;
  el('geoChoose').disabled=!d.enabled||ruleSaving||stale;
  el('geoChips').replaceChildren();
  for (const code of d.targets) {
    const chip=document.createElement('button');
    chip.textContent=geoLabel(code)+unmapped(code);
    if (!d.dirty && rows.some(r=>r.target===code&&r.disabled)) chip.append(' · Paused');
    chip.disabled=!d.enabled||ruleSaving||stale;
    if (!chip.disabled) {
      chip.setAttribute('aria-label','Remove '+geoLabel(code));
      chip.append(' ×');
      chip.onclick=()=>{ d.targets.delete(code); d.dirty=true; renderGeo(); };
    }
    el('geoChips').append(chip);
  }
  const over=items.length-rows.length+d.targets.size>128;
  el('geoHint').textContent=stale?'Rules changed. Reset to load the current list.':
    !d.enabled?'Turning protection off keeps this list for later.':
    over?'Too many selections. The router supports 128 custom rules in total.':
    'Applying enables every selection, including paused entries, and removes unselected entries in this list.';
  el('geoApply').disabled=ruleSaving||stale||!d.dirty||(d.enabled?(over||(!rows.length&&!d.targets.size)):!active);
  el('geoReset').disabled=ruleSaving||!d.dirty;
}
geoScope.onchange=geoType.onchange=geoDirection.onchange=el('geoReset').onclick=()=>{ resetGeo(); renderGeo(); };
geoPower.onchange=()=>{
  geoDraft.enabled=geoPower.checked;
  geoDraft.dirty=geoPower.checked||ruleState().items.some(r=>r.scope===geoDraft.scope&&r.type===geoDraft.type&&!r.disabled);
  el('geoResult').textContent='';
  renderGeo();
};
function geoCount() { el('geoDone').textContent='Done · '+geoSelection.size+' selected'; }
el('geoChoose').onclick=()=>{
  geoSelection=new Set(geoDraft.targets);
  el('geoSearch').value='';
  const list=el('geoList');
  list.replaceChildren();
  for (const [code,name] of Object.entries(geoNames()).sort((a,b)=>a[1].localeCompare(b[1]))) {
    const label=document.createElement('label'), input=document.createElement('input');
    const tag=document.createElement('small');
    tag.textContent=geoType.value==='country'?code:'';
    input.type='checkbox';
    input.value=code;
    input.checked=geoSelection.has(code);
    input.onchange=()=>{
      if (input.checked) geoSelection.add(code); else geoSelection.delete(code);
      geoCount();
    };
    label.append(tag,name+unmapped(code),input);
    label.dataset.search=(name+' '+code).toLowerCase();
    list.append(label);
  }
  geoCount();
  el('geoPicker').showModal();
  list.scrollTop=0;
};
el('geoSearch').oninput=event=>{
  const query=event.target.value.trim().toLowerCase();
  for (const label of el('geoList').children) label.hidden=!label.dataset.search.includes(query);
};
el('geoClear').onclick=()=>{
  geoSelection.clear();
  for (const input of el('geoList').querySelectorAll('input')) input.checked=false;
  geoCount();
};
el('geoPicker').onclose=()=>{
  geoSelection=null;
  if (page==='geo' && data) renderGeo();
};
el('geoCancel').onclick=()=>el('geoPicker').close();
el('geoDone').onclick=()=>{
  geoDraft.dirty=true;
  geoDraft.targets=geoSelection;
  el('geoResult').textContent='';
  el('geoPicker').close();
  renderGeo();
};
el('geoApply').onclick=()=>{
  const {scope,type,enabled,targets}=geoDraft;
  const change=!enabled?'Pause all saved '+type+' rules':!targets.size?'Delete all saved '+type+' rules':
    'Replace the '+type+' list and enable '+Array.from(targets,geoLabel).join(', ');
  el('geoSummary').textContent=directionName[geoDraft.direction]+' · '+change+' for '+policyScopes().get(scope)+'? '+el('geoCoverage').textContent;
  el('geoConfirm').showModal();
};
el('geoBack').onclick=()=>el('geoConfirm').close();
el('geoSave').onclick=async()=>{
  el('geoConfirm').close();
  const {revision,scope,type,direction,targets,enabled}=geoDraft;
  const uids=ruleState().items.filter(r=>r.scope===scope&&r.type===type&&geoWay(r)===direction).map(r=>r.uid);
  const edit=enabled?{revision,scope,direction,geography:type,targets:[...targets]}:{revision,uids,operation:'disable'};
  await saveRule(edit,false,true);
};

let queueDirty=false,queueRevision=0,queueSaving=false;
function queueRequired() {
  el('queueDown').required=el('queueUp').required=el('queueEnabled').checked;
  el('addLimit').disabled=el('queueRows').children.length>=64;
}
function queueChanged() {
  queueDirty=true;
  el('queueResult').textContent='Unsaved changes';
  queueRequired();
}
function addLimit(rule={}) {
  const row=el('queueTemplate').content.firstElementChild.cloneNode(true);
  const select=row.querySelector('select');
  const choices=ruleScopes();
  if (rule.scope&&!choices.has(rule.scope))
    choices.set(rule.scope,rule.scope.startsWith('tag:')?'Deleted group · '+rule.scope:'Offline · '+rule.scope);
  select.add(new Option('Choose a target',''));
  for (const [key,label] of choices) select.add(new Option(label,key));
  for (const field of row.querySelectorAll('input,select'))
    field.value=rule[field.name]??(field.name==='priority'?'normal':'');
  row.querySelector('button').onclick=()=>{ row.remove(); queueChanged(); };
  el('queueRows').append(row);
}
function renderQueue() {
  const s=data.policies?.qos;
  el('queueForm').inert=!data.blocks||queueSaving;
  el('queueStatus').textContent=!data.blocks?'Controls unavailable':data.policies?.qosActive?'Active':
    s?.enabled?'Inactive · check the service journal':'Off';
  if (queueDirty||queueSaving) return;
  queueRevision=s?.revision||0;
  el('queueEnabled').checked=!!s?.enabled;
  el('queueDown').value=s?.download??'';
  el('queueUp').value=s?.upload??'';
  el('queueRows').replaceChildren();
  for (const rule of s?.rules||[]) addLimit(rule);
  queueRequired();
}
el('queueForm').oninput=queueChanged;
el('addLimit').onclick=()=>{ addLimit(); queueChanged(); };
el('queueReset').onclick=()=>{
  queueDirty=false;
  el('queueResult').textContent='';
  renderQueue();
};
el('queueForm').onsubmit=async event=>{
  event.preventDefault();
  if (queueSaving||!data?.blocks) return;
  const rate=field=>field.value===''?null:field.valueAsNumber;
  const rules=Array.from(el('queueRows').children,row=>({
    scope:row.elements.scope.value,priority:row.elements.priority.value,
    download:rate(row.elements.download),upload:rate(row.elements.upload)
  }));
  const output=el('queueResult');
  if (new Set(rules.map(r=>r.scope)).size!==rules.length) {
    output.textContent='Use just one limit per device or group.';
    return;
  }
  const body={revision:queueRevision,enabled:el('queueEnabled').checked,
    upload:rate(el('queueUp')),download:rate(el('queueDown')),rules};
  queueSaving=el('queueForm').inert=true;
  output.textContent='Applying queue settings…';
  try {
    const response=await api('/v1/policy/qos',body);
    if (response.status===401) return session(false);
    if (response.status===409) {
      output.textContent='Settings changed elsewhere. Discard edits to load the current settings.';
      return;
    }
    if (!response.ok) {
      output.textContent=response.status===400?'Check the rates and targets.':'Could not apply queues. Check for existing traffic control and review the device service journal.';
      return;
    }
    const saved=await response.json();
    if (!data) return;
    Object.assign(data.policies,saved);
    queueDirty=false;
    output.textContent=saved.qosActive?'Smart Queue applied.':'Settings saved. Shaping is off.';
    await refresh();
  } catch { output.textContent='Unable to confirm queue settings. Refresh to verify.'; }
  finally {
    queueSaving=false;
    if (data) renderQueue();
  }
};
const hitDate=ts=>ts?new Date(ts*1000).toLocaleString():'Never';
function hitBadge(parent,uid) {
  const stat=data.ruleStats?.rows[uid];
  const badge=document.createElement('button');
  badge.className='hitBadge';
  badge.disabled=!stat;
  badge.textContent=stat?stat.hitCount.toLocaleString()+' packets'+
    (stat.lastHitTs?' · '+new Date(stat.lastHitTs*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):''):'Awaiting stats';
  badge.setAttribute('aria-label','Rule '+uid+' statistics · '+badge.textContent);
  badge.onclick=()=>showHits(uid);
  parent.append(badge);
}
function showHits(uid) {
  const {revision,items}=ruleState();
  const rule=items.find(r=>r.uid===uid),stat=data.ruleStats?.rows[uid];
  if (!rule||!stat) return;
  el('hitTitle').textContent='Rule #'+uid+' · '+(rule.action==='block'?'Block':'Allow');
  const label=policyScopes().get(rule.scope)||rule.scope;
  const target=rule.type==='country'||rule.type==='region'?
    (rule.type==='country'?data.catalog.countries:data.catalog.regions)[rule.target]:rule.target;
  el('hitTarget').textContent=[label,['country','region'].includes(rule.type)?directionName[geoWay(rule)]:'',rule.type+' '+target,rule.protocol==='any'?'All protocols':rule.protocol.toUpperCase(),rule.port].filter(Boolean).join(' · ');
  el('hitMetrics').replaceChildren();
  for (const [title,value] of [['Packets',stat.hitCount.toLocaleString()],['Traffic',bytes(stat.bytes)]]) {
    const metric=document.createElement('div'),count=document.createElement('strong');
    count.textContent=value;
    metric.append(count);
    adLabel(metric,title);
    el('hitMetrics').append(metric);
  }
  el('hitObserved').textContent='Last hit observed · '+hitDate(stat.lastHitTs)+' · Checked '+hitDate(data.ruleStats.checkedAt)+
    (stat.resetTs?' · Reset '+hitDate(stat.resetTs):'');
  const f=stat.lastHitFlow;
  el('hitFlow').textContent=f?f.sh+(f.sp?':'+f.sp[0]:'')+' → '+f.dh+(f.dp?':'+f.dp:'')+' · '+f.pr.toUpperCase()+' · '+hitDate(f.ts):'No sample available.';
  el('hitMessage').textContent='';
  el('resetHits').onclick=()=>resetHits(uid,revision);
  el('hitHistory').hidden=rule.action!=='block';
  el('hitHistory').onclick=()=>{
    el('hitDialog').close();
    clearDrops();
    el('dropSearch').value='#'+uid+' ·';
  };
  el('hitDialog').showModal();
}
el('closeHits').onclick=()=>el('hitDialog').close();
el('resetAllHits').onclick=()=>resetHits('all',ruleState().revision);
async function resetHits(uid,revision) {
  const all=uid==='all',message=el(all?'ruleResult':'hitMessage');
  if (!confirm('Reset packet counts and saved samples for '+(all?'all custom rules':'rule #'+uid)+'?')) return;
  const button=el(all?'resetAllHits':'resetHits');
  button.disabled=true;
  try {
    const res=await api('/v1/policy/rules/reset',{uid,revision});
    if (res.status===401) return session(false);
    if (!res.ok) throw Error();
    if (!all) el('hitDialog').close();
    await refresh();
    if (all) message.textContent='Custom rule statistics reset.';
  } catch { message.textContent='Could not confirm reset. Refresh and check the current rules.'; }
  finally { button.disabled=false; }
}
function renderRules() {
  const table=el('ruleRows');
  el('statsTime').textContent=data.ruleStats?'Packet counts checked '+hitDate(data.ruleStats.checkedAt):
    ruleState().items.length?'Waiting for rule statistics':'No custom rules';
  el('resetAllHits').disabled=!data.ruleStats||!ruleState().items.length||ruleSaving;
  table.replaceChildren();
  const {items,revision}=ruleState();
  const scopes=ruleScopes();
  if (selectedRevision!==revision) {
    selectedRules.clear();
    selectedRevision=revision;
  }
  const select=el('traceMac'),prior=select.value;
  const clients=new Map([...scopes].filter(([id])=>!id.startsWith('tag:')));
  for (const d of data.offlineDevices||[]) if (!clients.has(d.mac)) clients.set(d.mac,d.name+' · '+d.mac);
  for (const mac of [...(data.quarantined||[]),...(data.auto?.pending||[]),...(data.blocks||[])])
    if (!clients.has(mac)) clients.set(mac,mac);
  clients.set('firewall','Firewall · Inbound IPv6 Geo-Blocking');
  select.replaceChildren(...[...clients].map(([id,name])=>new Option(name,id)));
  if (clients.has(prior)) select.value=prior;
  if (prior!==select.value) clearTrace();
  el('traceRun').disabled=!data.blocks||!clients.size;
  scopes.set('firewall',firewallLabel);
  const nets=ruleNetworks(),picker=el('traceNetwork'),prev=picker.value;
  picker.replaceChildren(new Option('Main LAN / router input',''),...nets.map(([id,name])=>new Option(name,id)));
  if (nets.some(([id])=>id===prev)) picker.value=prev;
  if (prev!==picker.value) clearTrace();
  el('traceNetworkLabel').hidden=!nets.length;
  for (const [id,name] of nets) scopes.set(id,name);
  const search=el('ruleSearch').value.trim().toLowerCase(),filter=el('ruleFilter').value;
  visibleRules=[];
  el('newRule').disabled=!data.blocks||!scopes.size||ruleSaving||items.length>=128;
  if (!items.length) {
    row('ruleRows',[!data.blocks?'Device controls unavailable.':!scopes.size?
      'Connect a LAN device or create a group first.':'No live custom rules.']).cells[0].colSpan=6;
  }
  for (const {uid,...value} of items) {
    const {action,scope,type,target,port,protocol,disabled}=value;
    const group=scope.startsWith('tag:');
    const missing=group&&!scopes.has(scope);
    const mapping=type==='domain'?data.policies.addresses?.[target]:null;
    const proto=protocol==='any'?(port?'TCP + UDP':'All protocols'):protocol.toUpperCase();
    let status=disabled?'Disabled':missing?'Group deleted':
      group&&!groupState().items.find(g=>'tag:'+g.uid===scope)?.members.length?'Empty group':'Active';
    if (!disabled&&inactiveRule(uid)) status=inactiveRule(uid);
    if (status==='Active' && type==='domain') {
      const fresh=(!mapping?.stale && mapping?.ips?.length)||(!mapping?.stale6 && mapping?.ips6?.length);
      const saved=(mapping?.stale && mapping?.ips?.length)||(mapping?.stale6 && mapping?.ips6?.length);
      if (!fresh) status=saved&&action==='block'?'Using saved IPs':'Awaiting DNS';
      else if (saved) status='Partial DNS';
    }
    if (status==='Active'&&data.policies?.geoContext?.pending?.[uid]) status='Missing reservation';
    const match=data.appMatches?.[uid];
    if (status==='Active' && match) {
      if (!match.addresses) status='Awaiting DNS';
      else if (!match.resolved) status='Using saved IPs';
      else if (match.resolved<match.total) status='Partial DNS';
    }
    const label=type==='app'?data.catalog.apps.find(a=>a.id===target)?.name:
      type==='category'?data.catalog.categories[target]:type==='country'?data.catalog.countries[target]:
      type==='region'?data.catalog.regions[target]:target;
    if (filter==='disabled'?!disabled:filter!=='all'&&filter!==action) continue;
    const geographic=type==='country'||type==='region';
    const way=geographic?directionName[geoWay(value)]:'';
    if (![uid,'#'+uid,way,action,scope,scopes.get(scope),type,target,label,status,proto,port,...(mapping?.ips||[]),...(mapping?.ips6||[])].join(' ').toLowerCase().includes(search)) continue;
    visibleRules.push(uid);
    const tr=row('ruleRows',[action==='block'?'Block':'Allow',scopes.get(scope)||scope,label||'All destinations',status]);
    if (match) adLabel(tr.cells[3],match.resolved+'/'+match.total+' hosts · '+(match.v4??match.addresses)+' IPv4 · '+(match.v6??0)+' IPv6');
    if (value.schedule||value.expiresAt) adLabel(tr.cells[3],ruleTimingText(value));
    if (!disabled && !inactiveRule(uid) && action==='block' && (match?.pending6 || type==='domain' && !mapping?.ips6?.length && mapping?.stale6!==false))
      adLabel(tr.cells[3],'IPv6 restricted pending DNS');
    if (geographic) adLabel(tr.cells[2],way+' · '+(type==='region'?'Region':'Country · '+target));
    if (type==='category'||type==='app') adLabel(tr.cells[2],type==='category'?'Category':'Application');
    adLabel(tr.cells[2],proto+(port?' · '+port:''));
    if (mapping) for (const [family,ips,stale] of [['IPv4',mapping.ips,mapping.stale],['IPv6',mapping.ips6,mapping.stale6]]) {
      if (ips?.length) adLabel(tr.cells[2],family+(stale?(action==='block'?' (saved)':' (inactive)'):'')+' · '+ips.join(', '));
    }
    adLabel(tr.cells[0],'#'+uid);
    hitBadge(tr.cells[3],uid);
    const check=document.createElement('input');
    check.type='checkbox';
    check.setAttribute('aria-label','Select rule '+uid);
    check.checked=selectedRules.has(uid);
    check.onchange=()=>{
      if (check.checked) selectedRules.add(uid); else selectedRules.delete(uid);
      selectionStatus();
    };
    tr.insertCell(0).append(check);
    const buttons=tr.insertCell();
    const button=(label,fn)=>{
      const b=document.createElement('button');
      b.textContent=label;
      b.disabled=ruleSaving;
      b.onclick=fn;
      buttons.append(b);
    };
    button('Edit',()=>openRule(uid,value));
    if (!missing) button(disabled?'Enable':'Disable',()=>saveRule({uid,revision,value:{...value,disabled:!disabled}}));
    button('Delete',()=>{
      if (confirm('Delete this '+action+' rule?')) saveRule({uid,revision,value:null});
    });
  }
  if (items.length&&!visibleRules.length) row('ruleRows',['No rules match.']).cells[0].colSpan=6;
  for (const uid of selectedRules) if (!visibleRules.includes(uid)) selectedRules.delete(uid);
  selectionStatus();
}
function describeCatalog() {
  const id=el('catalogTarget').value;
  const type=el('ruleType').value;
  if (type==='country'||type==='region') {
    const members=type==='region'?Object.keys(data.catalog.countries).filter(k=>data.catalog.membership[k]===id)
      .map(k=>data.catalog.countries[k]).sort().join(', ')+'. ':'';
    el('catalogHelp').textContent=members+geoRelease()+unmapped(id)+'. '+geoHelp(el('ruleScope').value,el('ruleDirection').value)+' VPNs and shared hosting can affect results.';
    return;
  }
  const names=data.catalog.apps.filter(a=>el('ruleType').value==='category'?a.category===id:a.id===id);
  el('catalogHelp').textContent=names.map(a=>a.name).join(', ')+
    '. Blocks resolved public IPv4 and IPv6 addresses across all ports. An unresolved AAAA lookup can temporarily restrict IPv6. Shared hosting can affect other services. Some app traffic may still work.';
}
el('catalogTarget').onchange=describeCatalog;
el('ruleDirection').onchange=el('ruleScope').onchange=()=>{if (!el('ruleDirectionLabel').hidden) describeCatalog();};
function ruleFields(selected) {
  const type=el('ruleType').value;
  const target=el('ruleTarget');
  el('ruleDirectionLabel').hidden=type!=='country'&&type!=='region';
  const preset=['app','category','country','region'].includes(type);
  el('targetLabel').hidden=target.disabled=preset||type==='port';
  target.required=!target.disabled;
  el('catalogLabel').hidden=el('catalogHelp').hidden=!preset;
  const list=el('catalogTarget');
  list.disabled=!preset;
  list.required=preset;
  for (const field of ['ruleAction','rulePort','ruleProtocol']) el(field).disabled=preset;
  if (preset) {
    el('ruleAction').value='block';
    el('ruleProtocol').value='any';
    el('rulePort').value='';
    el('catalogType').textContent=type==='app'?'Application':'Category';
    list.replaceChildren();
    if (type==='country'||type==='region') {
      const country=type==='country';
      el('catalogType').textContent=country?'Country or territory':'Region';
      const choices=country?data.catalog.countries:data.catalog.regions;
      for (const [key,name] of Object.entries(choices).sort((a,b)=>a[1].localeCompare(b[1])))
        list.add(new Option(country?name+' ('+key+')':name,key));
    } else for (const [key,name] of Object.entries(data.catalog.categories)) {
      const apps=data.catalog.apps.filter(a=>a.category===key);
      if (type==='category') list.add(new Option(name+' ('+apps.length+')',key));
      else {
        const group=document.createElement('optgroup');
        group.label=name;
        for (const app of apps) group.append(new Option(app.name,app.id));
        list.append(group);
      }
    }
    if (selected) list.value=selected;
    describeCatalog();
    target.value='';
  }
  target.placeholder=type==='ip'?'192.0.2.1 or 2001:db8::/48':'www.example.com';
  el('rulePort').required=type==='port';
  el('domainHelp').hidden=type!=='domain';
}
function openRule(uid=null,value={type:'domain',action:'block',protocol:'any'}) {
  ruleEdit={uid,revision:ruleState().revision};
  el('ruleHeading').textContent=uid?'Edit rule':'New rule';
  el('ruleError').textContent='';
  const options=policyScopes();
  if (value.scope&&!options.has(value.scope)&&!value.scope.startsWith('tag:')) options.set(value.scope,value.scope);
  const select=el('ruleScope');
  select.replaceChildren(new Option('Choose a scope',''));
  for (const [key,name] of options) select.add(new Option(name,key));
  select.value=value.scope||'';
  for (const id of ['Type','Action','Target','Protocol','Port']) el('rule'+id).value=value[id.toLowerCase()]||'';
  el('ruleEnabled').checked=!value.disabled;
  el('ruleDirection').value=geoWay(value);
  el('ruleTiming').open=!!(value.schedule||value.expiresAt);
  fillZones(el('ruleZone'),value.schedule?.zone);
  el('ruleWindows').replaceChildren();
  el('addRuleWindow').disabled=false;
  for (const w of value.schedule?.windows||[]) addWindow(w,el('ruleWindows'));
  const date=value.expiresAt?new Date(value.expiresAt):null;
  el('ruleLocalZone').textContent='('+Intl.DateTimeFormat().resolvedOptions().timeZone+')';
  el('ruleExpires').value=date?new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16):'';
  ruleFields(value.target);
  ruleDialog.showModal();
}
el('addRuleWindow').onclick=()=>addWindow(undefined,el('ruleWindows'));
el('newRule').onclick=()=>openRule();
el('cancelRule').onclick=()=>ruleDialog.close();
el('ruleType').onchange=()=>ruleFields();
el('ruleForm').onsubmit=e=>{
  e.preventDefault();
  const type=el('ruleType').value;
  const value={type,scope:el('ruleScope').value,action:el('ruleAction').value,
    target:['app','category','country','region'].includes(type)?el('catalogTarget').value:type==='port'?'':el('ruleTarget').value.trim().toLowerCase().replace(/\.$/,''),
    protocol:el('ruleProtocol').value,port:el('rulePort').value.trim(),disabled:!el('ruleEnabled').checked};
  if (type==='country'||type==='region') value.direction=el('ruleDirection').value;
  const windows=readWindows(el('ruleWindows'));
  if (windows.some(w=>!w.days.length||w.start===w.end)) {
    el('ruleTiming').open=true;
    el('ruleError').textContent='Choose start days and two different times per window.';
    return;
  }
  if (windows.length) value.schedule={zone:el('ruleZone').value,windows};
  if (el('ruleExpires').value) value.expiresAt=new Date(el('ruleExpires').value).getTime();
  saveRule({...ruleEdit,value},true);
};
async function saveRule(edit,modal=false,geo=false) {
  if (ruleSaving) return;
  ruleSaving=true;
  ruleDialog.inert=true;
  if (geo) renderGeo();
  const result=el(geo?'geoResult':modal?'ruleError':'ruleResult');
  result.textContent='';
  try {
    const res=await api('/v1/policy/rules',edit);
    if (res.status===401) return session(false);
    if (res.status===409) {
      ruleDialog.close();
      if (geo) resetGeo();
      el(geo?'geoResult':'ruleResult').textContent='Rules changed. Check the current list before editing.';
    } else if (!res.ok) {
      result.textContent=res.status===400?'Check the scope, destination, ports, schedule and rule limits.':'Could not apply the change. Check the policy service.';
      return;
    } else {
      ruleDialog.close();
      clearTrace();
      if (geo) {
        resetGeo();
        result.textContent='Geographic rules updated.';
      } else el('ruleResult').textContent=edit.uids?'Updated '+edit.uids.length+' rules.':edit.value?'Rule saved.':'Rule deleted.';
    }
  } catch { result.textContent='Could not verify the change. Refresh the list.'; }
  finally {
    ruleSaving=false;
    ruleDialog.inert=false;
    if (data) await refresh();
  }
}
function draft(d) {
  try {
    const list = JSON.parse(el('draft').value);
    list.push({type:'mac',target:d.mac,action:'block'});
    el('draft').value = JSON.stringify(list,null,2);
    el('draft').oninput();
    el('editor').open = true;
    location.hash = '/rules';
  } catch { alert('Fix the JSON array in your draft first.'); }
}
el('draft').oninput = () => { el('download').disabled = true; el('output').textContent = ''; };
el('preview').onclick = async () => {
  const text = el('draft').value;
  let list;
  try { list = JSON.parse(text); } catch { el('output').textContent = 'Invalid JSON'; return; }
  const res = await api('/v1/policy/preview',list).catch(()=>null);
  if (res?.status===401) return session(false);
  const plan = await res?.json().catch(()=>null);
  if (text !== el('draft').value || el('dashboard').hidden) return;
  el('output').textContent = plan?.input || plan?.error || 'Unable to check this draft.';
  el('download').disabled = !plan?.input;
};
el('download').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([el('draft').value], {type:'application/json'}));
  a.download = 'policies.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
el('search').oninput = () => { devicePage = 0; if (data) devices(); };
el('refresh').onclick = refresh;
function refreshIcon(button) {
  button.classList.add('inlineRefresh');
  button.setAttribute('aria-label','Refresh');
  button.title='Refresh';
  button.replaceChildren(el('refresh').querySelector('svg').cloneNode(true));
}
for (const b of document.querySelectorAll('.bar button')) if (b.textContent==='Refresh') refreshIcon(b);
el('dashboardRefresh').onclick = refresh;
for (const event of ['keydown','pointerdown']) document.addEventListener(event,()=>{
  if (!el('dashboard').hidden && Date.now()-lastActivity > 60000) {
    lastActivity = Date.now();
    api('/v1/session/keepalive',{}).then(r=>{if(r.status===401) session(false);}).catch(()=>{});
  }
});
refresh();
setInterval(()=>{ if (!el('dashboard').hidden) refresh(); },15000);

let qualityDirty = false, qualitySeq = 0;
function clearQuality() {
  for (const id of ['lossChart','latencyChart','dnsChart']) el(id).width=1;
  qualitySeq++;
  qualityDirty = false;
  el('qualitySettings').reset();
  el('qualityNow').disabled = true;
  el('qualitySave').disabled = true;
  el('qualityHistory').hidden = el('qualityStop').hidden = true;
  el('qualityTimelineBar').replaceChildren();
  el('qualityTimelineLabels').replaceChildren();
  el('qualityTimelineTip').hidden=true;
  el('qualityTimelineLatency').textContent = '—';
  el('qualityPingAvg').textContent = '—';
  el('qualityPingMin').textContent = '—';
  el('qualityPingAvgBox').textContent = '—';
  el('qualityPingMax').textContent = '—';
  el('qualityPingBars').replaceChildren();
  el('qualityPingStart').textContent = '';
  el('qualityLatestEvent').replaceChildren();
  el('qualityEventsDetails').hidden = true;
  el('qualitySettingsError').textContent = '';
  for (const id of ['qualityState','qualityInfo','qualityEvents','qualityStats','eventSummary']) el(id).replaceChildren();
}
function plot(id,samples,field,top,color,now) {
  const canvas = el(id);
  const width = Math.max(240,canvas.clientWidth);
  canvas.width = width*2;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.scale(2,2);
  ctx.fillStyle = '#2a374b';
  for (let i=1;i<8;i++) ctx.fillRect(width*i/8,0,1,80);
  // Draw individual readings so paused periods and errors remain blank.
  ctx.fillStyle = color;
  for (const s of samples) {
    if (!Number.isFinite(s[field])) continue;
    const x = Math.min(width-3,(1-(now-s.at)/86400000)*width);
    const h = 2+76*s[field]/top;
    ctx.fillRect(x,80-h,3,h);
  }
}
function qualityPath() {
  const name = el('uplink').value;
  return '/v1/quality'+(name ? '/interface/'+encodeURIComponent(name) : '');
}
el('uplink').onchange = ()=>{
  clearQuality();
  el('qualityInfo').textContent = 'Loading settings…';
  refreshQuality();
};
el('qualitySettingsToggle').onclick = ()=>{
  el('qualitySettingsError').textContent = '';
  if (!el('qualitySettingsDialog').open) el('qualitySettingsDialog').showModal();
};
function renderQualityLatestEvent(issue, time) {
  const box = el('qualityLatestEvent');
  box.replaceChildren();
  if (!issue) {
    const empty = document.createElement('p');
    empty.className = 'qualityEmptyEvent';
    empty.textContent = 'No recent events.';
    box.append(empty);
    return;
  }
  const s = issue.sample;
  let tone = 'warn';
  if (s.error || s.routeError || s.loss >= 20 || s.latency >= 125) tone = 'bad';
  let title = 'Latency warning';
  if (s.error) title = 'Ping probe failed';
  else if (s.routeError) title = 'Route unavailable';
  else if (s.loss >= 20) title = 'Packet loss detected';
  else if (s.latency >= 100) title = 'High latency detected';
  else if (s.loss > 0) title = 'Packet loss detected';
  else if (s.dnsError || s.dnsFailures) title = 'DNS probe issue';
  const dot = document.createElement('span');
  dot.className = 'qualityEventDot ' + tone;
  dot.setAttribute('aria-hidden', 'true');
  const text = document.createElement('div');
  text.className = 'qualityLatestEventText';
  const strong = document.createElement('strong');
  strong.textContent = title;
  const small = document.createElement('small');
  small.textContent = time(s.at) + (Number.isFinite(s.latency) ? ' · ' + s.latency + ' ms' : '') + (s.loss ? ' · ' + s.loss + '% loss' : '');
  text.append(strong, small);
  box.append(dot, text);
}
async function refreshQuality() {
  const seq = ++qualitySeq;
  const res = await api(qualityPath()).catch(()=>null);
  const info = await res?.json().catch(()=>null);
  if (seq !== qualitySeq || el('dashboard').hidden) return;
  if (res?.status===401) return session(false);
  if (!res?.ok || !info) {
    clearQuality();
    el('qualityInfo').textContent = 'Monitor unavailable. Retrying automatically.';
    return;
  }
  const {config,online,samples} = info;
  if (!qualityDirty) {
    el('pingTarget').value = config.target;
    el('pingInterval').value = config.minutes;
  }
  el('qualityNow').disabled = !online || info.pending;
  el('qualitySave').disabled = false;
  el('qualitySave').textContent = config.enabled ? 'Save settings' : 'Enable monitoring';
  el('qualityStop').hidden = !config.enabled;
  el('qualityState').textContent = !online ? 'Worker unavailable' : config.enabled ? 'Monitoring' : 'Paused';
  el('qualityInfo').textContent = info.pending ? 'Ubuntu is testing ping and DNS…' :
    'Ubuntu sends 10 pings and 5 DNS queries for github.com per check.'+
    (config.enabled ? ' Every '+config.minutes+' min via '+config.target+'.' : ' Test now runs once.');
  const nowMs = Number.isFinite(info.now) ? info.now : Date.now();
  renderPerformance(samples,nowMs,'qualityTimeline');
  el('qualityHistory').hidden = !samples.length;
  if (!samples.length) {
    el('qualityTimelineLatency').textContent = '—';
    const box = el('qualityLatestEvent');
    box.replaceChildren();
    const empty = document.createElement('p');
    empty.className = 'qualityEmptyEvent';
    empty.textContent = 'No recent events.';
    box.append(empty);
    el('qualityEventsDetails').hidden = true;
    return;
  }
  const last = samples.at(-1);
  const time = at=>new Date(at).toLocaleString();
  const latestValid = [...samples].reverse().find(s=>Number.isFinite(s.latency));
  el('qualityTimelineLatency').textContent = latestValid ? Number(latestValid.latency).toFixed(1) : '—';
  el('qualityStats').textContent = config.target+' · '+time(last.at)+' · '+(last.error ?
    'Probe failed. Check the monitor service log.' :
    (last.latency === null ? 'No replies' : last.latency+' ms median · '+last.variation+' ms deviation')+
    ' · '+last.loss+'% loss');
  if (last.routeError) el('qualityStats').textContent = time(last.at)+' · No verified route to '+config.target+' via this interface. Test skipped.';
  if (last.dnsError) el('qualityStats').textContent += ' · DNS probe unavailable';
  if (last.dnsFailures !== undefined) el('qualityStats').textContent += ' · DNS '+
    (last.dnsMs === null ? 'failed' : last.dnsMs+' ms')+' ('+(5-last.dnsFailures)+'/5 replies)';
  const dnsTop = Math.max(10,Math.ceil(Math.max(...samples.map(s=>s.dnsMs || 0))/10)*10);
  el('dnsScale').textContent = '0–'+dnsTop+' ms';
  plot('dnsChart',samples,'dnsMs',dnsTop,'#8b7cf6',info.now);
  const top = Math.max(10,Math.ceil(Math.max(...samples.map(s=>s.latency || 0))/10)*10);
  el('latencyScale').textContent = '0–'+top+' ms';
  plot('latencyChart',samples,'latency',top,'#2f9cff',info.now);
  plot('lossChart',samples,'loss',100,'#ff6b6b',info.now);
  const validLatencies = samples.map(s=>Number.isFinite(s.latency) ? Number(s.latency) : null).filter(v=>v !== null);
  const recent = validLatencies.slice(-5);
  if (recent.length) {
    const min = Math.min(...recent), max = Math.max(...recent);
    const avg = recent.reduce((total, value) => total + value, 0) / recent.length;
    el('qualityPingAvg').textContent = avg.toFixed(1);
    el('qualityPingMin').textContent = min.toFixed(1)+' ms';
    el('qualityPingAvgBox').textContent = avg.toFixed(1)+' ms';
    el('qualityPingMax').textContent = max.toFixed(1)+' ms';
  } else {
    el('qualityPingAvg').textContent = '—';
    el('qualityPingMin').textContent = '—';
    el('qualityPingAvgBox').textContent = '—';
    el('qualityPingMax').textContent = '—';
  }
  const bars = el('qualityPingBars');
  bars.replaceChildren();
  const recentSamples = samples.slice(-12);
  const maxBar = Math.max(100, ...recentSamples.map(s=>Number.isFinite(s.latency) ? s.latency : 0));
  for (const s of recentSamples) {
    const latency = Number.isFinite(s.latency) ? s.latency : null;
    const bar = document.createElement('span');
    let kind = 'good';
    if (latency === null || s.error) kind = 'empty';
    else if (s.routeError || s.loss >= 20 || latency >= 125) kind = 'bad';
    else if (s.loss > 0 || latency >= 75) kind = 'warn';
    bar.className = 'qualityBar ' + kind;
    bar.style.height = (latency === null ? 8 : Math.max(8, Math.min(100, 100*latency/maxBar))) + '%';
    const label = new Date(s.at).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'});
    bar.title = label + ' · ' + (latency === null ? 'No reply' : latency + ' ms') + (s.loss ? ' · ' + s.loss + '% loss' : '');
    bar.setAttribute('aria-label', bar.title);
    bars.append(bar);
  }
  el('qualityPingStart').textContent = recentSamples.length ?
    new Date(recentSamples[0].at).toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'}) : '';
  const events = el('qualityEvents');
  events.replaceChildren();
  let latestIssue = null;
  for (const s of [...samples].reverse()) {
    const issues = [];
    if (s.routeError) issues.push('Route unavailable · skipped');
    if (s.error) issues.push('Ping probe failed');
    if (s.dnsError) issues.push('DNS probe unavailable');
    if (s.dnsFailures) issues.push(s.dnsFailures+'/5 DNS queries failed');
    if (s.loss > 0) issues.push(s.loss+'% loss');
    if (s.latency >= 100) issues.push('High latency ('+s.latency+' ms)');
    if (!issues.length) continue;
    const li = document.createElement('li');
    li.textContent = time(s.at)+' · '+issues.join(' · ');
    events.append(li);
    if (!latestIssue) latestIssue = {sample:s, issues};
  }
  el('qualityEventsDetails').hidden = !events.children.length;
  el('eventSummary').textContent = 'Quality events ('+events.children.length+')';
  renderQualityLatestEvent(latestIssue, time);
}
el('qualityNow').onclick = async ()=>{
  const seq = ++qualitySeq;
  el('qualityNow').disabled = true;
  el('qualitySettingsError').textContent = '';
  const res = await api(qualityPath()+'/run',{target:el('pingTarget').value}).catch(()=>null);
  if (seq!==qualitySeq || el('dashboard').hidden) return;
  if (res?.status===401) return session(false);
  if (!res?.ok) {
    const message = res?.status===409 ? 'Wait for the current test or save the new target first.' : 'Monitor unavailable.';
    el('qualitySettingsError').textContent = message;
    el('qualityInfo').textContent = message;
    el('qualityNow').disabled = false;
    return;
  }
  refreshQuality();
};
el('qualitySettings').onchange = ()=>{
  qualityDirty = true;
  el('qualitySettingsError').textContent = '';
};
async function setQuality(enabled) {
  const seq = ++qualitySeq;
  el('qualitySave').disabled = true;
  el('qualitySettingsError').textContent = '';
  const res = await api(qualityPath(),{enabled,target:el('pingTarget').value,
    minutes:Number(el('pingInterval').value)}).catch(()=>null);
  if (seq !== qualitySeq || el('dashboard').hidden) return;
  if (res?.status===401) return session(false);
  if (!res?.ok) {
    const message = 'Could not save monitoring settings.';
    el('qualitySettingsError').textContent = message;
    el('qualityInfo').textContent = message;
    el('qualitySave').disabled = false;
    return;
  }
  qualityDirty = false;
  if (el('qualitySettingsDialog').open) el('qualitySettingsDialog').close();
  refreshQuality();
}
el('qualitySettings').onsubmit = e=>{ e.preventDefault(); setQuality(true); };
el('qualityStop').onclick = ()=>setQuality(false);

let speedSeq = 0, speedTimer;
function clearSpeed() {
  speedSeq++;
  clearTimeout(speedTimer);
  el('speedMetrics').hidden = el('speedHistory').hidden = el('runSpeed').disabled = true;
  el('speedHistory').open = false;
  for (const id of ['speedRows','speedStatus','speedDown','speedUp','speedLatency']) el(id).replaceChildren();
}
async function refreshSpeed(run = false) {
  const seq = ++speedSeq;
  clearTimeout(speedTimer);
  const button = el('runSpeed'), status = el('speedStatus');
  if (run) {
    button.disabled = true;
    status.textContent = 'Requesting test…';
    const start = await api('/v1/speed',{run:true}).catch(()=>null);
    if (seq !== speedSeq) return;
    if (start?.status === 401) return session(false);
    if (start?.status === 429) {
      status.textContent = 'Daily limit reached. Try again later.';
      return;
    }
    if (start?.status === 409) {
      status.textContent = 'Another speed test is active. Wait for it to finish.';
      return;
    }
    if (!start?.ok) {
      status.textContent = 'Could not start a test. Check the speed worker.';
      return;
    }
  }
  const response = await api('/v1/speed').catch(()=>null);
  const info = await response?.json().catch(()=>null);
  if (seq !== speedSeq || el('dashboard').hidden) return;
  if (response?.status === 401) return session(false);
  if (!response?.ok || !info) {
    clearSpeed();
    status.textContent = 'Speed tests unavailable. Retrying automatically.';
    return;
  }
  const {results,stage,online} = info;
  button.disabled = !online || !!stage;
  button.textContent = stage ? 'Testing…' : 'Run speed test';
  const latest = results.find(r=>r.success);
  el('speedMetrics').hidden = !latest;
  if (latest) {
    el('speedDown').textContent = latest.result.download;
    el('speedUp').textContent = latest.result.upload;
    el('speedLatency').textContent = latest.result.latency;
  }
  const date = r=>new Date(r.timestamp*1000).toLocaleString();
  const previous = latest ? 'Last successful test '+date(latest) : '';
  status.textContent = [!online ? 'Speed worker unavailable' : stage ? stage+'…' :
    results[0]?.err || '',previous].filter(Boolean).join(' · ') || 'Ready for the first test.';
  el('speedRows').replaceChildren();
  el('speedHistory').hidden = !results.length;
  for (const r of results) {
    const v = r.result;
    row('speedRows',[date(r),r.success ? v.download : 'Failed',v?.upload,v?.latency]);
  }
  if (stage) speedTimer = setTimeout(()=>refreshSpeed(),1500);
}
el('runSpeed').onclick = ()=>refreshSpeed(true);

let lanSeq = 0, lanTimer;
function clearLan() {
  lanSeq++;
  clearTimeout(lanTimer);
  el('lanMetrics').hidden = el('runLan').disabled = true;
  el('lanPeer').value = '';
  for (const id of ['lanStatus','lanLast','lanDown','lanUp','lanLatency','lanLoss']) el(id).replaceChildren();
}
async function refreshLan(create=false) {
  const seq = ++lanSeq;
  clearTimeout(lanTimer);
  const status = el('lanStatus');
  if (create) {
    el('runLan').disabled = true;
    const response = await api('/v1/lan-test',{run:true,peer:el('lanPeer').value.trim()}).catch(()=>null);
    if (seq!==lanSeq) return;
    if (response?.status===401) return session(false);
    if (!response?.ok) {
      el('runLan').disabled = false;
      status.textContent = response?.status===400 ? 'Enter another private IPv4 address on this subnet.' :
        response?.status===409 ? 'Another test is running.' : 'Check the speed worker.';
      return;
    }
  }
  const res = await api('/v1/lan-test').catch(()=>null);
  const info = await res?.json().catch(()=>null);
  if (seq!==lanSeq || el('dashboard').hidden) return;
  if (res?.status===401) return session(false);
  if (!info || !res.ok) {
    clearLan();
    status.textContent = 'LAN test unavailable.';
    return;
  }
  const {nic,pending,last,error} = info;
  el('runLan').disabled = pending || !nic;
  el('lanPeer').disabled = pending || !nic;
  status.textContent = error || (pending ? 'Ubuntu is testing the LAN…' : !nic ?
    'Requires a private LAN or a single private unassigned interface.' : 'Ready on '+nic.name+' · '+nic.cidr);
  el('lanMetrics').hidden = !last;
  el('lanLast').textContent = last ? 'Ubuntu to '+last.peer+' · '+new Date(last.at).toLocaleString() : '';
  if (last) {
    el('lanDown').textContent = last.download;
    el('lanUp').textContent = last.upload;
    el('lanLatency').textContent = last.latency ?? '—';
    el('lanLoss').textContent = last.loss ?? '—';
  }
  if (pending) lanTimer = setTimeout(()=>refreshLan(),1500);
}
el('runLan').onclick = ()=>refreshLan(true);

let dashboardOverviewSeq = 0;
function setDashboardGauge(id, label, value) {
  const ring = el(id), out = el(label);
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  ring.style.setProperty('--pct', String(pct));
  out.textContent = Number.isFinite(value) ? Math.round(pct) + '%' : '—';
}
function dashboardHourLabel(ms) {
  const date = new Date(ms);
  let hour = date.getHours();
  const suffix = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12 || 12;
  return hour + ' ' + suffix;
}
function renderPerformance(samples,nowMs,prefix='dashboardPerf') {
  const bar=el(prefix+'Bar'), labels=el(prefix+'Labels'), tip=el(prefix+'Tip');
  tip.hidden=true;
  function show(piece,text) {
    tip.textContent=text;
    tip.hidden=false;
    const wrap=bar.parentElement.getBoundingClientRect(), rect=piece.getBoundingClientRect();
    const half=tip.getBoundingClientRect().width/2;
    const center=rect.left+rect.width/2-wrap.left;
    tip.style.left=100*Math.max(half+2,Math.min(wrap.width-half-2,center))/wrap.width+'%';
  }
  const hours = 12, start = nowMs - hours * 3600000;
  const segments = Array.from({length:hours}, (_, i) => ({
    start: start + i * 3600000,
    end: start + (i + 1) * 3600000,
    latencies: [],
    losses: [],
    error: false,
  }));
  for (const sample of samples || []) {
    const at = Number(sample?.at);
    if (!Number.isFinite(at)) continue;
    let index = Math.floor((at - start) / 3600000);
    if (index < 0) index = 0;
    if (index >= hours) index = hours - 1;
    if (at < start || at > nowMs) continue;
    const segment = segments[index];
    if (sample.error || sample.routeError) segment.error = true;
    if (Number.isFinite(sample.latency)) segment.latencies.push(Number(sample.latency));
    if (Number.isFinite(sample.loss)) segment.losses.push(Number(sample.loss));
  }
  bar.replaceChildren();
  labels.replaceChildren();
  for (const segment of segments) {
    const maxLatency = segment.latencies.length ? Math.max(...segment.latencies) : null;
    const maxLoss = segment.losses.length ? Math.max(...segment.losses) : 0;
    const averageLatency = segment.latencies.length
      ? segment.latencies.reduce((total, value) => total + value, 0) / segment.latencies.length
      : null;
    const sampleCount = segment.latencies.length;
    let kind = 'empty';
    if (segment.error || maxLoss >= 20) kind = 'bad';
    else if (maxLoss > 0 || (maxLatency !== null && maxLatency >= 125)) kind = 'warn';
    else if (maxLatency !== null) kind = maxLatency >= 75 ? 'ok' : 'good';
    const piece = document.createElement('button');
    piece.type = 'button';
    piece.className = 'timelineSegment tl-' + kind;
    const title = dashboardHourLabel(segment.start) + '–' + dashboardHourLabel(segment.end) + ' · ' +
      (averageLatency === null ? 'No ping samples' : 'Avg ping ' + averageLatency.toFixed(1) + ' ms') +
      (sampleCount ? ' · ' + sampleCount + (sampleCount === 1 ? ' sample' : ' samples') : '') +
      (maxLoss > 0 ? ' · ' + maxLoss + '% loss' : '') +
      (segment.error ? ' · probe issue' : '');
    piece.setAttribute('aria-label', title);
    for (const event of ['pointerenter','focus','click']) piece.addEventListener(event,()=>show(piece,title));
    for (const event of ['pointerleave','blur']) piece.addEventListener(event,()=>{tip.hidden=true;});
    bar.append(piece);
    const label = document.createElement('span');
    label.textContent = dashboardHourLabel(segment.start);
    labels.append(label);
  }
  const now = document.createElement('span');
  now.textContent = 'Now';
  labels.append(now);
}
async function refreshDashboardOverview() {
  const seq = ++dashboardOverviewSeq;
  const [resourcesRes, qualityRes] = await Promise.all([
    api('/v1/system/resources').catch(() => null),
    api('/v1/quality').catch(() => null),
  ]);
  if (seq !== dashboardOverviewSeq || el('dashboard').hidden) return;
  if (resourcesRes?.status === 401 || qualityRes?.status === 401) return session(false);
  const r=resourcesRes?.ok ? await resourcesRes.json().catch(()=>null) : null;
  if (seq!==dashboardOverviewSeq) return;
  const memory=r?.memoryTotal>0 ? 100*(1-r.memoryFree/r.memoryTotal) : null;
  const load=r?.cpuCoreCount>0 ? 100*r.load[0]/r.cpuCoreCount : null;
  setDashboardGauge('gaugeCpu','dashboardCpu',r?.cpuUsagePercent);
  setDashboardGauge('gaugeMem','dashboardMem',memory);
  setDashboardGauge('gaugeLoad','dashboardLoad',load);
  try {
    if (qualityRes?.ok) {
      const q = await qualityRes.json();
      if (seq!==dashboardOverviewSeq) return;
      const samples = Array.isArray(q.samples) ? q.samples : [];
      const nowMs = Number.isFinite(q.now) ? q.now : Date.now();
      const last = samples.at(-1);
      renderPerformance(samples, nowMs);
      if (!last || !q.config?.enabled) {
        el('dashboardLatency').textContent = '—';
        el('dashboardPerfStatus').textContent = q.config?.enabled
          ? 'Waiting for the next ping sample…'
          : 'Quality monitoring is off. Open Test Options to enable it.';
        return;
      }
      const loss = Number(last.loss || 0);
      el('dashboardLatency').textContent = Number.isFinite(last.latency) ? last.latency.toFixed(1) : '—';
      const detail = !q.online ? 'Monitor offline' : last.error || last.routeError ? 'Probe issue'
        : loss > 0 ? loss + '% packet loss' : 'Latest probe';
      el('dashboardPerfStatus').textContent = detail + ' · ' +
        new Date(last.at).toLocaleTimeString() + ' · ' + (q.config?.target || '1.1.1.1');
    } else {
      renderPerformance([], Date.now());
      el('dashboardLatency').textContent = '—';
      el('dashboardPerfStatus').textContent = 'Ping data unavailable.';
    }
  } catch (_) {}
}

let usageSeq=0,usageHours=24,usageReport=null;
function clearUsage(message) {
  usageReport=null;
  el('usageRows').replaceChildren();
  el('usageStatus').textContent=message;
  for (const id of ['usageDown','usageUp','usageTotal']) el(id).textContent='—';
}
function drawUsage() {
  if (!usageReport) return;
  const {apps,labels}=usageReport;
  const category=el('usageCategory').value;
  const selected=apps.filter(a=>!category||category===a.category);
  const sum=field=>selected.reduce((n,a)=>n+a[field],0);
  const down=sum('download'),up=sum('upload'),total=down+up;
  el('usageDown').textContent=bytes(down);
  el('usageUp').textContent=bytes(up);
  el('usageTotal').textContent=bytes(total);
  const known=selected.filter(a=>a.id!=='unknown').length;
  const live=data.zeek?.state==='running'&&!data.zeek.flowError;
  el('usageStatus').textContent=(live?'':'Capture offline · ')+(selected.length?
    known+' identified '+(known===1?'app':'apps')+' · '+sum('connections').toLocaleString()+' connections':
    'No recorded device traffic for this period.');
  const rows=el('usageRows');
  const expanded=new Set([...rows.querySelectorAll('details[open]')].map(d=>d.dataset.app));
  const focused=rows.contains(document.activeElement)?document.activeElement.closest('details')?.dataset.app:null;
  rows.replaceChildren();
  function add(parent,tag,text) {
    const node=document.createElement(tag);
    if (text!==undefined) node.textContent=text;
    parent.append(node);
    return node;
  }
  for (const a of selected) {
    const details=add(rows,'details');
    details.dataset.app=a.id;
    details.open=expanded.has(a.id);
    const summary=add(details,'summary');
    add(summary,'span',a.name);
    add(summary,'b',bytes(a.download+a.upload));
    const share=total?100*(a.download+a.upload)/total:0;
    add(summary,'small',a.category+' · '+share.toFixed(1)+'% · '+a.devices+(a.devices===1?' device':' devices'));
    const track=document.createElementNS('http://www.w3.org/2000/svg','svg');
    summary.append(track);
    track.setAttribute('class','appBar');
    track.setAttribute('aria-hidden','true');
    for (const [offset,value,color] of [[0,a.download,'blue'],[a.download,a.upload,'orange']]) {
      const segment=document.createElementNS(track.namespaceURI,'rect');
      segment.setAttribute('x',100*offset/(total||1)+'%');
      segment.setAttribute('width',100*value/(total||1)+'%');
      segment.setAttribute('height','100%');
      segment.setAttribute('fill','var(--'+color+')');
      track.append(segment);
    }
    add(summary,'small','↓ '+bytes(a.download)+'   ↑ '+bytes(a.upload));
    add(details,'p',a.minutes.toLocaleString()+' device-minutes · '+a.connections.toLocaleString()+
      ' connections · Last seen '+new Date(a.seen*1000).toLocaleString());
    if (a.id==='unknown') add(details,'p','No matching local app signature. Includes DNS, inbound and unnamed traffic.');
    if (el('usageDevice').value==='all') {
      if (a.devices>10) add(details,'p','Top 10 devices');
      for (const device of a.top) {
        const button=add(details,'button');
        add(button,'span',labels.get(device.target)||device.target);
        add(button,'small',bytes(device.upload+device.download)+' · '+device.minutes+' min');
        button.onclick=()=>{
          el('usageDevice').value=device.target;
          el('usageDevice').focus({preventScroll:true});
          el('appUsage').scrollIntoView();
          loadUsage(true);
        };
      }
    }
    if (focused===a.id) summary.focus({preventScroll:true});
  }
}
async function loadUsage(changed=false) {
  const seq=++usageSeq;
  const menu=el('usageDevice'),target=menu.value;
  for (const b of el('usageRange').children) b.setAttribute('aria-pressed',String(Number(b.value)===usageHours));
  if (changed) clearUsage('Loading report…');
  const response=await api('/v1/app-usage/'+usageHours+'/'+encodeURIComponent(target)).catch(()=>null);
  const info=response?.ok?await response.json().catch(()=>null):null;
  if (seq!==usageSeq||page!=='app-usage'||el('dashboard').hidden) return;
  if (response?.status===401) return session(false);
  if (!info) return clearUsage('Application report unavailable. Try refreshing.');
  const labels=new Map();
  for (const d of [...data.devices,...(data.offlineDevices||[])]) labels.set(d.mac,d.name||d.mac);
  for (const mac of info.saved) if (!labels.has(mac)) labels.set(mac,mac);
  menu.replaceChildren(new Option('All devices','all'));
  for (const [mac,name] of labels) menu.add(new Option(name===mac?mac:name+' · '+mac,mac));
  menu.value=target;
  const filter=el('usageCategory'),category=filter.value;
  const categories=new Set(info.apps.map(a=>a.category));
  filter.replaceChildren(new Option('All categories',''));
  for (const name of [...categories].sort()) filter.add(new Option(name,name));
  if (categories.has(category)) filter.value=category;
  usageReport={...info,labels};
  drawUsage();
}
el('usageCategory').onchange=drawUsage;
el('usageDevice').onchange=()=>loadUsage(true);
for (const button of el('usageRange').children) button.onclick=()=>{usageHours=Number(button.value);loadUsage(true);};

let historySeq=0,historyHours=24,historySelection='',historyData=null;
const historyButtons=[...el('historyRange').querySelectorAll('button')];
function resetHistory(message) {
  historyData=null;
  for (const id of ['historyPlot','historyAxis','historyTop','historyNote','historyScale']) el(id).replaceChildren();
  for (const id of ['historyDown','historyUp','historyTotal']) el(id).textContent='—';
  el('historyCursor').disabled=true;
  el('historyCursor').removeAttribute('aria-valuetext');
  el('historyDetail').textContent=message;
}
function historySources(saved=[]) {
  const menu=el('historySource');
  const links=document.createElement('optgroup'),clients=document.createElement('optgroup');
  links.label='Interfaces';
  clients.label='Devices';
  for (const i of data.interfaces) {
    const role=interfaceRole(i);
    links.append(new Option(role+' · '+i.name,'interface/'+i.name));
  }
  const labels=new Map();
  for (const d of [...data.devices,...(data.offlineDevices||[])]) labels.set(d.mac,d.name||d.mac);
  for (const mac of saved) if (!labels.has(mac)) labels.set(mac,mac);
  for (const [mac,name] of labels) clients.append(new Option(name===mac?mac:name+' · '+mac,'device/'+mac));
  menu.replaceChildren(links,clients);
  const wan=data.interfaces.find(i=>i.type==='wan');
  menu.value=historySelection||(wan?'interface/'+wan.name:'');
  if (menu.selectedIndex<0) menu.selectedIndex=0;
  historySelection=menu.value;
  return labels;
}
function historyTime(seconds,detail=false) {
  const format={};
  if (historyHours>24||detail) Object.assign(format,{month:'short',day:'numeric'});
  if (historyHours<=24||detail) Object.assign(format,{hour:'numeric',minute:'2-digit'});
  return new Date(seconds*1000).toLocaleString(undefined,format);
}
function inspectHistory(index) {
  if (!historyData) return;
  const {start,step,points,end}=historyData;
  const at=start+index*step,point=points.find(p=>p.at===at);
  const detail=historyTime(at,true)+' · '+(point?'↓ '+bytes(point.download)+'   ↑ '+bytes(point.upload):'No readings')+
    (at+step>end?' · In progress':'');
  const cursor=el('historyCursor');
  cursor.value=index;
  cursor.setAttribute('aria-valuetext',detail);
  el('historyDetail').textContent=detail;
  el('historyMarker').setAttribute('x',(index+0.5)*1000/(Number(cursor.max)+1)-1);
}
function drawHistory(info,labels) {
  const {total,points,step,start,end,top}=info;
  const count=Math.floor((end-start)/step)+1,slot=1000/count;
  const peak=Math.max(0,...points.map(p=>p.download+p.upload));
  const cursor=el('historyCursor'),plot=el('historyPlot');
  const previous=historyData&&Number(cursor.value)!==Number(cursor.max)?
    historyData.start+Number(cursor.value)*historyData.step:null;
  historyData=info;
  plot.replaceChildren();
  const rect=(x,y,width,height,fill)=>{
    const node=document.createElementNS('http://www.w3.org/2000/svg','rect');
    for (const [k,v] of Object.entries({x,y,width,height,fill})) node.setAttribute(k,v);
    plot.append(node);
    return node;
  };
  for (const y of [0,45,90,135,179]) rect(0,y,1000,1,'var(--border2)');
  for (const p of points) {
    const x=(p.at-start)/step*slot+slot*.1;
    const down=p.download*174/(peak||1),up=p.upload*174/(peak||1);
    if (!down&&!up) rect(x,176,slot*.8,3,'var(--muted)');
    if (down) rect(x,179-down,slot*.8,down,'var(--blue)');
    if (up) rect(x,179-down-up,slot*.8,up,'var(--orange)');
  }
  const axis=el('historyAxis');
  axis.replaceChildren();
  for (let i=0;i<=4;i++) {
    const label=document.createElement('span');
    label.textContent=i===4?'Now':historyTime(start+Math.floor(i*count/4)*step);
    axis.append(label);
  }
  cursor.disabled=!points.length;
  cursor.max=count-1;
  el('historyDown').textContent=points.length?bytes(total.download):'—';
  el('historyUp').textContent=points.length?bytes(total.upload):'—';
  el('historyTotal').textContent=points.length?bytes(total.upload+total.download):'—';
  const interval=step===60?'1 minute':step===3600?'1 hour':'6 hours';
  el('historyScale').textContent=interval+' per bar'+(points.length?' · Peak '+bytes(peak):'');
  if (points.length) {
    rect(0,0,2,180,'var(--text)').id='historyMarker';
    inspectHistory(previous>=start&&previous<=end?Math.floor((previous-start)/step):count-1);
  } else {
    cursor.removeAttribute('aria-valuetext');
    el('historyDetail').textContent='No traffic recorded for this period.';
  }
  const link=data.interfaces.find(i=>'interface/'+i.name===historySelection);
  el('historyNote').textContent=(link ? (link.type==='lan'?'LAN transmit counts as download.':'Interface receive counts as download.') :
    'Device totals include only traffic attributed by Zeek.')+' Gaps indicate missing readings.';
  const list=el('historyTop');
  list.replaceChildren();
  if (!top.length) list.textContent='No device activity recorded.';
  for (const row of top) {
    const button=document.createElement('button'),name=document.createElement('strong');
    const size=document.createElement('b'),detail=document.createElement('small');
    name.textContent=labels.get(row.target)||row.target;
    size.textContent=bytes(row.download+row.upload);
    detail.textContent='↓ '+bytes(row.download)+'   ↑ '+bytes(row.upload);
    button.append(name,size,detail);
    button.onclick=async ()=>{
      historySelection='device/'+row.target;
      await refreshHistory(true);
      if (page==='traffic') {
        el('historySource').focus({preventScroll:true});
        el('historyPanel').scrollIntoView();
      }
    };
    list.append(button);
  }
}
async function refreshHistory(changed=false) {
  const seq=++historySeq;
  for (const b of historyButtons) b.setAttribute('aria-pressed',String(Number(b.value)===historyHours));
  const saved=historyData?.saved||[];
  historySources(historySelection.startsWith('device/')?[...saved,historySelection.slice(7)]:saved);
  if (changed) resetHistory('Loading traffic…');
  if (!historySelection) return resetHistory('Waiting for an interface or device.');
  const [kind,name]=historySelection.split('/');
  const res=await api('/v1/traffic/'+historyHours+'/'+kind+'/'+encodeURIComponent(name)).catch(()=>null);
  const info=res?.ok?await res.json().catch(()=>null):null;
  if (seq!==historySeq||page!=='traffic'||el('dashboard').hidden) return;
  if (res?.status===401) return session(false);
  if (!info) return resetHistory('Traffic history unavailable. Try refreshing.');
  const labels=historySources(info.saved);
  drawHistory(info,labels);
}
el('historyLink').onclick=()=>{historySelection='interface/'+el('trafficNic').value;historyData=null;};
el('historySource').onchange=e=>{historySelection=e.target.value;refreshHistory(true);};
for (const button of historyButtons) button.onclick=()=>{historyHours=Number(button.value);refreshHistory(true);};
el('historyCursor').oninput=e=>inspectHistory(Number(e.target.value));
el('historyPlot').onpointerdown=el('historyPlot').onpointermove=e=>{
  const cursor=el('historyCursor');
  if (cursor.disabled) return;
  const box=e.currentTarget.getBoundingClientRect(),max=Number(cursor.max);
  inspectHistory(Math.max(0,Math.min(max,Math.floor((e.clientX-box.left)/box.width*(max+1)))));
};

let trafficSeq = 0;
async function refreshTraffic() {
  const seq = ++trafficSeq, name = el('trafficNic').value;
  const res = await api('/v1/bandwidth/'+encodeURIComponent(name)).catch(()=>null);
  const info = await res?.json().catch(()=>null);
  if (seq!==trafficSeq || el('dashboard').hidden) return;
  if (res?.status===401) return session(false);
  const chart = el('trafficChart');
  const width = Math.max(240,chart.clientWidth);
  chart.width = width*2;
  chart.height = 280;
  const ctx = chart.getContext('2d');
  ctx.scale(2,2);
  for (const id of ['received','sent','scale']) el(id).replaceChildren();
  if (!res?.ok || !info) {
    el('trafficInfo').textContent = 'Traffic history unavailable.';
    return;
  }
  const range = Number(el('trafficRange').value)*60000;
  const start = info.now-range;
  const rows = info.samples.filter(s=>s.at>=start);
  const last = rows.at(-1);
  const mbps = n=>n*8/1e6;
  const current = last && info.now-last.at<=45000;
  el('received').textContent = '↓ Received '+(current ? mbps(last.rx).toFixed(2)+' Mbps' : '—');
  el('sent').textContent = '↑ Sent '+(current ? mbps(last.tx).toFixed(2)+' Mbps' : '—');
  if (!last) {
    el('trafficInfo').textContent = 'Waiting for two interface readings…';
    return;
  }
  const peak = Math.max(...rows.map(s=>Math.max(s.rx,s.tx)));
  const top = Math.max(0.01,Math.ceil(mbps(peak)*100)/100);
  el('scale').textContent = '0–'+top+' Mbps';
  el('trafficInfo').textContent = new Date(start).toLocaleTimeString()+(current ? '' : ' · Readings paused');
  ctx.fillStyle = '#2a374b';
  for (let i=1;i<8;i++) ctx.fillRect(width*i/8,0,1,140);
  for (const [field,color] of [['rx','#2f9cff'],['tx','#f59e0b']]) {
    ctx.strokeStyle = ctx.fillStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    let prev;
    for (const s of rows) {
      const x = (s.at-start)/range*(width-4)+2, y = 137-134*mbps(s[field])/top;
      if (prev && s.at-prev<=45000) ctx.lineTo(x,y);
      else { ctx.moveTo(x,y); ctx.fillRect(x-2,y-2,4,4); }
      prev = s.at;
    }
    ctx.stroke();
  }
}
el('trafficNic').onchange = el('trafficRange').onchange = refreshTraffic;

let adState, adSection='Overview', adSeq=0, listSeq=0, adOffset=0, adQuery='', adTimer, adSaving=false;
function clearAds() {
  adSeq++; listSeq++; clearTimeout(adTimer);
  adState=null;
  adSaving=false;
  el('adContent').hidden=true;
  el('adContent').inert=false;
  el('adFind').value=el('adDomain').value=adQuery='';
  el('feedForm').reset();
  el('feedRows').replaceChildren();
  el('adList').length=3;
  el('adList').value='block';
  adOffset=0;
  for (const id of ['adRows','adTop','adRecent','adEntries','adStatus','adRange','adUpdated','adDay','adWeek','adCount']) el(id).replaceChildren();
  adTab('Overview');
}
function adTab(name) {
  adSection=name;
  for (const section of ['Overview','Clients','Lists','Feeds']) {
    el('ad'+section).setAttribute('aria-pressed',String(section===name));
    el('ad'+section+'Panel').hidden=section!==name;
  }
  if (adState && name==='Lists') adList();
  if (adState && name==='Clients') adClients();
}
for (const tab of ['Overview','Clients','Lists','Feeds']) el('ad'+tab).onclick=()=>adTab(tab);
function openAdDevice(d) {
  el('adFind').value=d.mac;
  adTab('Clients');
  location.hash='/adblock';
}
function adButton(cell,text,fn,disabled=adState.busy) {
  const b=document.createElement('button');
  b.textContent=text;
  b.disabled=disabled;
  if (text==='Refresh') refreshIcon(b);
  b.onclick=fn;
  cell.append(b);
}
function adLabel(cell,value) {
  const note=document.createElement('small');
  note.textContent=value;
  cell.append(note);
}
function adNames() {
  const names=new Map([...data.devices,...(data.offlineDevices || [])].map(d=>[d.mac,d.name]));
  for (const mac of [...Object.keys(adState.devices),...adState.stats.devices.map(d=>d.mac)])
    if (!names.has(mac)) names.set(mac,data.savedNames?.[mac] || mac);
  return names;
}
function adClients() {
  if (!adState) return;
  const counts=new Map(adState.stats.devices.map(d=>[d.mac,d.n]));
  el('adRows').replaceChildren();
  el('adInherit').textContent=adState.mode==='off' ? 'The master filter is off. Overrides are saved.' :
    'Inherited setting is '+(adState.default?'on':'off')+'. Changing an override keeps internet blocks and quarantine in place.';
  for (const [mac,name] of adNames()) {
    if (!(name+' '+mac).toLowerCase().includes(el('adFind').value.toLowerCase().trim())) continue;
    const tr=row('adRows',[name,counts.get(mac)||0]);
    if (name!==mac) adLabel(tr.cells[0],mac);
    if (mac.includes('.')) { tr.insertCell().textContent='IP only'; continue; }
    const select=document.createElement('select');
    select.setAttribute('aria-label','Ad blocking for '+name);
    for (const label of ['Inherit','On','Off']) select.add(new Option(label,label.toLowerCase()));
    select.value=adState.devices[mac] || 'inherit';
    select.disabled=adState.busy || !adState.active;
    select.onchange=()=>refreshAds({action:'device',mac,value:select.value});
    tr.insertCell().append(select);
  }
  if (!el('adRows').children.length) row('adRows',['No matching devices']).cells[0].colSpan=3;
}
el('adFind').oninput=adClients;
async function adRequest(body) {
  const res=await api('/v1/adblock',body);
  if (res.status===401) { session(false); throw Error('Sign in again.'); }
  const result=await res.json();
  if (!res.ok) throw Error(result.error || 'Unable to change ad blocking.');
  return result;
}
async function adList() {
  if (!adState) return;
  const seq=++listSeq, list=el('adList').value;
  const remote=!['block','allow'].includes(list);
  el('adAdd').hidden=remote;
  el('adPrev').disabled=el('adNext').disabled=true;
  el('adEntries').replaceChildren();
  try {
    const r=await adRequest({action:'list',list,search:adQuery,page:adOffset});
    if (seq!==listSeq) return;
    if (!r.entries.length && adOffset) { adOffset--; return adList(); }
    for (const domain of r.entries) {
      const cell=row('adEntries',[domain]).insertCell();
      adButton(cell,remote?'Allow':'Remove',()=>refreshAds(remote ?
        {action:'add',list:'allow',domain}:{action:'remove',list,domain}));
    }
    el('adRange').textContent=r.matched.toLocaleString()+' matches · Page '+(adOffset+1);
    el('adPrev').disabled=!adOffset;
    el('adNext').disabled=(adOffset+1)*20>=r.matched;
  } catch (e) { if (seq===listSeq) el('adRange').textContent=e.message; }
}
function showFeeds(s) {
  const feeds=s.subscriptions || [];
  const online=['normal','subscriptions'].includes(s.mode);
  el('feedSchedule').textContent=online?'Enabled lists refresh daily. Failed downloads keep their last working copy.':
    'Downloads are paused and subscriptions are inactive. Choose a mode with subscriptions in Overview to activate them.';
  el('feedUpdate').disabled=el('adUpdate').disabled=s.busy || !online;
  el('feedAdd').disabled=s.busy || feeds.length>=8;
  const list=el('adList'), selected=list.value;
  list.length=3;
  const rows=el('feedRows');
  rows.replaceChildren();
  if (!feeds.length) rows.textContent='No subscriptions yet.';
  for (const feed of feeds) {
    const {id,name,url,count,updated,failed,enabled}=feed;
    list.add(new Option(name,id));
    const item=document.createElement('article');
    const title=document.createElement('strong');
    title.textContent=name+' · '+count.toLocaleString()+' domains';
    item.append(title);
    adLabel(item,url);
    adLabel(item,(enabled?(online?'Active':'Inactive'):'Paused')+' · Downloaded '+new Date(updated).toLocaleString());
    if (failed) {
      adLabel(item,'Update failed '+new Date(failed).toLocaleString()+'. Using cached rules.');
      item.lastChild.className='feedFailure';
    }
    const bar=document.createElement('div');
    bar.className='dnsTools';
    adButton(bar,'Browse',()=>{
      list.value=id;
      el('adDomain').value=adQuery='';
      adOffset=0;
      adTab('Lists');
    });
    adButton(bar,'Refresh',()=>refreshAds({action:'refresh',id}));
    adButton(bar,enabled?'Pause':'Resume',()=>refreshAds({action:enabled?'pause':'resume',id}));
    adButton(bar,'Remove',()=>{
      if (confirm('Remove '+name+' and its downloaded rules?')) refreshAds({action:'unsubscribe',id});
    });
    item.append(bar);
    rows.append(item);
  }
  list.value=selected;
  if (!list.value) list.value='block';
}
el('feedForm').onsubmit=e=>{
  e.preventDefault();
  const name=el('feedName').value.trim(),url=el('feedUrl').value.trim();
  if (!name || !/^https:\/\//i.test(url) || /[?#]/.test(url)) {
    el('adStatus').textContent='Enter a name and a direct public HTTPS link without credentials or a query string.';
    return;
  }
  refreshAds({action:'subscribe',name,url});
};
function showAds(s,reloadList=false) {
  const changed = !adState || adState.busy || adState.updated!==s.updated || JSON.stringify(adState.subscriptions)!==JSON.stringify(s.subscriptions);
  adState=s;
  el('adContent').hidden=false;
  el('adStatus').textContent=s.lastError || (s.busy?'Updating…':!s.live?'Reboot to attach LAN filtering.':
    !s.active?'Device DNS policy is inactive.':s.mode==='off'?'Filtering is off.':'Filtering is on.');
  el('adMode').value={normal:'enable',subscriptions:'subscriptions',local:'local',off:'disable'}[s.mode];
  for (const key of ['Default','Protect','Encrypted']) {
    el('ad'+key).checked=s[key.toLowerCase()];
    el('ad'+key).disabled=s.busy || !s.active;
  }
  for (const id of ['adMode','adAdd','adReset']) el(id).disabled=s.busy;
  showFeeds(s);
  if (!s.busy && !s.lastError && s.subscriptions?.some(f=>f.url===el('feedUrl').value.trim())) el('feedForm').reset();
  el('adUpdated').textContent=(s.updated?'Normal downloaded '+new Date(s.updated).toLocaleString():'Normal has not been downloaded.')+
    (s.mode==='normal'?' · Updates daily.':' · Normal updates paused.');
  for (const [id,period] of [['adDay','24h'],['adWeek','7d']])
    el(id).previousElementSibling.textContent=(s.native?'Native blocks':'Est. blocks')+' · '+period;
  el('adMethod').textContent=s.native?'Firewalla DNS reports blocked queries directly. Repeated requests count separately.':
    'Estimates use Zeek NXDOMAIN replies matching a filtered device and an active rule.';
  el('adSource').textContent=s.native?(s.capturing?'Native DNS active.':'Waiting for native records.'):s.capturing?'LAN capture active.':'Waiting for LAN DNS capture. Showing saved statistics.';
  for (const [id,n] of [['adCount',s.blocked],['adDay',s.stats.day],['adWeek',s.stats.week]]) el(id).textContent=n.toLocaleString();
  const names=adNames();
  el('adTop').replaceChildren();
  el('adRecent').replaceChildren();
  for (const r of s.stats.top) row('adTop',[r.domain,r.n]);
  for (const r of s.stats.recent) {
    const tr=row('adRecent',[names.get(r.mac)||r.mac,r.domain]);
    adLabel(tr.cells[0],new Date(r.ts*1000).toLocaleString());
    adButton(tr.insertCell(),'Allow',()=>refreshAds({action:'add',list:'allow',domain:r.domain}));
  }
  for (const id of ['adRecent','adTop']) if (!el(id).children.length)
    row(id,['No matches yet']).cells[0].colSpan=id==='adTop'?2:3;
  if (adSection==='Clients') adClients();
  if (adSection==='Lists' && (changed || reloadList)) adList();
}
async function refreshAds(change) {
  if (page!=='adblock' || adSaving) return;
  const seq=++adSeq;
  clearTimeout(adTimer);
  try {
    if (change) {
      adSaving=true;
      el('adContent').inert=true;
      el('adStatus').textContent='Saving…';
      await adRequest(change);
      if (seq!==adSeq) return;
    }
    const s=await adRequest();
    if (seq!==adSeq) return;
    showAds(s,!!change);
    if (s.busy) adTimer=setTimeout(()=>refreshAds(),1200);
  } catch (err) {
    if (seq!==adSeq) return;
    if (adState) showAds(adState);
    el('adStatus').textContent=err.message;
  } finally {
    if (seq===adSeq) { adSaving=false; el('adContent').inert=false; }
  }
}
el('adMode').onchange=e=>refreshAds({action:e.target.value});
el('feedUpdate').onclick=el('adUpdate').onclick=()=>refreshAds({action:'update'});
el('adReset').onclick=()=>{if(confirm('Delete all saved ad block statistics?')) refreshAds({action:'reset'});};
for (const key of ['Default','Protect','Encrypted']) el('ad'+key).onchange=e=>
  refreshAds({action:key.toLowerCase(),value:e.target.checked?'on':'off'});
el('adSearch').onclick=()=>{adOffset=0; adQuery=el('adDomain').value.trim(); adList();};
el('adList').onchange=()=>{el('adDomain').value=''; el('adSearch').click();};
el('adPrev').onclick=()=>{adOffset--; adList();};
el('adNext').onclick=()=>{adOffset++; adList();};
el('adForm').onsubmit=e=>{
  e.preventDefault();
  if (!['block','allow'].includes(el('adList').value)) return el('adSearch').click();
  const domain=el('adDomain').value.trim();
  if (!domain) return;
  adOffset=0; adQuery=domain;
  refreshAds({action:'add',list:el('adList').value,domain});
};

let dnsOffset=0,dnsSeq=0,dnsTimer,dnsSaving=false;
function clearDns() {
  dnsSeq++; dnsOffset=0; dnsSaving=false; clearTimeout(dnsTimer);
  el('dnsPanel').inert=false;
  el('dnsSearch').value=el('dnsFilter').value='';
  el('dnsDevice').replaceChildren(new Option('All devices',''));
  for (const id of ['dnsMessage','dnsSource','dnsRows','dnsPage']) el(id).replaceChildren();
}
async function refreshDns(change) {
  if (page!=='dns' || dnsSaving) return;
  const seq=++dnsSeq;
  clearTimeout(dnsTimer);
  try {
    if (change) {
      dnsSaving=el('dnsPanel').inert=true;
      await adRequest(change);
      if (seq!==dnsSeq || page!=='dns') return;
    }
    const device=el('dnsDevice').value;
    const s=await adRequest({action:'dnsLogs',page:dnsOffset,device,
      search:el('dnsSearch').value,filter:el('dnsFilter').value});
    if (seq!==dnsSeq || page!=='dns') return;
    el('dnsDays').value=String(s.days);
    el('dnsSource').textContent=!s.days?'History is off.':!s.native?'Native DNS inactive. Showing saved decisions.':
      !s.logging?'Waiting for native DNS records.':'Native LAN DNS only. Exempt clients and queries that bypass this resolver are excluded.';
    el('dnsMessage').textContent=s.busy?'Updating rules…':s.lastError || (s.mode==='off'?'Ad Block is off. Enable a list to change rules.':'');
    const names=new Map([...data.devices,...(data.offlineDevices||[])].map(d=>[d.mac,d.name]));
    const name=mac=>names.get(mac)||data.savedNames?.[mac]||mac;
    const choices=[...new Set([...s.devices,...(device?[device]:[])])];
    el('dnsDevice').replaceChildren(new Option('All devices',''),...choices.map(mac=>new Option(name(mac),mac)));
    el('dnsDevice').value=device;
    const body=el('dnsRows');
    body.replaceChildren();
    for (const r of s.rows) {
      const blocked=r.action==='block';
      const tr=row('dnsRows',[name(r.mac),r.domain,blocked?'Blocked':'Allowed']);
      adLabel(tr.cells[0],r.mac===r.ip?r.ip:r.ip+' · '+r.mac);
      adLabel(tr.cells[0],new Date(r.ts*1000).toLocaleString());
      tr.cells[2].dataset.action=r.action;
      if (r.reason==='family'||r.reason==='bypass') {
        adLabel(tr.cells[2],r.reason==='family'?'Adult filter':'Bypass protection');
        tr.insertCell().textContent='Family policy';
        continue;
      }
      if (blocked) adLabel(tr.cells[2],'Ad Block');
      const b=document.createElement('button');
      b.textContent=blocked?'Allow':'Block';
      b.disabled=s.busy || s.mode==='off';
      b.onclick=()=>refreshDns({action:'decide',list:blocked?'allow':'block',domain:r.domain});
      tr.insertCell().append(b);
    }
    if (!s.rows.length) row('dnsRows',['No matching DNS decisions.']).cells[0].colSpan=4;
    el('dnsPage').textContent='Page '+(dnsOffset+1);
    el('dnsPrev').disabled=!dnsOffset;
    el('dnsNext').disabled=!s.more;
    if (s.busy) dnsTimer=setTimeout(()=>refreshDns(),1200);
    else if (change || !dnsOffset) el('dnsRows').closest('.adScroll').scrollTop=0;
  } catch (err) {
    if (seq===dnsSeq) el('dnsMessage').textContent=err.message;
  } finally {
    if (seq===dnsSeq) dnsSaving=el('dnsPanel').inert=false;
  }
}
function firstDns() { dnsOffset=0; refreshDns(); }
el('dnsReload').onclick=el('dnsDevice').onchange=el('dnsFilter').onchange=firstDns;
el('dnsSearch').oninput=()=>{clearTimeout(dnsTimer); dnsTimer=setTimeout(firstDns,250);};
el('dnsPrev').onclick=()=>{dnsOffset--; refreshDns();};
el('dnsNext').onclick=()=>{dnsOffset++; refreshDns();};
el('dnsDays').onchange=e=>{
  const days=Number(e.target.value);
  if (!confirm(days?'Keep up to '+days+' days and delete older DNS logs?':'Disable history and delete all saved DNS logs?')) return refreshDns();
  dnsOffset=0;
  refreshDns({action:'dnsRetention',days});
};
el('dnsClear').onclick=()=>{
  if (confirm('Delete all saved DNS logs?')) { dnsOffset=0; refreshDns({action:'dnsClear'}); }
};

let dohTimer,dohPending=false,dohDirty=false,dohSeq=0;
function clearDoh() {
  clearTimeout(dohTimer);
  dohSeq++;
  dohPending=dohDirty=false;
  el('dohProvider').value='off';
  el('dohProvider').disabled=el('dohApply').disabled=true;
  el('dohState').textContent=el('dohNote').textContent='';
}
function dohLabel() {
  el('dohApply').textContent=el('dohProvider').value==='off'?'Use router DNS':'Test and apply';
}
el('dohProvider').onchange=()=>{dohDirty=true;dohLabel();};
el('dohForm').onsubmit=e=>{e.preventDefault();refreshDoh(el('dohProvider').value);};
async function refreshDoh(value) {
  if (page!=='network' || dohPending) return;
  const seq=++dohSeq;
  clearTimeout(dohTimer);
  const provider=el('dohProvider'),button=el('dohApply'),state=el('dohState'),note=el('dohNote');
  try {
    if (value) {
      dohPending=provider.disabled=button.disabled=true;
      dohDirty=false;
      state.textContent=value==='off'?'Restoring DNS…':'Testing provider…';
      await adRequest({action:'doh',value});
      if (seq!==dohSeq) return;
    }
    const s=await adRequest({action:'dohStatus'});
    if (seq!==dohSeq) return;
    provider.disabled=button.disabled=!s.ready || s.busy;
    if (!dohDirty && !s.busy) provider.value=s.provider;
    dohLabel();
    const name=Array.from(provider.options).find(o=>o.value===s.provider)?.textContent;
    state.textContent=!s.installed?'Not installed':!s.ready?'Reboot required':s.busy?'Applying DNS settings…':
      s.provider==='off'?'Off':name+(s.running?' · Running':' · Offline');
    note.textContent=!s.installed?'Run the Ubuntu installer with --doh.':!s.ready?'Reboot once to attach the DNS controls.':
      s.lastError || 'The router’s own lookups and clients using other resolvers are outside this setting.';
    if (s.busy) dohTimer=setTimeout(()=>refreshDoh(),1200);
  } catch (e) {
    if (seq===dohSeq) {state.textContent='Unavailable';note.textContent=e.message;}
  } finally { if (seq===dohSeq) dohPending=false; }
}

let familyState,familyTimer,familySeq=0,familySaving=false;
const familyFields={family:'adult',safeSearch:'safe'};
function clearFamily() {
  clearTimeout(familyTimer);
  familySeq++; familySaving=false; familyState=null;
  el('familyPanel').inert=false;
  el('familyFind').value='';
  for (const id of ['familyRows','familyStatus','adultAge','safeAge','bypassAge']) el(id).replaceChildren();
  for (const key of Object.values(familyFields)) {
    el(key+'Default').checked=false;
    el(key+'Default').disabled=true;
  }
}
function familyRows() {
  const s=familyState;
  if (!s) return;
  const names=new Map([...data.devices,...(data.offlineDevices||[])].map(d=>[d.mac,d.name]));
  for (const type of Object.keys(familyFields))
    for (const mac of Object.keys(s[type].devices)) if (!names.has(mac)) names.set(mac,data.savedNames?.[mac]||mac);
  el('familyRows').replaceChildren();
  for (const [mac,name] of names) {
    if (!(name+' '+mac).toLowerCase().includes(el('familyFind').value.trim().toLowerCase())) continue;
    const tr=row('familyRows',[name]);
    if (name!==mac) adLabel(tr.cells[0],mac);
    for (const type of Object.keys(familyFields)) {
      const select=document.createElement('select');
      select.setAttribute('aria-label',(type==='family'?'Adult filter':'SafeSearch')+' for '+name);
      select.add(new Option('Inherit · '+(s[type].default?'On':'Off'),'inherit'));
      select.add(new Option('On','on'));
      select.add(new Option('Off','off'));
      select.value=s[type].devices[mac]||'inherit';
      select.disabled=s.busy;
      for (const o of select.options) o.disabled=!s.native && (o.value==='on'||(o.value==='inherit'&&s[type].default));
      select.onchange=()=>refreshFamily({action:type,mac,value:select.value});
      tr.insertCell().append(select);
    }
  }
  if (!el('familyRows').children.length) row('familyRows',['No matching devices.']).cells[0].colSpan=3;
}
el('familyFind').oninput=familyRows;
for (const [action,key] of Object.entries(familyFields))
  el(key+'Default').onchange=e=>refreshFamily({action,mac:'default',value:e.target.checked?'on':'off'});
async function refreshFamily(change) {
  if (page!=='family'||familySaving) return;
  const seq=++familySeq;
  clearTimeout(familyTimer);
  try {
    if (change) {
      familySaving=el('familyPanel').inert=true;
      el('familyStatus').textContent='Preparing filters…';
      await adRequest(change);
      if (seq!==familySeq) return;
    }
    const s=await adRequest({action:'familyStatus'});
    if (seq!==familySeq) return;
    familyState=s;
    el('bypassAge').textContent=s.updated.bypass?
      'HaGeZi bypass list updated '+new Date(s.updated.bypass).toLocaleString():
      'Built-in rules only. The extended list downloads when protection is enabled.';
    el('familyStatus').textContent=s.busy?'Preparing filters…':s.lastError || (s.native?'Native DNS active':'Native DNS unavailable. Run the installer with --native-dns.');
    for (const [type,key] of Object.entries(familyFields)) {
      const input=el(key+'Default');
      input.checked=s[type].default;
      input.disabled=s.busy || (!s.native&&!input.checked);
      el(key+'Age').textContent=s.updated[type]?'Last update '+new Date(s.updated[type]).toLocaleString():'Downloads on first use';
    }
    familyRows();
    if (s.busy) familyTimer=setTimeout(()=>refreshFamily(),1500);
  } catch (err) {
    if (seq===familySeq) {
      el('familyStatus').textContent=err.message;
      if (change) familyTimer=setTimeout(()=>refreshFamily(),3000);
    }
  } finally { if (seq===familySeq) familySaving=el('familyPanel').inert=false; }
}

function timelineNode(parent,tag,text) {
  const node=document.createElement(tag);
  if (text!==undefined) node.textContent=text;
  parent.append(node);
  return node;
}
const dropDirections={inbound:'Inbound',outbound:'Outbound',router:'Local to router',forwarded:'Other forwarded'};
let dropSeq=0,dropPages=[''],dropTimer,dropNext;
function clearDrops() {
  dropSeq++;
  clearTimeout(dropTimer);
  dropPages=[''];
  dropNext=null;
  el('dropDevice').replaceChildren(new Option('All devices',''));
  el('dropDirection').value='all';
  el('dropHours').value='24';
  el('dropSearch').value=el('dropStatus').textContent='';
  el('dropRows').replaceChildren();
  el('dropOlder').disabled=el('dropNewer').disabled=true;
}
function filterDrops(delay=0) {
  dropSeq++;
  clearTimeout(dropTimer);
  dropPages=[''];
  el('dropOlder').disabled=el('dropNewer').disabled=true;
  dropTimer=setTimeout(loadDrops,delay);
}
async function loadDrops() {
  if (page!=='blocked-traffic') return;
  const seq=++dropSeq,selector=el('dropDevice'),selected=selector.value;
  const names=new Map([...(data?.offlineDevices||[]),...(data?.devices||[])].map(d=>[d.mac,d.name||d.mac]));
  if (selected&&!names.has(selected)) names.set(selected,selected);
  if (document.activeElement!==selector) {
    selector.replaceChildren(new Option('All devices',''),...Array.from(names,([mac,name])=>new Option(name,mac)));
    selector.value=selected;
  }
  const params=new URLSearchParams({device:selected,direction:el('dropDirection').value,
    hours:el('dropHours').value,q:el('dropSearch').value,before:dropPages.at(-1)});
  const res=await api('/v1/blocked-traffic?'+params).catch(()=>null);
  const info=res?.ok?await res.json().catch(()=>null):null;
  if (seq!==dropSeq||page!=='blocked-traffic'||el('dashboard').hidden) return;
  if (res?.status===401) return session(false);
  const rows=el('dropRows'),status=el('dropStatus');
  const open=new Set([...rows.querySelectorAll('details[open]')].map(d=>d.dataset.id));
  rows.replaceChildren();
  dropNext=info?.next;
  el('dropOlder').disabled=!dropNext;
  el('dropNewer').disabled=dropPages.length===1;
  status.dataset.gap=String(!info||info.stale||!!info.issues);
  if (!info) {
    status.textContent='Waiting for the blocked traffic collector. Retrying automatically.';
    return;
  }
  status.textContent=[info.rows.length?'Page '+dropPages.length+' · Newest first':'No matching samples',
    info.stale?'Collector overdue':'Checked '+new Date(info.checked).toLocaleString(),
    info.issues?'Partial coverage · '+info.issues:info.gap?'Last collection gap · '+new Date(info.gap).toLocaleString():''
  ].filter(Boolean).join(' · ');
  const endpoint=(ip,port)=>port==null?ip:(ip.includes(':')?'['+ip+']':ip)+':'+port;
  let day='';
  for (const r of info.rows) {
    const date=new Date(r.at),label=date.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
    if (day!==label) {timelineNode(rows,'h3',label);day=label;}
    const entry=timelineNode(rows,'details');
    entry.dataset.id=String(r.id);
    entry.dataset.level='high';
    entry.open=open.has(entry.dataset.id);
    const title=timelineNode(entry,'summary'),meta=timelineNode(title,'span');
    timelineNode(meta,'b',dropDirections[r.direction]);
    timelineNode(meta,'span',r.pr.toUpperCase());
    timelineNode(meta,'time',date.toLocaleTimeString()).dateTime=date.toISOString();
    timelineNode(title,'strong',(names.get(r.mac)||r.sh)+' → '+endpoint(r.dh,r.dp));
    timelineNode(title,'small',r.reason);
    const list=timelineNode(entry,'dl');
    for (const [k,v] of [['Source',endpoint(r.sh,r.sp)],['Destination',endpoint(r.dh,r.dp)],['Source MAC',r.mac],
      ['Ingress',r.input],['Egress',r.outputIf],['Rule scope',r.scope]]) {
      if (v) {timelineNode(list,'dt',k);timelineNode(list,'dd',v);}
    }
  }
}
el('dropFilters').onsubmit=e=>{e.preventDefault();filterDrops();};
el('dropFilters').onreset=e=>{e.preventDefault();clearDrops();loadDrops();};
el('dropSearch').oninput=()=>filterDrops(250);
for (const id of ['dropDevice','dropHours','dropDirection']) el(id).onchange=()=>filterDrops();
el('dropNewer').onclick=()=>{dropPages.pop();loadDrops();};
el('dropOlder').onclick=()=>{if (dropNext) {dropPages.push(dropNext);dropNext=null;loadDrops();}};

const eventLabels={protect:'Active Protect',intrusion:'Intrusion detection',device:'New device',access:'Access change',monitor:'Monitoring'};
const priorities={all:'All',high:'High',review:'Review',info:'Info'};
let eventSeq=0,eventHours='24',eventPriority='all',eventPages=[''],eventNext=null,eventTimer;
function eventControls(counts) {
  for (const b of el('eventRange').children) b.setAttribute('aria-pressed',String(b.value===eventHours));
  for (const b of el('eventLevels').children) {
    b.setAttribute('aria-pressed',String(b.value===eventPriority));
    b.textContent=priorities[b.value]+(counts?' '+counts[b.value]:'');
  }
  el('eventNewer').disabled=eventPages.length===1;
  el('eventOlder').disabled=!eventNext;
}
function clearEvents() {
  clearTimeout(eventTimer);
  eventSeq++;
  eventHours='24';
  eventPriority='all';
  eventPages=[''];
  eventNext=null;
  el('eventSearch').value='';
  el('eventKind').value='all';
  el('eventStatus').textContent='';
  el('eventRows').replaceChildren();
  eventControls();
}
function showEvents({counts,events,next}) {
  eventNext=next;
  counts.all=counts.high+counts.review+counts.info;
  eventControls(counts);
  const rows=el('eventRows');
  const open=new Set([...rows.querySelectorAll('details[open]')].map(d=>d.dataset.id));
  const focus=rows.contains(document.activeElement)?document.activeElement.closest('details')?.dataset.id:null;
  rows.replaceChildren();
  el('eventStatus').textContent=events.length?
    counts[eventPriority]+' matching · Page '+eventPages.length+' · Newest first':
    eventPages.length>1?'This page expired. Choose Newer.':'No matching security events.';
  const add=timelineNode;
  let group='';
  for (const a of events) {
    const date=new Date(a.at);
    const day=date.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'});
    if (group!==day) {add(rows,'h3',day);group=day;}
    const entry=add(rows,'details');
    entry.dataset.id=String(a.aid);
    entry.dataset.level=a.priority;
    entry.open=open.has(entry.dataset.id);
    const title=add(entry,'summary');
    const meta=add(title,'span');
    add(meta,'b',priorities[a.priority]);
    add(meta,'span',eventLabels[a.kind]);
    add(meta,'time',date.toLocaleTimeString()).dateTime=date.toISOString();
    add(title,'strong',a.title);
    const mac=a['p.device.mac'];
    if (mac) add(title,'small',[a.device,a['p.device.ip']].filter(Boolean).join(' · '));
    const list=add(entry,'dl');
    for (const [label,value] of [
      ['MAC',mac],['Interface',a['p.intf.name']],['Domain',a['p.dest.name']],['Remote IP',a['p.dest.ip']],
      ['Port',a['p.dest.port']],['Notice',a['p.noticeType']],['Failed DNS names',a['p.dns.failed']],
      ['Rule expiry',a['p.ips.until']?new Date(a['p.ips.until']).toLocaleString():null],['Alarm',a.type]
    ]) if (value!=null) {add(list,'dt',label);add(list,'dd',value);}
    if (mac) {
      const only=add(entry,'button','Filter by device');
      only.onclick=()=>{el('eventSearch').value=mac;eventFilter();el('eventSearch').focus();};
    }
    if (focus===entry.dataset.id) title.focus({preventScroll:true});
  }
}
async function loadEvents() {
  if (page!=='security-timeline') return;
  const seq=++eventSeq;
  const params=new URLSearchParams({hours:eventHours,priority:eventPriority,kind:el('eventKind').value,
    q:el('eventSearch').value,before:eventPages.at(-1)});
  const res=await api('/v1/security-events?'+params).catch(()=>null);
  const info=res?.ok?await res.json().catch(()=>null):null;
  if (seq!==eventSeq||page!=='security-timeline'||el('dashboard').hidden) return;
  if (res?.status===401) return session(false);
  if (!info) {
    el('eventStatus').textContent='Timeline unavailable. Retrying automatically.';
    el('eventRows').replaceChildren();
    eventNext=null;
    eventControls();
    return;
  }
  el('sensorState').textContent=info.suricata?'Suricata · local event file present. Filter Intrusion for signatures.':'Suricata · no local event file detected.';
  showEvents(info);
}
function eventFilter(delay=0) {
  clearTimeout(eventTimer);
  eventSeq++;
  eventPages=[''];
  eventNext=null;
  eventControls();
  eventTimer=setTimeout(loadEvents,delay);
}
for (const b of el('eventRange').children) b.onclick=()=>{eventHours=b.value;eventFilter();};
for (const b of el('eventLevels').children) b.onclick=()=>{eventPriority=b.value;eventFilter();};
el('eventFilters').onsubmit=e=>{e.preventDefault();eventFilter();};
el('eventFilters').onreset=e=>{e.preventDefault();clearEvents();loadEvents();};
el('eventSearch').oninput=()=>eventFilter(250);
el('eventKind').onchange=()=>eventFilter();
function eventPage(older) {
  if (older) eventPages.push(eventNext);
  else eventPages.pop();
  eventNext=null;
  eventControls();
  loadEvents();
  el('securityTimeline').scrollIntoView();
}
el('eventNewer').onclick=()=>eventPage(false);
el('eventOlder').onclick=()=>eventPage(true);

// The inbox belongs to the firewall. Dismissing a banner is local to this tab.
let alerts=[], alertSeq=0, newest=null, alertsShowArchived=false, alertFilters=new Set();
const ALERT_ICONS = {
  wifi: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 11.5a11 11 0 0 1 15 0"/><path d="M7.8 14.8a6.5 6.5 0 0 1 8.4 0"/><path d="M10.8 18a1.8 1.8 0 0 1 2.4 0"/></svg>',
  wifiOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 11.5a11 11 0 0 1 15 0"/><path d="M7.8 14.8a6.5 6.5 0 0 1 8.4 0"/><path d="M10.8 18a1.8 1.8 0 0 1 2.4 0"/><path d="m3 3 18 18"/></svg>',
  shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/><path d="m9 12 2 2 4-4"/></svg>',
  device: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>',
  bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5z"/><path d="M10 20q2 2.5 4 0"/></svg>'
};
function closeAlertMenu() {
  el('alertMenu').hidden = true;
  el('alertMenuToggle').setAttribute('aria-expanded', 'false');
}
function closeAlertFilterMenu() {
  el('alertFilterMenu').hidden = true;
  el('alertFilterToggle').setAttribute('aria-expanded', 'false');
}
function syncAlertFilterControls() {
  const active = alertFilters.size;
  el('alertFilterBadge').hidden = !active;
  el('alertFilterBadge').textContent = active ? String(active) : '';
  el('alertFilterToggle').classList.toggle('active', active > 0);
  el('alertFilterToggle').setAttribute('aria-label', active ? 'Filter notifications ('+active+' active)' : 'Filter notifications');
  el('alertFilterClear').disabled = !active;
  for (const box of document.querySelectorAll('#alertFilterMenu input[type=checkbox]'))
    box.checked = alertFilters.has(box.value);
}
function clearAlerts() {
  alertSeq++;
  alerts=[];
  newest=null;
  alertsShowArchived=false;
  alertFilters=new Set();
  syncAlertFilterControls();
  el('alertBanner').hidden=el('alertCount').hidden=true;
  el('alertSearch').value='';
  closeAlertMenu();
  closeAlertFilterMenu();
  el('alertArchivedSection').hidden=true;
  for (const id of ['alertRows','alertArchivedRows','alertMessage','alertCount','alertStatus','alertArchivedCount','alertListCount']) el(id).replaceChildren();
}
function describeAlert(a) {
  const mac=a['p.device.mac'];
  return mac ? [a.title,a.device===mac?null:a.device,a['p.device.ip'],mac].filter(Boolean).join(' · ') : a.title;
}
function alertMeta(a) {
  const type=String(a.type||''), title=String(a.title||'');
  const text=(type+' '+title).toLowerCase();
  if (/quota|data plan|over_data/.test(text)) return {tone:'warn',category:'DATA USAGE',icon:'bell'};
  if (/intrusion|scan|threat|protect/.test(text)) return {tone:'bad',category:'SECURITY',icon:'shield'};
  if (/new device/.test(text) || type==='ALARM_NEW_DEVICE' || type==='LOCAL_RELEASE')
    return {tone:'info',category:'DEVICE',icon:'device'};
  if (/restored|recovered|unblocked|released|approved/.test(text) || type==='LOCAL_RECOVERY')
    return {tone:'good',category:'NETWORK MONITOR',icon:'wifi'};
  if (/latency|slow|high/.test(text)) return {tone:'warn',category:'NETWORK MONITOR',icon:'wifiOff'};
  if (/outage|lost|unavailable|blocked|quarantin|failed|down/.test(text) || type==='LOCAL_INTERNET' || type==='LOCAL_OUTAGE')
    return {tone:'bad',category:'NETWORK MONITOR',icon:'wifiOff'};
  return {tone:'info',category:'LOCAL FIREWALL',icon:'bell'};
}
function alertDescription(a) {
  if (typeof a.description==='string' && a.description.trim()) return a.description;
  const device=a.device || a['p.device.name'] || '';
  const ip=a['p.device.ip'];
  const title=String(a.title||'Notification');
  const type=String(a.type||'');
  if (type==='ALARM_NEW_DEVICE' || /new device/i.test(title))
    return (device ? device+' joined the network' : 'A new device joined the network') + (ip ? ' at '+ip : '') + '.';
  if (type==='LOCAL_RELEASE' || /quarantine lifted/i.test(title))
    return device ? 'Quarantine was lifted for '+device+(ip?' ('+ip+')':'')+'.' : 'Device quarantine was lifted.';
  if (a['p.percentage'] || a['p.totalUsage'])
    return 'Data quota threshold reached'+(device?' for '+device:'')+'.';
  if (device && !title.toLowerCase().includes(String(device).toLowerCase()))
    return title+' on '+device+(ip?' ('+ip+')':'')+'.';
  if (ip && !title.includes(ip)) return title+' · '+ip;
  return title;
}
function formatAlertTime(timestamp) {
  const date=new Date((Number(timestamp)||0)*1000);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString([], {month:'short', day:'numeric', hour:'2-digit', minute:'2-digit'});
}
function renderAlertCard(a, archived) {
  const meta=alertMeta(a);
  const card=document.createElement('article');
  card.className='alertCard'+(archived?' archived':'');
  const icon=document.createElement('div');
  icon.className='alertIcon tone-'+meta.tone;
  icon.setAttribute('aria-hidden','true');
  icon.innerHTML=ALERT_ICONS[meta.icon] || ALERT_ICONS.bell;
  const body=document.createElement('div');
  body.className='alertBody';
  const top=document.createElement('div');
  top.className='alertTop';
  const title=document.createElement('h3');
  title.textContent=String(a.title||'Notification');
  top.append(title);
  if (archived) {
    const tag=document.createElement('span');
    tag.className='alertArchivedTag';
    tag.textContent='Archived';
    top.append(tag);
  } else {
    const dismiss=document.createElement('button');
    dismiss.type='button';
    dismiss.className='alertDismiss';
    dismiss.setAttribute('aria-label','Dismiss notification');
    dismiss.title='Mark as read';
    dismiss.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    dismiss.onclick=()=>refreshAlerts({id:a.aid,through:false});
    top.append(dismiss);
  }
  const description=document.createElement('p');
  description.className='alertDescription';
  description.textContent=alertDescription(a);
  const footer=document.createElement('div');
  footer.className='alertFooter';
  const time=document.createElement('span');
  time.className='alertTime';
  time.textContent=formatAlertTime(a.timestamp);
  const category=document.createElement('span');
  category.className='alertCategory tone-'+meta.tone;
  category.textContent=meta.category;
  footer.append(time, category);
  if (!archived) {
    const snooze=document.createElement('button');
    snooze.textContent='Snooze 1h';
    snooze.title='Mute this event type for this device or service';
    snooze.onclick=async()=>{
      const ok=await loadNotices({mac:a['p.device.mac']||'*',type:a.type,duration:60});
      snooze.textContent=ok?'Snoozed':'Retry';
    };
    footer.append(snooze);
  }
  body.append(top, description, footer);
  card.append(icon, body);
  return card;
}
function alertFilterKind(a) {
  const type=String(a.type||''), title=String(a.title||'');
  const text=(type+' '+title).toLowerCase();
  if (type==='ALARM_NEW_DEVICE' || /new device/.test(text)) return 'new_device';
  if (/latency|slow|high/.test(text)) return 'latency';
  if (type==='LOCAL_OUTAGE' || type==='LOCAL_RECOVERY' || type==='LOCAL_INTERNET' ||
      /internet|connect|outage|recovered|restored|lost|unavailable|unblocked/.test(text)) return 'internet';
  return null;
}
function alertEmptyState(text, className='alertEmpty') {
  const empty=document.createElement('div');
  empty.className=className;
  empty.textContent=text;
  return empty;
}
function drawAlerts() {
  const unread=alerts.filter(a=>!a.read);
  el('alertCount').hidden=!unread.length;
  el('alertCount').textContent=unread.length || '';
  el('markAll').disabled=!unread.length;
  el('alertShowArchived').textContent=alertsShowArchived?'Hide archived notifications':'Show archived notifications';
  el('alertShowArchived').setAttribute('aria-checked',String(alertsShowArchived));
  if (page!=='alerts') return;
  const q=(el('alertSearch').value || '').trim().toLowerCase();
  const matches=a=>{
    if (alertFilters.size && !alertFilters.has(alertFilterKind(a))) return false;
    if (!q) return true;
    return [a.title,a.description,alertDescription(a),describeAlert(a),a.device,a['p.device.name'],a['p.device.mac'],a['p.device.ip'],a.type]
      .filter(Boolean).join(' ').toLowerCase().includes(q);
  };
  syncAlertFilterControls();
  const recent=alerts.filter(a=>!a.read && matches(a));
  const archived=alerts.filter(a=>a.read && matches(a));
  el('alertStatus').textContent=unread.length?unread.length+' unread':alerts.length?'All caught up.':'No alerts yet.';
  el('alertListHeading').textContent='Recent Events';
  el('alertListCount').textContent=String(recent.length);
  const rows=el('alertRows');
  rows.replaceChildren();
  if (recent.length) for (const a of recent) rows.append(renderAlertCard(a, false));
  else rows.append(alertEmptyState(q ? 'No recent events match your search.' :
    alerts.length ? 'No recent events.' : 'No alerts yet.'));
  el('alertArchivedSection').hidden=!alertsShowArchived;
  if (alertsShowArchived) {
    el('alertArchivedCount').textContent=String(archived.length);
    const archivedRows=el('alertArchivedRows');
    archivedRows.replaceChildren();
    if (archived.length) for (const a of archived) archivedRows.append(renderAlertCard(a, true));
    else archivedRows.append(alertEmptyState(q ? 'No archived notifications match your search.' : 'No archived notifications.'));
  }
}
async function refreshAlerts(change) {
  const seq=++alertSeq;
  try {
    if (change && !(await api('/v1/alerts',change)).ok) throw Error();
    if (seq!==alertSeq) return;
    const res=await api('/v1/alerts');
    if (!res.ok) throw Error();
    const list=await res.json();
    if (seq!==alertSeq) return;
    alerts=list;
    const latest=list.find(a=>!a.read);
    if (!latest) el('alertBanner').hidden=true;
    else if (page!=='alerts' && page!=='security-timeline' && page!=='settings' && page!=='devices' && (newest===null || latest.aid>newest)) {
      el('alertMessage').textContent=describeAlert(latest)+' · View notifications';
      el('alertBanner').hidden=false;
    }
    newest=list[0]?.aid || 0;
    drawAlerts();
    if (el('cardNotificationsValue')) el('cardNotificationsValue').textContent = list.length;
  } catch {
    if (seq===alertSeq) el('alertStatus').textContent='Notifications unavailable. Retrying automatically.';
  }
}
el('markAll').onclick=()=>{
  closeAlertMenu();
  if (alerts.some(a=>!a.read)) refreshAlerts({id:alerts[0].aid,through:true});
};
el('alertShowArchived').onclick=()=>{
  alertsShowArchived=!alertsShowArchived;
  closeAlertMenu();
  drawAlerts();
};
el('alertSearch').oninput=drawAlerts;
el('alertMenuToggle').onclick=event=>{
  event.stopPropagation();
  closeAlertFilterMenu();
  const open=el('alertMenu').hidden;
  el('alertMenu').hidden=!open;
  el('alertMenuToggle').setAttribute('aria-expanded',String(open));
};
el('alertFilterToggle').onclick=event=>{
  event.stopPropagation();
  closeAlertMenu();
  const open=el('alertFilterMenu').hidden;
  el('alertFilterMenu').hidden=!open;
  el('alertFilterToggle').setAttribute('aria-expanded',String(open));
};
for (const box of document.querySelectorAll('#alertFilterMenu input[type=checkbox]')) {
  box.onchange=()=>{
    if (box.checked) alertFilters.add(box.value);
    else alertFilters.delete(box.value);
    syncAlertFilterControls();
    drawAlerts();
  };
}
el('alertFilterClear').onclick=()=>{
  alertFilters=new Set();
  syncAlertFilterControls();
  drawAlerts();
};
document.addEventListener('click',event=>{
  if (!el('alertMenu').hidden && !event.target.closest('#alertMenu,#alertMenuToggle')) closeAlertMenu();
  if (!el('alertFilterMenu').hidden && !event.target.closest('#alertFilterMenu,#alertFilterToggle')) closeAlertFilterMenu();
});
document.addEventListener('keydown',event=>{
  if (event.key==='Escape') {
    if (!el('alertMenu').hidden) {
      closeAlertMenu();
      el('alertMenuToggle').focus();
    }
    if (!el('alertFilterMenu').hidden) {
      closeAlertFilterMenu();
      el('alertFilterToggle').focus();
    }
  }
});
el('dismissAlert').onclick=()=>{el('alertBanner').hidden=true;};

let quotaEdit=null,quotaSaving=false;
const quotaState=()=>data.policies?.quotas||{revision:0,rules:[],over:{}};
function quotaSize(n) {
  return n>=1e9?+(n/1e9).toFixed(3)+' GB':+(n/1e6).toFixed(2)+' MB';
}
function renderQuotas() {
  loadTime();
  const state=quotaState(),labels=ruleScopes();
  const list=el('quotaRows');
  list.replaceChildren();
  el('quotaNew').disabled=!data.blocks || quotaSaving || state.rules.length>=64;
  el('quotaStatus').textContent=!data.blocks?'Controls unavailable.':data.quotaError?
    'Could not apply the latest usage. Retrying automatically.':!data.quotaLive?
    'Waiting for LAN Zeek. Usage may be incomplete.':'Monitoring LAN traffic · Alerts at 80%, 90% and 100%.';
  if (!state.rules.length) list.textContent='No quotas set.';
  for (const item of data.quotaUsage||[]) {
    const {scope,period,end,limit,percentage,usage,download,upload,members}=item;
    const article=document.createElement('article'),bar=document.createElement('div');
    bar.className='bar';
    if (percentage>=0.8) article.className='warning';
    const name=document.createElement('strong');
    name.textContent=(labels.get(scope)||scope)+' · '+period;
    bar.append(name);
    const current=state.rules.find(r=>r.scope===scope);
    for (const label of ['Edit','Remove']) {
      const button=document.createElement('button');
      button.textContent=label;
      button.disabled=quotaSaving;
      button.onclick=()=>{
        if (label==='Edit') openQuota(current);
        else if (confirm('Remove this limit? Recorded usage and other restrictions will remain.'))
          saveQuotas(state.revision,state.rules.filter(r=>r!==current),false);
      };
      bar.append(button);
    }
    const line=document.createElement('div');
    const status=!members?'No members':state.over[scope]===end?'Internet paused':percentage>=1?'Pause pending':quotaSize(limit-usage)+' left';
    line.textContent=quotaSize(usage)+' of '+quotaSize(limit)+' · '+status;
    const meter=document.createElement('progress');
    meter.max=limit;
    meter.value=Math.min(usage,limit);
    meter.setAttribute('aria-label',name.textContent);
    const detail=document.createElement('small');
    detail.textContent='Download '+quotaSize(download)+' · Upload '+quotaSize(upload)+' · Resets '+new Date(end).toLocaleString();
    article.append(bar,line,meter,detail);
    list.append(article);
  }
}
function openQuota(existing) {
  const state=quotaState(),choices=ruleScopes();
  quotaEdit={...state,scope:existing?.scope};
  el('quotaTitle').textContent=existing?'Edit quota':'Add quota';
  const select=el('quotaScope');
  select.replaceChildren(new Option('Choose a target',''));
  if (existing&&!choices.has(existing.scope)) choices.set(existing.scope,existing.scope);
  for (const [scope,label] of choices)
    if (existing?.scope===scope || !state.rules.some(r=>r.scope===scope)) select.add(new Option(label,scope));
  select.disabled=!!existing;
  select.value=existing?.scope||'';
  el('quotaPeriod').value=existing?.period||'monthly';
  const mb=existing?.limitMB||10000;
  el('quotaUnit').value=mb%1000?'MB':'GB';
  el('quotaLimit').value=mb%1000?mb:mb/1000;
  el('quotaUnit').onchange();
  el('quotaError').textContent='';
  el('quotaDialog').showModal();
}
el('quotaUnit').onchange=()=>{el('quotaLimit').max=el('quotaUnit').value==='GB'?1000000:1000000000;};
el('quotaNew').onclick=()=>openQuota();
el('quotaCancel').onclick=()=>el('quotaDialog').close();
el('quotaForm').onsubmit=e=>{
  e.preventDefault();
  const rules=quotaEdit.rules.filter(r=>r.scope!==quotaEdit.scope);
  rules.push({scope:el('quotaScope').value,period:el('quotaPeriod').value,
    limitMB:el('quotaLimit').valueAsNumber*(el('quotaUnit').value==='GB'?1000:1)});
  saveQuotas(quotaEdit.revision,rules,true);
};
async function saveQuotas(revision,rules,modal) {
  if (quotaSaving) return;
  quotaSaving=el('quotaForm').inert=true;
  const output=el(modal?'quotaError':'quotaResult');
  try {
    const res=await api('/v1/policy/quotas',{revision,rules});
    if (res.status===401) return session(false);
    if (res.status===409) throw Error('Quotas changed. Refresh and reopen this form.');
    if (!res.ok) throw Error('Could not apply quota. Check the target and limit.');
    el('quotaDialog').close();
    el('quotaResult').textContent='Quotas saved.';
    await refresh();
  } catch (err) { output.textContent=err.message; }
  finally {
    quotaSaving=el('quotaForm').inert=false;
    if (page==='quotas' && data) renderQuotas();
  }
}

let threatSeq=0;
async function refreshThreats(feed) {
  const seq=++threatSeq, rows=el('threatRows'), status=el('threatStatus');
  if (feed) {
    rows.inert=el('threatForm').inert=true;
    status.textContent='Updating subscriptions…';
  }
  try {
    const s=await adRequest(feed?{action:'threatFeed',feed}:{action:'threatStatus'});
    if (seq!==threatSeq) return;
    rows.inert=el('threatForm').inert=s.busy;
    if (s.busy) {
      status.textContent='Updating subscriptions…';
      setTimeout(()=>{ if (seq===threatSeq && page==='protect') refreshThreats(); },1000);
      return;
    }
    status.textContent=s.lastError || 'Failed updates keep the last good copy for up to 72 hours from download.';
    el('threatAdd').disabled=s.subscriptions.length>=8;
    rows.replaceChildren();
    if (!s.subscriptions.length) rows.textContent='No threat subscriptions yet.';
    for (const {id,name,url,count,enabled,interval,updated,failed,expired,next} of s.subscriptions) {
      const item=document.createElement('article'), title=document.createElement('strong');
      title.textContent=name+' · '+count+' IPs · '+(!enabled?'Paused':expired?'Unavailable':'Enabled');
      item.append(title);
      adLabel(item,url);
      adLabel(item,(updated?'Downloaded '+new Date(updated).toLocaleString():'No download yet')+
        (enabled?' · Next check '+new Date(next).toLocaleString():''));
      if (failed) {
        adLabel(item,'Update failed '+new Date(failed).toLocaleString()+(expired?' · No fresh addresses':' · Cached copy retained'));
        item.lastChild.className='feedFailure';
      }
      const bar=document.createElement('div'), select=document.createElement('select');
      bar.className='dnsTools';
      select.setAttribute('aria-label','Refresh frequency for '+name);
      select.add(new Option('Daily','daily'));
      select.add(new Option('Hourly','hourly'));
      select.value=interval;
      select.onchange=()=>refreshThreats({action:'interval',id,interval:select.value});
      bar.append(select);
      adButton(bar,'Refresh',()=>refreshThreats({action:'refresh',id}),false);
      adButton(bar,enabled?'Pause':'Resume',()=>refreshThreats({action:enabled?'pause':'resume',id}),false);
      adButton(bar,'Remove',()=>{
        if (confirm('Remove threat list '+name+'?')) refreshThreats({action:'unsubscribe',id});
      },false);
      item.append(bar);
      rows.append(item);
      if (!s.lastError && url===el('threatUrl').value.trim()) el('threatForm').reset();
    }
  } catch (err) {
    if (seq!==threatSeq) return;
    rows.inert=el('threatForm').inert=false;
    status.textContent=err.message;
  }
}
el('threatForm').onsubmit=e=>{
  e.preventDefault();
  refreshThreats({action:'subscribe',name:el('threatName').value.trim(),url:el('threatUrl').value.trim(),
    interval:el('threatInterval').value});
};
let protectEdit=null;
function renderProtect() {
  const p=data.policies?.protect||{revision:0,targets:[],mode:'monitor'};
  const maps=data.policies?.threatMaps||{};
  const stale=Object.keys(maps).filter(name=>maps[name].stale || !maps[name].ips.length);
  const feed=data.policies?.ipsum;
  el('protectStatus').textContent=!data.blocks?'Device controls unavailable.':
    [p.mode==='block'?(p.targets.length||feed?.length?'Blocking':'No active indicators'):p.mode==='off'?'Off':'Monitoring',
      p.targets.length+(p.targets.length===1?' indicator':' indicators')+' (local)',Array.isArray(feed)?(feed.length?feed.length+' subscription addresses':'No fresh subscription addresses'):'',
      data.quotaLive?'LAN capture live':'Waiting for LAN capture',
      stale.length?'Stale or unresolved names (last addresses retained if available) — '+stale.join(', '):''].filter(Boolean).join(' · ');
  el('protectSave').disabled=!data.blocks;
  if (protectEdit===null) {
    el('protectMode').value=p.mode;
    el('protectTargets').value=p.targets.join('\n');
  }
}
el('protectForm').oninput=()=>{
  protectEdit??=data.policies?.protect?.revision||0;
  el('protectResult').textContent='';
};
el('protectReset').onclick=()=>{
  protectEdit=null;
  el('protectResult').textContent='';
  renderProtect();
};
el('protectForm').onsubmit=async event=>{
  event.preventDefault();
  const result=el('protectResult');
  const revision=protectEdit??(data.policies?.protect?.revision||0);
  const targets=[...new Set(el('protectTargets').value.trim().toLowerCase().split(/\s+/).filter(Boolean))];
  el('protectForm').inert=true;
  try {
    const res=await api('/v1/policy/protect',{revision,targets,mode:el('protectMode').value});
    if (res.status===401) return session(false);
    if (res.status===409) throw Error('List changed. Discard edits to load the current list.');
    if (!res.ok) throw Error(res.status===400?'Check public addresses, domain names and list limits.':'Could not apply protection. Refresh and retry.');
    protectEdit=null;
    await refresh();
    result.textContent='Protection saved.';
  } catch (err) { result.textContent=err.message; }
  finally { el('protectForm').inert=false; }
};

let idsRevision=null;
function renderIntrusion() {
  const p=data.policies?.intrusion||{revision:0,mode:'monitor'};
  if (idsRevision===null) el('idsMode').value=p.mode;
  el('idsSave').disabled=!data.blocks;
  el('idsStatus').textContent=!data.blocks?'Device controls unavailable.':
    [{monitor:'Monitoring',prevent:'Prevention',off:'Off'}[p.mode],
      data.idsLive?'LAN capture live':'Waiting for LAN capture',
      p.mode==='prevent' && data.ipsError?'Could not install all rules. Check the device service journal.':''].filter(Boolean).join(' · ');
  const list=el('idsRules');
  list.replaceChildren();
  for (const rule of data.policies?.containment||[]) {
    if (rule.until<=data.observedAt) continue;
    const device=data.devices.find(d=>d.mac===rule.mac);
    const row=document.createElement('p');
    row.textContent=(device?.name||rule.mac)+' → '+(rule.host||'TCP port '+rule.port)+' · Until '+new Date(rule.until).toLocaleTimeString();
    list.append(row);
  }
  if (!list.childElementCount) list.textContent='No temporary rules.';
}
el('idsMode').onchange=()=>{
  idsRevision??=data.policies?.intrusion?.revision||0;
  el('idsResult').textContent='';
};
el('idsForm').onsubmit=async event=>{
  event.preventDefault();
  const output=el('idsResult');
  const revision=idsRevision??(data.policies?.intrusion?.revision||0);
  el('idsForm').inert=true;
  try {
    const res=await api('/v1/policy/intrusion',{revision,mode:el('idsMode').value});
    if (res.status===401) return session(false);
    if (res.status===409) {
      idsRevision=null;
      await refresh();
      throw Error('Settings changed. Review the current mode and try again.');
    }
    if (!res.ok) throw Error('Could not apply intrusion settings. Check the device service journal.');
    idsRevision=null;
    await refresh();
    output.textContent='Mode saved.';
  } catch (err) { output.textContent=err.message; }
  finally { el('idsForm').inert=false; }
};

const selectedRules=new Set();
let selectedRevision,visibleRules=[],traceRequest=0;
function selectionStatus() {
  const count=selectedRules.size,total=visibleRules.length;
  el('ruleTotal').textContent=count+' of '+total+' selected';
  el('ruleAll').disabled=!total||ruleSaving;
  el('ruleAll').checked=!!total&&count===total;
  el('ruleAll').indeterminate=count>0&&count<total;
  el('applyRules').disabled=!data.blocks||!count||ruleSaving;
}
el('ruleSearch').oninput=el('ruleFilter').onchange=()=>{
  selectedRules.clear();
  renderRules();
};
el('ruleAll').onchange=()=>{
  selectedRules.clear();
  if (el('ruleAll').checked) for (const uid of visibleRules) selectedRules.add(uid);
  renderRules();
};
el('applyRules').onclick=()=>{
  const uids=[...selectedRules],operation=el('ruleOperation').value;
  if (uids.length && confirm('Apply '+operation+' to '+uids.length+' selected rules?'))
    saveRule({revision:selectedRevision,uids,operation});
};

function clearTrace() {
  traceRequest++;
  el('traceResult').replaceChildren();
  const inbound=el('traceMac').value==='firewall';
  el('traceIp').placeholder=inbound?'2001:db8::10':'192.0.2.10';
  for (const id of ['traceProto','tracePort']) {
    el(id).disabled=inbound;
    el(id).closest('label').hidden=inbound;
  }
}
el('traceForm').oninput=clearTrace;
el('traceForm').onsubmit=async event=>{
  event.preventDefault();
  const request=++traceRequest,out=el('traceResult');
  out.textContent='Checking…';
  try {
    const query={mac:el('traceMac').value,ip:el('traceIp').value.trim()};
    if (el('traceNetwork').value) query.network=el('traceNetwork').value;
    if (query.mac!=='firewall') {
      query.protocol=el('traceProto').value;
      query.port=Number(el('tracePort').value);
    }
    const res=await api('/v1/policy/diagnose',query);
    if (request!==traceRequest) return;
    if (res.status===401) return session(false);
    if (res.status===409) throw Error('Administrator policies changed on disk. Reload them before checking.');
    if (!res.ok) throw Error(res.status===400?(el('traceMac').value==='firewall'?'Enter an IPv6 source address.':'Enter a valid IPv4 or IPv6 address and port.'):'Policy check unavailable.');
    const report=await res.json();
    if (request!==traceRequest) return;
    const heading=document.createElement('strong');
    heading.textContent={block:'Blocked by policy',allow:'Allowed by policy',pass:'No matching policy'}[report.decision];
    out.replaceChildren(heading);
    adLabel(out,'Snapshot '+new Date(report.appliedAt).toLocaleString()+' · Rule revision '+report.revision);
    for (const [i,r] of report.matches.entries()) {
      const line=document.createElement('p');
      line.textContent=(i?'Also matches':'First match')+' · '+r.source+' · '+r.action+' · '+r.detail;
      out.append(line);
    }
    for (const note of report.notes) adLabel(out,note);
  } catch (err) { if (request===traceRequest) out.textContent=err.message; }
};

let storageSettings,storageBusy=false;
async function refreshStorage(change) {
  if (storageBusy) return;
  storageBusy=true;
  const message=el('storageStatus');
  message.textContent=change?'Updating storage…':'Loading…';
  el('storageSave').disabled=el('compactStorage').disabled=true;
  try {
    if (change) {
      const response=await api('/v1/storage',change);
      if (response.status===401) return session(false);
      if (!response.ok) throw Error();
      flowPage=0;
    }
    const response=await api('/v1/storage');
    if (response.status===401) return session(false);
    if (!response.ok) throw Error();
    const s=await response.json();
    storageSettings=s;
    el('diskSpace').textContent=s.disk?bytes(s.disk.available)+' available of '+bytes(s.disk.total):'Temporary in-memory storage';
    el('diskWarning').textContent=s.disk?.low?'Low disk space. Check filesystem usage and retention limits.':'';
    el('databaseSize').textContent=bytes(s.bytes);
    el('reusable').textContent=bytes(s.reusable);
    el('storedRows').textContent=s.count.toLocaleString()+' / '+s.rows.toLocaleString();
    el('redisMemory').textContent=bytes(s.redisBytes);
    el('storedAlerts').textContent=s.alerts==null?'—':s.alerts+' / 500';
    el('storageDays').value=s.days;
    el('storageRows').value=s.rows;
    el('storageSave').disabled=false;
    el('compactStorage').disabled=!s.canCompact;
    message.textContent=change?'Storage updated.':'';
  } catch { message.textContent='Storage request failed. Refresh usage before retrying.'; }
  finally { storageBusy=false; }
}
el('storageReload').onclick=()=>refreshStorage();
el('storageForm').onsubmit=event=>{
  event.preventDefault();
  if (!storageSettings) return;
  const days=Number(el('storageDays').value),rows=Number(el('storageRows').value);
  if ((days<storageSettings.days || rows<storageSettings.rows) &&
      !confirm('Permanently delete flow records outside the new limits?')) return;
  refreshStorage({action:'retention',days,rows});
};
el('compactStorage').onclick=()=>{
  if (confirm('Compact the flow database now? Dashboard updates and flow collection may pause while SQLite rewrites the file.'))
    refreshStorage({action:'compact'});
};

let vlanState=null,vlanOriginal=null,vlanBusy=false;
function vlanFields() {
  el('vlanSettings').hidden=el('vlanSettings').disabled=!el('vlanRoute').checked;
}
el('vlanRoute').onchange=vlanFields;
el('vlanGateway').onchange=()=>{
  const parts=el('vlanGateway').value.trim().split('.');
  if (parts.length!==4) return;
  const prefix=parts.slice(0,3).join('.')+'.';
  for (const [id,end] of [['vlanFrom',100],['vlanTo',249]])
    if (!el(id).value || !el(id).value.startsWith(prefix)) el(id).value=prefix+end;
};
function resetVlan() {
  vlanOriginal=null;
  el('vlanForm').reset();
  vlanFields();
  el('vlanCancel').hidden=true;
  el('vlanSave').textContent='Add VLAN';
}
function vlanEdit(v) {
  if (vlanBusy) return;
  vlanOriginal=v.vid;
  el('vlanName').value=v.name;
  el('vlanId').value=v.vid;
  el('vlanEnabled').checked=v.enabled;
  el('vlanRoute').checked=!!v.ipv4;
  el('vlanGateway').value=v.ipv4?.gateway||'';
  el('vlanFrom').value=v.ipv4?.from||'';
  el('vlanTo').value=v.ipv4?.to||'';
  vlanFields();
  el('vlanSave').textContent='Save VLAN';
  el('vlanCancel').hidden=false;
  el('vlanName').focus();
}
async function refreshVlans(change) {
  if (vlanBusy) return;
  vlanBusy=true;
  const status=el('vlanStatus');
  el('vlanSave').disabled=true;
  status.textContent=change?'Applying…':'Checking interfaces…';
  try {
    const reply=await api('/v1/vlans',change);
    if (reply.status===401) return session(false);
    if (reply.status===409) {
      status.textContent='Check VLAN settings and subnet overlap. Remove dependent rules, reservations and routes before disabling, deleting or moving a LAN. Avoid duplicate or overlapping rules and refresh after other edits.';
      return;
    }
    if (!reply.ok) throw Error();
    const state=await reply.json();
    if (el('dashboard').hidden) return;
    vlanState=state;
    resetVlan();
    el('vlanParent').textContent=state.parent;
    el('vlanRows').replaceChildren();
    for (const v of state.items.sort((a,b)=>a.vid-b.vid)) {
      const label=v.status==='enabled'?(v.carrier?'Up':'No carrier'):v.status;
      const pool=v.ipv4?v.ipv4.from+' – '+v.ipv4.to:'—';
      const route=v.ipv4 && v.enabled?(v.online?' · Routed':' · Routing unavailable'):'';
      const actions=row('vlanRows',[v.name,v.vid,v.interface,v.ipv4?.gateway,pool,label+route,bytes(v.rx),bytes(v.tx)]).insertCell();
      const edit=document.createElement('button'),remove=document.createElement('button');
      edit.textContent='Edit';
      edit.onclick=()=>vlanEdit(v);
      remove.textContent='Delete';
      remove.onclick=()=>{
        if (confirm('Delete VLAN '+v.vid+' ('+v.name+')?'))
          refreshVlans({parent:state.parent,revision:state.revision,original:v.vid,item:null});
      };
      actions.append(edit,remove);
    }
    renderSegments(state);
    status.textContent=state.items.length?state.items.length+' of 32 VLANs configured.':'No VLANs configured.';
  } catch { status.textContent='VLAN request failed. Check the parent interface and refresh before retrying.'; }
  finally { vlanBusy=false; el('vlanSave').disabled=!vlanState; }
}
el('vlanCancel').onclick=resetVlan;
el('vlanRefresh').onclick=()=>refreshVlans();
el('vlanForm').onsubmit=event=>{
  event.preventDefault();
  if (!vlanState) return;
  const item={name:el('vlanName').value.trim(),vid:Number(el('vlanId').value),enabled:el('vlanEnabled').checked};
  if (el('vlanRoute').checked) item.ipv4={gateway:el('vlanGateway').value.trim(),
    from:el('vlanFrom').value.trim(),to:el('vlanTo').value.trim()};
  refreshVlans({revision:vlanState.revision,parent:vlanState.parent,original:vlanOriginal,item});
};


function segmentFields() {
  el('segmentPortLabel').hidden=el('segmentPort').disabled=!['tcp','udp'].includes(el('segmentProtocol').value);
  el('segmentAdd').disabled=!el('segmentTo').value || el('segmentFrom').value===el('segmentTo').value;
}
function serviceLabel(r) {
  return r.protocol==='all'?'All IPv4':r.protocol==='icmp'?'Ping':r.protocol.toUpperCase()+' '+r.port;
}
function renderSegments(state) {
  const labels=new Map([[0,'Main LAN']]),online=new Set([0]);
  for (const v of state.items) if (v.enabled && v.ipv4) {
    labels.set(v.vid,v.name+' · VLAN '+v.vid);
    if (v.online && v.status==='enabled') online.add(v.vid);
  }
  el('segmentForm').reset();
  for (const id of ['segmentFrom','segmentTo']) {
    el(id).replaceChildren();
    for (const vid of online) el(id).add(new Option(labels.get(vid),String(vid)));
  }
  el('segmentTo').selectedIndex=online.size>1?1:-1;
  segmentFields();
  const rules=state.access||[];
  el('segmentSummary').textContent=online.size<2?'Bring a routed VLAN online to add access.':
    rules.length?rules.length+' of 64 rules. All other inter-LAN connections are blocked.':'No rules. All LANs are isolated from one another.';
  el('segmentRows').replaceChildren();
  rules.forEach((r,revoke)=>{
    const remove=document.createElement('button');
    remove.textContent='Revoke';
    remove.onclick=()=>refreshVlans({parent:state.parent,revision:state.revision,revoke});
    row('segmentRows',[labels.get(r.from),labels.get(r.to),serviceLabel(r),
      online.has(r.from)&&online.has(r.to)?'Online':'Offline']).insertCell().append(remove);
  });
}
for (const id of ['segmentProtocol','segmentFrom','segmentTo']) el(id).onchange=segmentFields;
el('segmentForm').onsubmit=event=>{
  event.preventDefault();
  if (!vlanState || vlanBusy) return;
  const grant={from:Number(el('segmentFrom').value),to:Number(el('segmentTo').value),
    protocol:el('segmentProtocol').value,port:el('segmentPort').disabled?null:Number(el('segmentPort').value)};
  if (confirm('Allow '+serviceLabel(grant)+' from '+el('segmentFrom').selectedOptions[0].text+
      ' to '+el('segmentTo').selectedOptions[0].text+'?'))
    refreshVlans({parent:vlanState.parent,revision:vlanState.revision,grant});
};

let standbyBusy=false,standbyState=null;
async function loadStandby(change) {
  if (standbyBusy) return;
  standbyBusy=true;
  const status=el('standbyStatus'),select=el('standbyNic'),button=el('standbyApply');
  button.disabled=true;
  try {
    const reply=await api('/v1/standby',change);
    if (reply.status===401) return session(false);
    if (reply.status===409 && change?.backup===null) {
      status.textContent='Remove static routes using this backup first, then refresh.';
      return;
    }
    if (!reply.ok) throw Error();
    const state=await reply.json();
    if (el('dashboard').hidden || page!=='network') return;
    standbyState=state;
    loadWanPolicies();
    const {health,backup,primary,candidates}=state;
    const old=select.value;
    select.replaceChildren();
    if (backup) select.add(new Option(backup,backup));
    else for (const nic of candidates)
      select.add(new Option(nic.name+' · '+nic.gateway,nic.name,false,nic.name===old));
    select.disabled=!!backup || !candidates.length;
    button.textContent=backup?'Disable failover':'Enable failover';
    button.disabled=!backup && !candidates.length;
    el('standbyPrimary').textContent=primary;
    if (!backup) status.textContent=candidates.length?'Off. Choose a backup uplink.':
      'Off. No eligible backup. Configure a separate wired interface in Ubuntu with a higher IPv4 default route metric.';
    else if (!health || Date.now()-health.checkedAt>60000) status.textContent='Waiting for fresh health checks. Check firewalla-standby if this persists.';
    else {
      const quality=ok=>ok?'reachable':'unreachable';
      status.textContent=(health.primaryOK || health.backupOK?'Selected WAN: '+health.active:'Both uplinks unreachable')+
        ' · '+primary+' '+quality(health.primaryOK)+' · '+backup+' '+quality(health.backupOK)+
        ' · Checked '+new Date(health.checkedAt).toLocaleTimeString();
    }
  } catch {
    status.textContent='Failover unavailable. Refresh and check the router and standby services.';
  } finally { standbyBusy=false; }
}
el('standbyRefresh').onclick=()=>loadStandby();
el('standbyForm').onsubmit=e=>{
  e.preventDefault();
  if (!standbyState || standbyBusy) return;
  const previous=standbyState.backup,backup=previous?null:el('standbyNic').value;
  if (confirm(backup?'Allow automatic failover to '+backup+'? This can use metered data.':
      'Disable failover? Connections using the backup may disconnect.')) loadStandby({previous,backup});
};
setInterval(()=>{if (page==='network' && !document.hidden && !el('dashboard').hidden && standbyState?.backup) loadStandby();},15000);

let wanPolicyState=null,wanPolicyBusy=false;
async function loadWanPolicies(rules) {
  if (wanPolicyBusy || !data) return;
  const version=generation,status=el('wanPolicyStatus'),select=el('wanPolicyScope');
  wanPolicyBusy=true;
  el('wanPolicySave').disabled=true;
  try {
    const reply=await api('/v1/policy/routes',rules?{revision:wanPolicyState.revision,rules}:undefined);
    if (reply.status===401) return session(false);
    if (!reply.ok) throw Error([400,409].includes(reply.status)?'Check the target and refresh before retrying.':'Routing preferences unavailable.');
    const {state,backup,health,vlans}=await reply.json();
    if (version!==generation || page!=='network' || el('dashboard').hidden) return;
    wanPolicyState=state;
    const names=ruleScopes(),old=select.value;
    for (const {vid,name} of vlans) names.set('vlan:'+vid,'VLAN '+vid+' · '+name);
    select.replaceChildren(new Option('Choose a target',''));
    for (const [key,label] of names) select.add(new Option(label,key,false,key===old));
    select.disabled=el('wanPolicyLink').disabled=el('wanPolicySave').disabled=!backup;
    el('wanPolicyRows').replaceChildren();
    const rank=s=>s.startsWith('vlan:')?2:s.startsWith('tag:')?1:0;
    let priorGroup;
    for (const r of [...state.rules].sort((a,b)=>rank(a.scope)-rank(b.scope))) {
      const actions=row('wanPolicyRows',[names.get(r.scope)||r.scope,r.wan==='primary'?'Primary':'Backup']).insertCell();
      if (rank(r.scope)===1) {
        if (priorGroup && backup) {
          const previous=priorGroup;
          const up=document.createElement('button');
          up.textContent='Move up';
          up.onclick=()=>loadWanPolicies(state.rules.map(item=>item===r?previous:item===previous?r:item));
          actions.append(up);
        }
        priorGroup=r;
      }
      const remove=document.createElement('button');
      remove.textContent='Remove';
      remove.onclick=()=>loadWanPolicies(state.rules.filter(item=>item!==r));
      actions.append(remove);
    }
    const policy=health?.routingPolicy;
    status.textContent=!backup?'Enable WAN failover first. Saved preferences are paused.':
      policy?.error?'Unable to apply preferences. Check the standby journal.':
      !state.rules.length?'No preferences. Traffic follows automatic failover.':
      !health || Date.now()-health.checkedAt>60000?'Waiting for current WAN health.':
      policy?.revision!==state.revision?'Saved. Waiting for the next WAN check.':
      !policy.available?'Backup unavailable. Using automatic routing.':state.rules.length+' of 64 preferences applied.';
  } catch(err) { status.textContent=err.message; }
  finally { wanPolicyBusy=false; }
}
el('wanPolicyRefresh').onclick=()=>loadWanPolicies();
el('wanPolicyForm').onsubmit=e=>{
  e.preventDefault();
  if (!wanPolicyState || wanPolicyBusy) return;
  const scope=el('wanPolicyScope').value,wan=el('wanPolicyLink').value;
  const rules=[...wanPolicyState.rules],i=rules.findIndex(r=>r.scope===scope);
  if (i<0 && rules.length>=64) { el('wanPolicyStatus').textContent='Remove a preference before adding another.'; return; }
  rules[i<0?rules.length:i]={scope,wan};
  loadWanPolicies(rules);
};

let addressState=null,addressBusy=false;
function drawAddressing(state) {
  const {links,reservations,routes}=state;
  const byName=new Map(links.map(l=>[l.lan,l]));
  const names=new Map(data.devices.map(d=>[d.mac,d.name]));
  const devices=el('reservationDevice');
  devices.replaceChildren(new Option('Manual entry',''));
  for (const d of data.devices) if (byName.has(data.interfaces.find(i=>i.uuid===d.intf && i.type==='lan')?.name))
    devices.add(new Option(d.name+' · '+d.ip,d.mac));
  for (const id of ['reservationLan','staticLan']) {
    const select=el(id),old=select.value;
    select.replaceChildren();
    for (const l of links) if (l.online && (id==='staticLan'||!l.wanOnly))
      select.add(new Option(l.label+' · '+l.network,l.lan,false,l.lan===old));
  }
  const remove=(tr,kind,index,label)=>{
    const button=document.createElement('button');
    button.textContent='Remove';
    button.onclick=()=>{if (confirm('Remove '+label+'?')) loadAddressing({kind,index,item:null,revision:state.revision});};
    tr.insertCell().append(button);
  };
  el('reservationRows').replaceChildren();
  reservations.forEach((r,i)=>{
    const p=byName.get(r.lan);
    remove(row('reservationRows',[p?.label||r.lan,names.get(r.mac),r.mac,r.ip,
      p?.ready?'Ready':p?.online?'Reboot pending':'Offline']),'reservations',i,'reservation for '+r.ip);
  });
  el('staticRows').replaceChildren();
  routes.forEach((r,i)=>remove(row('staticRows',[r.dst,byName.get(r.lan)?.label||r.lan,r.via,
    r.active?'Active':'Inactive']),'routes',i,'route to '+r.dst));
  const pending=links.some(l=>!l.wanOnly && l.online && !l.ready);
  el('reservationStatus').textContent=reservations.length+' of 512 reservations.'+
    (pending?' Reboot once to activate reservations on upgraded networks.':'');
  el('staticStatus').textContent=routes.length+' of 64 static routes.';
}
async function loadAddressing(edit) {
  if (addressBusy) return;
  addressBusy=true;
  el('reservationSave').disabled=el('staticSave').disabled=true;
  const status=el(edit?.kind==='routes'?'staticStatus':'reservationStatus');
  try {
    const reply=await api('/v1/addressing',edit);
    if (reply.status===401) return session(false);
    if (page!=='addressing'||el('dashboard').hidden) return;
    if (reply.status===409) {status.textContent=(await reply.json()).error+'. Refresh and try again.';return;}
    if (!reply.ok) throw Error();
    addressState=await reply.json();
    if (edit) el(edit.kind==='routes'?'staticForm':'reservationForm').reset();
    drawAddressing(addressState);
  } catch { status.textContent='Unable to update addressing. Check the network service and refresh.'; }
  finally {
    el('reservationSave').disabled=!addressState||!el('reservationLan').value;
    el('staticSave').disabled=!addressState||!el('staticLan').value;
    addressBusy=false;
  }
}
el('addressRefresh').onclick=()=>loadAddressing();
el('reservationDevice').onchange=()=>{
  const d=data.devices.find(d=>d.mac===el('reservationDevice').value);
  el('reservationMac').value=d?.mac||'';
  el('reservationIp').value=d?.ip||'';
  if (d) el('reservationLan').value=data.interfaces.find(i=>i.uuid===d.intf)?.name||'';
};
el('reservationForm').onsubmit=e=>{
  e.preventDefault();
  if (addressState) loadAddressing({revision:addressState.revision,kind:'reservations',index:null,
    item:{lan:el('reservationLan').value,mac:el('reservationMac').value.trim().toUpperCase(),ip:el('reservationIp').value.trim()}});
};
el('staticForm').onsubmit=e=>{
  e.preventDefault();
  if (addressState) loadAddressing({revision:addressState.revision,kind:'routes',index:null,
    item:{lan:el('staticLan').value,dst:el('staticDst').value.trim(),via:el('staticVia').value.trim()}});
};

let exposureRequest=0;
async function loadExposure() {
  const seq=++exposureRequest,status=el('exposureStatus'),groups=el('exposureGroups');
  groups.hidden=true;
  status.textContent='Reading local evidence…';
  try {
    const reply=await api('/v1/exposure');
    if (reply.status===401) return session(false);
    if (!reply.ok) throw Error();
    const {at,capture,forwards,synced,traffic,leases}=await reply.json();
    if (seq!==exposureRequest||page!=='nat'||el('dashboard').hidden) return;
    const time=ms=>new Date(ms).toLocaleString();
    const port=r=>r.protocol.toUpperCase()+' '+r.dport;
    function show(id,label,rows) {
      const body=el(id+'Evidence');
      el(id+'Summary').textContent=label+' · '+(rows?.length??'Unavailable');
      body.replaceChildren();
      body.closest('table').hidden=!rows?.length;
      for (const values of rows||[]) {
        const tr=body.insertRow();
        for (const value of values) tr.insertCell().textContent=value;
      }
    }
    status.textContent=[time(at),capture?'Zeek on '+capture:'Live capture unavailable',
      synced===false?'Saved NAT rules differ from runtime':''].filter(Boolean).join(' · ');
    show('forward','Configured forwards',forwards?.map(r=>[port(r),r.source||'Any WAN source',
      r.lan+' · '+r.toIP+':'+r.toPort,r.enabled?'Enabled':'Disabled']));
    show('traffic',traffic?.total>100?'Observed inbound · latest 100 of '+traffic.total+' endpoints, showing':'Observed inbound endpoints',
      traffic?.items.map(r=>[(r.target==='self'?'Firewall · ':'')+r.ip+' · '+r.protocol.toUpperCase()+' '+r.port,
        r.lan,r.remote,r.count,time(r.lastSeen)]));
    const coverage={read:'checked',missing:'no lease file',unavailable:'unavailable',invalid:'invalid interface',partial:'partial results'};
    el('leaseCoverage').textContent=leases?.length?'Local files only · '+leases.map(l=>l.lan+' — '+coverage[l.status]).join(' · '):'No LAN lease sources available.';
    show('lease','Detected UPnP mappings',leases?.some(l=>['read','partial'].includes(l.status))?
      leases.flatMap(l=>l.items.map(r=>[port(r),r.toIP+':'+r.toPort,l.lan,r.expiresAt?time(r.expiresAt):'No expiry'])):null);
    groups.hidden=false;
  } catch { if (seq===exposureRequest) status.textContent='Unable to read inbound evidence. Refresh to retry.'; }
}
el('exposureRefresh').onclick=loadExposure;

let natState=null,natBusy=false;
function drawNat({items,links,revision,synced}) {
  for (const id of ['natLan','natFrom','natWan']) {
    const select=el(id),old=select.value;
    select.replaceChildren();
    for (const l of links) if (!!l.wanOnly===(id==='natWan'))
      select.add(new Option(l.label+' · '+(l.network||l.lan),l.lan,false,l.lan===old));
  }
  el('natStatus').textContent=!synced?'Saved rules differ from runtime. Check the primary WAN and reapply affected rules.':
    items.length?'':'No custom rules. Automatic masquerading is on.';
  const rows=el('natRows');
  rows.replaceChildren();
  items.forEach((r,index)=>{
    const tr=rows.insertRow(),forward=r.type==='forward';
    const title=forward?'Primary WAN · '+r.protocol.toUpperCase()+' '+r.dport:'No NAT · '+r.wan;
    const source=forward?(r.source||'Any WAN source')+(r.loopback?' + same LAN':''):r.lan;
    const target=forward?r.lan+' · '+r.toIP+':'+r.toPort:r.dst;
    for (const value of [title,source,target,r.enabled?'Enabled':'Disabled']) tr.insertCell().textContent=value;
    const actions=tr.insertCell();
    for (const [name,item] of [[r.enabled?'Disable':'Enable',!r.enabled],['Remove',null]]) {
      const button=document.createElement('button');
      button.textContent=name;
      button.onclick=()=>{
        if (item===false||confirm(name+' '+title+' from '+source+' to '+target+'?'))
          loadNat({revision,index,item});
      };
      actions.append(button);
    }
  });
}
async function loadNat(edit) {
  if (natBusy) return;
  natBusy=true;
  if (!edit) loadExposure();
  el('natSave').disabled=el('natAdd').disabled=true;
  const status=el('natStatus');
  try {
    const reply=await api('/v1/nat',edit);
    if (reply.status===401) return session(false);
    if (page!=='nat'||el('dashboard').hidden) return;
    if (reply.status===409) { status.textContent=(await reply.json()).error+'. Refresh and try again.'; return; }
    if (!reply.ok) throw Error();
    natState=await reply.json();
    if (edit?.index===null) el(edit.item.type==='forward'?'natForm':'bypassForm').reset();
    drawNat(natState);
    if (edit) loadExposure();
  } catch { status.textContent='Unable to load NAT settings. Check the network service and refresh.'; }
  finally { natBusy=false; el('natSave').disabled=el('natAdd').disabled=!natState; }
}
el('natRefresh').onclick=()=>loadNat();
el('natForm').onsubmit=e=>{
  e.preventDefault();
  if (natState) loadNat({revision:natState.revision,index:null,item:{type:'forward',enabled:false,
    lan:el('natLan').value,protocol:el('natProtocol').value,dport:Number(el('natPort').value),
    source:el('natSource').value.trim(),toIP:el('natIp').value.trim(),toPort:Number(el('natTarget').value),
    loopback:el('natLoop').checked}});
};
el('bypassForm').onsubmit=e=>{
  e.preventDefault();
  if (natState) loadNat({revision:natState.revision,index:null,item:{type:'bypass',enabled:false,
    lan:el('natFrom').value,wan:el('natWan').value,dst:el('natDst').value.trim()}});
};

let v6State=null,v6Busy=false;
function v6Fields() {
  const mode=el('v6Mode').value;
  el('v6HintLabel').hidden=el('v6Hint').disabled=mode!=='auto';
  el('v6PrefixLabel').hidden=el('v6Prefix').disabled=mode!=='static';
  el('v6Prefix').required=mode==='static';
  el('v6WanFields').hidden=mode!=='static';
  el('v6Vlans').hidden=mode==='off';
}
function drawIPv6({settings:s,pending,running,networks,available,upstream}) {
  el('v6Mode').value=s.mode;
  el('v6Dns').checked=s.dns;
  el('v6Hint').value=s.hint;
  el('v6Prefix').value=s.prefix;
  el('v6WanAddress').value=s.wanAddress;
  el('v6WanGateway').value=s.wanGateway;
  v6Fields();
  el('v6Status').textContent=pending?'Saved. Reboot to apply addressing. IPv6 forwarding is off until then.':
    !running?s.mode==='off'?'IPv6 forwarding is off.':'IPv6 service inactive. Check the service journal.':
    !upstream?'Waiting for an IPv6 default route on the primary WAN.':
    !networks.length?'Waiting for a routed IPv6 prefix.':'IPv6 routing is active.';
  const nets=el('v6Networks'),links=el('v6Lan'),vlans=el('v6Vlans');
  nets.replaceChildren();
  links.replaceChildren();
  vlans.replaceChildren();
  for (const p of networks) {
    const label=p.vid?'VLAN '+p.vid:'Main LAN';
    const line=document.createElement('p');
    line.textContent=label+' · '+p.network+' · Gateway '+p.gateway;
    nets.append(line);
    links.add(new Option(label,p.vid));
  }
  for (const v of available) {
    const label=document.createElement('label'),slot=document.createElement('input');
    slot.type='number'; slot.min=1; slot.max=65535; slot.dataset.vid=v.vid;
    slot.value=s.vlans.find(x=>x.vid===v.vid)?.slot??'';
    label.append(v.name+' · VLAN '+v.vid+' ',slot);
    vlans.append(label);
  }
  el('v6Rules').replaceChildren();
  s.rules.forEach((r,index)=>{
    const tr=el('v6Rules').insertRow(),button=document.createElement('button');
    for (const value of [r.direction==='in'?'Allow inbound':'Block outbound',r.host,r.remote||'Any',r.protocol.toUpperCase()+' '+r.port])
      tr.insertCell().textContent=value;
    button.textContent='Remove';
    button.onclick=()=>{if (confirm('Remove this IPv6 rule?')) loadIPv6({...s,rules:s.rules.filter((_,i)=>i!==index)});};
    tr.insertCell().append(button);
  });
}
async function loadIPv6(edit) {
  if (v6Busy) return;
  v6Busy=true;
  el('v6Add').disabled=el('v6Save').disabled=true;
  el('v6Error').textContent='';
  try {
    const reply=await api('/v1/ipv6',edit);
    if (reply.status===401) return session(false);
    if (page!=='ipv6'||el('dashboard').hidden) return;
    if (reply.status===409) {el('v6Error').textContent=(await reply.json()).error;return;}
    if (!reply.ok) throw Error();
    v6State=await reply.json();
    if (edit) el('v6RuleForm').reset();
    drawIPv6(v6State);
  } catch { el('v6Error').textContent='IPv6 update failed. Check the network service and refresh.'; }
  finally {
    v6Busy=false;
    el('v6Save').disabled=!v6State;
    el('v6Add').disabled=!v6State?.networks.length||v6State.pending;
  }
}
el('v6Refresh').onclick=()=>loadIPv6();
el('v6Mode').onchange=v6Fields;
el('ipv6Form').onsubmit=e=>{
  e.preventDefault();
  if (!v6State) return;
  const mode=el('v6Mode').value,s=v6State.settings;
  if (!confirm('Save IPv6 addressing for reboot? Changes stop current IPv6 forwarding immediately.')) return;
  const vlans=mode==='off'?[]:[...el('v6Vlans').querySelectorAll('input')].filter(i=>i.value)
    .map(i=>({vid:Number(i.dataset.vid),slot:Number(i.value)}));
  loadIPv6({...s,mode,dns:mode!=='off'&&el('v6Dns').checked,prefix:mode==='static'?el('v6Prefix').value.trim():'',
    wanAddress:mode==='static'?el('v6WanAddress').value.trim():'',
    wanGateway:mode==='static'?el('v6WanGateway').value.trim():'',
    hint:mode==='auto'?Number(el('v6Hint').value):s.hint,vlans});
};
el('v6RuleForm').onsubmit=e=>{
  e.preventDefault();
  if (!v6State) return;
  const s=v6State.settings,rule={direction:el('v6Direction').value,vid:Number(el('v6Lan').value),
    host:el('v6Host').value.trim().toLowerCase(),remote:el('v6Remote').value.trim(),
    protocol:el('v6Protocol').value,port:Number(el('v6Port').value)};
  if (rule.direction==='in'&&!confirm('Allow '+(rule.remote||'any WAN source')+' to reach '+rule.host+' on '+rule.protocol+' '+rule.port+'?')) return;
  loadIPv6({...s,rules:[...s.rules,rule]});
};

let localDnsState=null,localDnsBusy=false;
const upstreamFields=['upstream1','upstream2','upstream3'];
function drawLocalDns({revision,records,servers,active,pending,provider}) {
  const devices=el('localDnsDevice'),rows=el('localDnsRows');
  devices.replaceChildren(new Option('Manual entry',''));
  for (const d of data.devices) if (d.ip) devices.add(new Option(d.name+' · '+d.ip,d.ip));
  rows.replaceChildren();
  records.forEach(({name,ip},index)=>{
    const tr=rows.insertRow();
    for (const value of [name,ip.includes(':')?'AAAA':'A',ip]) tr.insertCell().textContent=value;
    const remove=document.createElement('button');
    remove.textContent='Remove';
    remove.onclick=()=>{
      if (confirm('Remove '+name+' → '+ip+'?')) loadLocalDns({revision,index,item:null});
    };
    tr.insertCell().append(remove);
  });
  el('localDnsStatus').textContent=pending?'Reboot to finish attaching the saved DNS settings.':
    records.length?records.length+' of 128 records':'No local records yet.';
  upstreamFields.forEach((id,i)=>{el(id).value=servers[i]||'';});
  el('localDnsActive').textContent=provider==='off'?'Active upstreams · '+active.join(', '):
    'Selected upstream · '+provider+'. Choose Router DNS to use saved servers.';
}
async function loadLocalDns(edit) {
  if (localDnsBusy) return;
  localDnsBusy=true;
  const upstream=edit?.index==='servers';
  const status=el(upstream?'upstreamStatus':'localDnsStatus');
  el('localDnsSave').disabled=el('upstreamSave').disabled=true;
  el('upstreamStatus').textContent='';
  try {
    const reply=await api('/v1/localDns',edit);
    if (reply.status===401) return session(false);
    if (page!=='local-dns'||el('dashboard').hidden) return;
    if (reply.status===409) {status.textContent=(await reply.json()).error;return;}
    if (!reply.ok) throw Error();
    localDnsState=await reply.json();
    if (edit&&!upstream) el('localDnsForm').reset();
    drawLocalDns(localDnsState);
    if (upstream) status.textContent=localDnsState.servers.length?'DNS servers saved.':'Router defaults saved.';
  } catch { status.textContent='DNS update failed. Refresh to check the current settings.'; }
  finally { localDnsBusy=false; el('localDnsSave').disabled=el('upstreamSave').disabled=!localDnsState; }
}
el('localDnsDevice').onchange=e=>{el('localDnsIp').value=e.target.value;};
el('localDnsRefresh').onclick=()=>loadLocalDns();
el('localDnsForm').onsubmit=e=>{
  e.preventDefault();
  if (localDnsState) loadLocalDns({revision:localDnsState.revision,index:null,
    item:{name:el('localDnsName').value.trim(),ip:el('localDnsIp').value.trim()}});
};
el('upstreamForm').onsubmit=e=>{
  e.preventDefault();
  const item=upstreamFields.map(id=>el(id).value.trim()).filter(Boolean);
  if (localDnsState&&confirm(item.length?'Use these DNS servers when DoH is off? '+item.join(', '):'Restore router DNS defaults?'))
    loadLocalDns({revision:localDnsState.revision,index:'servers',item});
};

let wgState=null,wgBusy=false;
function drawWg({settings:s,publicKey,lan,dns,running,stats}) {
  el('wgStatus').textContent=running?'Listening on primary WAN · UDP '+s.listenPort:
    s.enabled?'Server failed to start. Disable and check the router journal.':'Server off';
  el('wgToggle').textContent=s.enabled?'Disable server':'Enable server';
  el('wgPublic').value=publicKey||'';
  el('wgAddress').value=s.address;
  el('wgPort').value=s.listenPort;
  el('wgEndpoint').value=s.endpoint;
  el('wgPeers').replaceChildren();
  el('wgHint').hidden=el('wgTemplate').hidden=true;
  s.peers.forEach((peer,i)=>{
    const tr=el('wgPeers').insertRow(),info=stats[peer.publicKey];
    for (const text of [peer.name,peer.ip,peer.internet?'LAN + internet':'LAN',
      info?.last?new Date(info.last*1000).toLocaleString():'—',info?bytes(info.rx)+' / '+bytes(info.tx):'—'])
      tr.insertCell().textContent=text;
    const actions=tr.insertCell(),show=document.createElement('button'),remove=document.createElement('button');
    show.textContent='Settings';
    show.onclick=()=>{
      el('wgHint').hidden=el('wgTemplate').hidden=false;
      el('wgTemplate').value=['[Interface]','PrivateKey = <keep your device private key>','Address = '+peer.ip+'/32',
        'DNS = '+dns,'','[Peer]','PublicKey = '+publicKey,'Endpoint = '+(s.endpoint||'<WAN address>')+':'+s.listenPort,
        'AllowedIPs = '+(peer.internet?'0.0.0.0/0':lan),'PersistentKeepalive = 25'].join('\n');
    };
    remove.textContent='Revoke';
    remove.onclick=()=>{if (confirm('Revoke '+peer.name+'? Removing the last peer disables the server.')) loadWg('remove',i);};
    actions.append(show,remove);
  });
}
async function loadWg(action,value) {
  if (wgBusy) return;
  wgBusy=true;
  el('wgAdd').disabled=el('wgToggle').disabled=el('wgSave').disabled=true;
  const status=el('wgError');
  status.textContent='';
  try {
    const reply=await api('/v1/wgServer',action?{revision:wgState.settings.revision,action,value}:undefined);
    if (reply.status===401) return session(false);
    if (page!=='wireguard'||el('dashboard').hidden) return;
    if (reply.status===409) {status.textContent=(await reply.json()).error;return;}
    if (!reply.ok) throw Error();
    wgState=await reply.json();
    if (action==='add') el('wgPeerForm').reset();
    drawWg(wgState);
  } catch { status.textContent='WireGuard update failed. Refresh and check the network service journal.'; }
  finally {
    wgBusy=false;
    el('wgSave').disabled=!wgState;
    el('wgToggle').disabled=!wgState?.settings.peers.length;
    el('wgAdd').disabled=!wgState?.publicKey;
  }
}
el('wgRefresh').onclick=()=>loadWg();
el('wgToggle').onclick=()=>{
  const enable=!wgState.settings.enabled;
  if (confirm(enable?'Open UDP '+wgState.settings.listenPort+' on the primary WAN for these peers?':'Disconnect peers and close the server?'))
    loadWg('enable',enable);
};
el('wgServerForm').onsubmit=e=>{
  e.preventDefault();
  if (wgState&&(!wgState.settings.enabled||confirm('Reconfigure the running server and reconnect peers?')))
    loadWg('save',{address:el('wgAddress').value.trim(),listenPort:Number(el('wgPort').value),endpoint:el('wgEndpoint').value.trim()});
};
el('wgPeerForm').onsubmit=e=>{
  e.preventDefault();
  if (wgState&&(!wgState.settings.enabled||confirm('Grant this peer access and reconnect existing peers?')))
    loadWg('add',{name:el('wgName').value.trim(),publicKey:el('wgPeerKey').value.trim(),
      ip:el('wgIp').value.trim(),internet:el('wgInternet').checked});
};

function peerStatus(recent,info) {
  return (recent?'Recent handshake':'No recent handshake')+(info?.last?' · '+new Date(info.last*1000).toLocaleString():'')+
    (info?' · Received '+bytes(info.rx)+' · Sent '+bytes(info.tx):'');
}
let siteState=null,siteBusy=false;
async function loadSite(action,value) {
  if (siteBusy) return;
  siteBusy=true;
  el('siteToggle').disabled=el('siteKey').disabled=el('siteFields').disabled=true;
  const error=el('siteError');
  error.textContent='';
  try {
    const reply=await api('/v1/wgSite',action?{revision:siteState.settings.revision,action,value}:undefined);
    if (reply.status===401) return session(false);
    if (page!=='site-to-site'||el('dashboard').hidden) return;
    if (reply.status===409) {error.textContent=(await reply.json()).error;return;}
    if (!reply.ok) throw Error();
    siteState=await reply.json();
    const {settings:s,lan,publicKey,running,stats,recent}=siteState;
    el('siteLan').value=lan;
    el('siteLocal').value=publicKey||'';
    el('siteListen').value=s.listenPort;
    el('siteEndpoint').value=s.endpoint;
    el('sitePort').value=s.port;
    el('siteRemote').value=s.remote;
    el('sitePeer').value=s.publicKey;
    el('siteStatus').textContent=running?peerStatus(recent,stats[s.publicKey]):
      s.enabled?'Site failed to start. Disconnect and review the network journal.':'Site off';
    el('siteToggle').textContent=s.enabled?'Disconnect':'Connect';
    el('siteKey').hidden=!!publicKey;
  } catch {error.textContent='Site update failed. Refresh and check the network service journal.';}
  finally {
    siteBusy=false;
    el('siteFields').disabled=!siteState?.publicKey||siteState.settings.enabled;
    el('siteKey').disabled=!siteState||!!siteState.publicKey;
    el('siteToggle').disabled=!siteState?.settings.enabled&&(!siteState?.publicKey||!siteState.settings.publicKey);
  }
}
el('siteRefresh').onclick=()=>loadSite();
el('siteKey').onclick=()=>loadSite('key',true);
el('siteToggle').onclick=()=>{
  const s=siteState.settings;
  if (confirm(s.enabled?'Disconnect and remove the site route and fallback protection?':
    'Allow two-way IPv4 access between '+siteState.lan+' and saved site '+s.remote+' over UDP '+s.listenPort+'?'))
    loadSite('enable',!s.enabled);
};
el('siteForm').onsubmit=e=>{
  e.preventDefault();
  if (siteState) loadSite('save',{remote:el('siteRemote').value.trim(),endpoint:el('siteEndpoint').value.trim(),
    port:Number(el('sitePort').value),listenPort:Number(el('siteListen').value),publicKey:el('sitePeer').value.trim()});
};
let wcState=null,wcBusy=false;
async function loadClient(action,value) {
  if (wcBusy) return;
  wcBusy=true;
  el('wcToggle').disabled=el('wcKey').disabled=el('wcFields').disabled=true;
  const error=el('wcError');
  error.textContent='';
  try {
    const reply=await api('/v1/wgClient',action?{revision:wcState.settings.revision,action,value}:undefined);
    if (reply.status===401) return session(false);
    if (page!=='wireguard'||el('dashboard').hidden) return;
    if (reply.status===409) {error.textContent=(await reply.json()).error;return;}
    if (!reply.ok) throw Error();
    wcState=await reply.json();
    const {settings:s,publicKey,running,stats,recent}=wcState;
    const info=stats[s.publicKey];
    el('wcLocal').value=publicKey||'';
    el('wcAddress').value=s.address;
    el('wcEndpoint').value=s.endpoint;
    el('wcPort').value=s.port;
    el('wcRemote').value=s.publicKey;
    el('wcKeep').value=s.keepalive;
    el('wcRoutes').value=s.allowedIPs.join(', ');
    el('wcStatus').textContent=running?peerStatus(recent,info):
      s.enabled?'Client failed to start. Disconnect and check the network journal.':'Client off';
    el('wcToggle').textContent=s.enabled?'Disconnect':'Connect';
    el('wcKey').hidden=!!publicKey;
  } catch {error.textContent='Client update failed. Refresh and check the network service journal.';}
  finally {
    wcBusy=false;
    el('wcFields').disabled=!wcState?.publicKey||wcState.settings.enabled;
    el('wcKey').disabled=!wcState||!!wcState.publicKey;
    el('wcToggle').disabled=!wcState?.settings.enabled&&(!wcState?.publicKey||!wcState.settings.publicKey);
  }
}
el('wcRefresh').onclick=()=>loadClient();
el('wcKey').onclick=()=>loadClient('key',true);
el('wcToggle').onclick=()=>{
  const s=wcState.settings;
  if (confirm(s.enabled?'Disconnect WireGuard? VPN devices use WAN unless the kill switch is on.':
      'Route main LAN traffic for '+s.allowedIPs.join(', ')+' through '+s.endpoint+'? This takes effect before the first handshake.'))
    loadClient('enable',!s.enabled);
};
el('wgClientForm').onsubmit=e=>{
  e.preventDefault();
  if (wcState) loadClient('save',{address:el('wcAddress').value.trim(),endpoint:el('wcEndpoint').value.trim(),
    port:Number(el('wcPort').value),publicKey:el('wcRemote').value.trim(),keepalive:Number(el('wcKeep').value),
    allowedIPs:el('wcRoutes').value.split(',').map(s=>s.trim())});
};

let ovState=null,ovBusy=false;
async function loadOpenvpn(role,action,value) {
  if (ovBusy) return;
  ovBusy=true;
  const buttons=['ovServerToggle','ovClientToggle','ovSave','ovSaveClient'];
  for (const id of buttons) el(id).disabled=true;
  const error=el('ovError');
  error.textContent='';
  try {
    const reply=await api('/v1/openvpn',action?{revision:ovState.revision,role,action,value}:undefined);
    if (reply.status===401) return session(false);
    if (page!=='openvpn'||el('dashboard').hidden) return;
    if (reply.status===409) {error.textContent=(await reply.json()).error;return;}
    if (!reply.ok) throw Error();
    ovState=await reply.json();
    const {server:s,client:c,status}=ovState;
    el('ovServerStatus').textContent=!s.enabled?'Server off':status.server.ip?'Listening on UDP '+s.listenPort:'Starting or unavailable. Refresh to check.';
    el('ovClientStatus').textContent=(c.remote||'No profile')+' · '+(!c.enabled?'Client off':status.client.ip?
      'Tunnel up at '+status.client.ip:'Connecting or unavailable. Refresh to check.');
    el('ovServerToggle').textContent=s.enabled?'Disable server':'Enable server';
    el('ovClientToggle').textContent=c.enabled?'Disconnect':'Connect';
    el('ovHost').value=s.endpoint;
    el('ovAddress').value=s.address;
    el('ovPort').value=s.listenPort;
    el('ovInternet').checked=s.internet;
    for (const id of ['ovHost','ovAddress','ovPort']) el(id).disabled=s.enabled||!!s.peers.length;
    el('ovInternet').disabled=s.enabled;
    el('ovRoutes').disabled=c.enabled;
    el('ovRoutes').value=c.allowedIPs.join(', ');
    el('ovPeers').replaceChildren();
    for (const p of s.peers) {
      const row=el('ovPeers').insertRow(),button=document.createElement('button');
      for (const text of [p.name,p.ip,status.server.connected.includes(p.cn)?'Connected':'Offline']) row.insertCell().textContent=text;
      button.textContent='Revoke';
      button.onclick=()=>{if (confirm('Revoke '+p.name+' and disconnect active peers?')) loadOpenvpn('server','revoke',p.cn);};
      row.insertCell().append(button);
    }
  } catch {error.textContent='OpenVPN update failed. Refresh and check the service journal.';}
  finally {
    ovBusy=false;
    el('ovSave').disabled=!ovState||ovState.server.enabled;
    el('ovSaveClient').disabled=!ovState?.client.remote||ovState.client.enabled;
    el('ovServerToggle').disabled=!ovState?.server.peers.length;
    el('ovClientToggle').disabled=!ovState?.client.remote;
  }
}
el('ovRefresh').onclick=()=>loadOpenvpn();
el('ovServerForm').onsubmit=e=>{
  e.preventDefault();
  if (ovState) loadOpenvpn('server','save',{address:el('ovAddress').value.trim(),listenPort:Number(el('ovPort').value),
    endpoint:el('ovHost').value.trim(),internet:el('ovInternet').checked});
};
el('ovClientForm').onsubmit=e=>{
  e.preventDefault();
  if (ovState) loadOpenvpn('client','save',{allowedIPs:el('ovRoutes').value.split(',').map(s=>s.trim())});
};
el('ovServerToggle').onclick=()=>{
  const s=ovState.server;
  if (confirm(s.enabled?'Disconnect peers and close the server?':'Open UDP '+s.listenPort+' on the primary WAN?'))
    loadOpenvpn('server','enable',!s.enabled);
};
el('ovClientToggle').onclick=()=>{
  const c=ovState.client;
  if (confirm(c.enabled?'Disconnect OpenVPN? VPN devices use WAN unless the kill switch is on.':'Route main LAN traffic for '+c.allowedIPs.join(', ')+' through '+c.remote+'?'))
    loadOpenvpn('client','enable',!c.enabled);
};

let vpnState=null,vpnBusy=false,vpnTarget='';
const vpnLabel=use=>use?'Active VPN':'Normal WAN';
function vpnSelection() {
  const scope=el('vpnRouteScope').value;
  if (!scope||!vpnState) {el('vpnRouteHint').textContent='';return;}
  const direct=vpnState.rules.find(r=>r.scope===scope);
  const match=direct||vpnState.rules.find(r=>groupState().items.some(g=>'tag:'+g.uid===r.scope&&g.members.includes(scope)));
  const via=match?Boolean(match.state):vpnState.defaultVpn;
  el('vpnRouteLink').value=via?'vpn':'wan';
  el('vpnRouteHint').textContent='Current preference · '+vpnLabel(via)+' · '+
    (direct?'Explicit rule':match?'From '+ruleScopes().get(match.scope):'Default');
}
async function loadVpnRoutes(update) {
  if (vpnBusy||!data) return;
  const version=generation,error=el('vpnRouteError'),select=el('vpnRouteScope');
  vpnBusy=true;
  el('vpnKill').disabled=el('vpnRouteSave').disabled=el('vpnDefaultSave').disabled=true;
  error.textContent='';
  try {
    const reply=await api('/v1/policy/vpn-routes',update);
    if (reply.status===401) return session(false);
    if (!reply.ok) throw Error([400,409].includes(reply.status)?'Refresh and check the device or group.':'VPN routing unavailable. Check the policy service.');
    const {state,client,prefixes,applied}=await reply.json();
    if (version!==generation||page!=='vpn-routing'||el('dashboard').hidden) return;
    vpnState=state;
    el('vpnRouteStatus').textContent=!applied?'Saved rules differ from firewall state. Reapply the default and check security.':
      client?client+' interface up · '+prefixes.join(', '):'No active client. Rules are saved for the next connection.';
    el('vpnKill').setAttribute('aria-checked',String(!!state.strictVPN));
    el('vpnKill').textContent=state.strictVPN?'On · Turn off':'Off · Turn on';
    el('vpnKillStatus').textContent=!applied?'Protection unverified. Reapply the routing default and run the security check.':
      !state.strictVPN?'Off. VPN devices may use WAN when the tunnel stops.':
      !state.defaultVpn&&!state.rules.some(r=>r.state)?'On. No devices or groups are assigned to Active VPN.':
      client?'On. Non-tunnel forwarding is blocked for VPN devices.':
      'On. No active tunnel. Forwarding is blocked for VPN devices.';
    el('vpnDefault').value=state.defaultVpn?'vpn':'wan';
    const names=ruleScopes(),selected=vpnTarget||select.value;
    vpnTarget='';
    select.replaceChildren(new Option('Choose a target',''));
    for (const [key,label] of names) select.add(new Option(label,key,false,key===selected));
    vpnSelection();
    el('vpnRouteRows').replaceChildren();
    const isGroup=r=>r.scope.startsWith('tag:');
    let prior;
    for (const r of [...state.rules].sort((a,b)=>Number(isGroup(a))-Number(isGroup(b)))) {
      const actions=row('vpnRouteRows',[names.get(r.scope)||r.scope,vpnLabel(r.state)]).insertCell();
      if (isGroup(r)) {
        if (prior) {
          const previous=prior,up=document.createElement('button');
          up.textContent='Move up';
          up.onclick=()=>loadVpnRoutes({...state,rules:state.rules.map(item=>item===r?previous:item===previous?r:item)});
          actions.append(up);
        }
        prior=r;
      }
      const remove=document.createElement('button');
      remove.textContent='Remove';
      remove.onclick=()=>loadVpnRoutes({...state,rules:state.rules.filter(item=>item!==r)});
      actions.append(remove);
    }
  } catch(err) {
    if (version===generation) {
      error.textContent=err.message;
      el('vpnKillStatus').textContent='Unable to verify protection. Refresh to check.';
    }
  }
  finally {
    vpnBusy=false;
    el('vpnKill').disabled=el('vpnRouteSave').disabled=el('vpnDefaultSave').disabled=!vpnState;
  }
}
el('vpnKill').onclick=()=>{
  if (!vpnState||vpnBusy) return;
  const strictVPN=!vpnState.strictVPN;
  const scope=vpnState.defaultVpn?'all main LAN devices except Normal WAN overrides':'devices and groups assigned to Active VPN';
  const message=strictVPN?'Block forwarding outside the VPN for '+scope+'? Without a connected tunnel they will lose internet access.':
    'Allow VPN devices to use WAN again when the VPN is unavailable?';
  if (confirm(message)) loadVpnRoutes({...vpnState,strictVPN});
};
el('vpnRouteScope').onchange=vpnSelection;
el('vpnRouteRefresh').onclick=()=>loadVpnRoutes();
el('vpnDefaultForm').onsubmit=e=>{
  e.preventDefault();
  const defaultVpn=el('vpnDefault').value==='vpn';
  const warning=vpnState?.strictVPN?(defaultVpn?' The kill switch will block their non-VPN forwarding.':' They will lose kill switch protection.'):'';
  if (vpnState&&confirm('Apply '+vpnLabel(defaultVpn)+' to all main LAN devices without a matching rule?'+warning))
    loadVpnRoutes({...vpnState,defaultVpn});
};
el('vpnRouteForm').onsubmit=e=>{
  e.preventDefault();
  if (!vpnState||vpnBusy) return;
  const scope=el('vpnRouteScope').value,rules=[...vpnState.rules],index=rules.findIndex(r=>r.scope===scope);
  if (index<0&&rules.length>=64) {el('vpnRouteError').textContent='Remove a rule before adding another.';return;}
  rules[index<0?rules.length:index]={scope,state:el('vpnRouteLink').value==='vpn'?true:null};
  loadVpnRoutes({...vpnState,rules});
};

function clearDetail() {
  detailMac=null;
  resetDetail();
}
function resetDetail() {
  detailSeq++;
  el('detailBody').hidden=true;
  for (const id of ['detailName','detailStatus','detailFacts','detailActions','detailApps','detailEvents','detailDown','detailUp','detailTotal'])
    el(id).replaceChildren();
}
function renderDetail(load=true) {
  const mac=detailMac;
  const d=deviceInventory(false,true).find(item=>item.mac===mac);
  if (!d) {
    resetDetail();
    el('detailName').textContent='Device no longer in inventory';
    return;
  }
  const fresh=el('detailBody').hidden;
  el('detailBody').hidden=false;
  el('detailName').textContent=d.name||mac;
  const link=data.interfaces.find(i=>i.uuid===d.intf);
  const groups=groupState().items.filter(g=>g.members.includes(mac)).map(g=>g.name);
  const approved=data.auto?.approved?.includes(mac);
  const status=el('detailStatus'),actions=el('detailActions'),facts=el('detailFacts');
  status.textContent=approved?'Approved':'';
  actions.replaceChildren();
  facts.replaceChildren();
  function field(key,value) {
    const dt=document.createElement('dt'),dd=document.createElement('dd');
    dt.textContent=key;
    dd.textContent=value||'—';
    facts.append(dt,dd);
  }
  field('MAC address',mac);
  field('IPv4',d.ip);
  if (d.ipv6Addr?.length) field('IPv6',[d.ipv6Addr].flat().join(', '));
  field('Network',link && [link.name,link.subnet].filter(Boolean).join(' · '));
  field('Last seen',d.lastActiveTimestamp?new Date(d.lastActiveTimestamp*1000).toLocaleString():d.status);
  field('Groups',groups.join(', ')||'None');
  const det=d.detect||{};
  field('Identity',d.fingerprint?.conflict?'Mixed signals':
    [det.type,det.model||det.brand||d.macVendor,det.os].filter(Boolean).join(' · ')||'Unknown');
  if (d.fingerprint) {
    const button=document.createElement('button');
    button.textContent='View identity';
    button.onclick=()=>showIdentity(d);
    actions.append(button);
  }
  deviceActions(d,actions,status,approved);
  if (!load) return;
  const seq=++detailSeq;
  if (fresh) {
    for (const id of ['detailDown','detailUp','detailTotal']) el(id).textContent='—';
    for (const id of ['detailApps','detailEvents']) el(id).textContent='Loading…';
    el('detailTraffic').hidden=el('detailUsage').hidden=true;
  }
  async function report(path,draw) {
    const res=await api(path).catch(()=>null);
    const info=res?.ok?await res.json().catch(()=>null):null;
    if (seq!==detailSeq) return;
    if (res?.status===401) return session(false);
    draw(info,res?.status);
  }
  function item(list,label,value) {
    const li=document.createElement('li'),meta=document.createElement('small');
    li.textContent=label;
    meta.textContent=value;
    li.append(meta);
    list.append(li);
  }
  const target=encodeURIComponent(mac);
  report('/v1/traffic/24/device/'+target,info=>{
    const total=info?.points.length?info.total:null;
    el('detailDown').textContent=total?bytes(total.download):'—';
    el('detailUp').textContent=total?bytes(total.upload):'—';
    el('detailTotal').textContent=total?bytes(total.download+total.upload):'—';
    el('detailTraffic').hidden=!info;
  });
  report('/v1/app-usage/24/'+target,(info,code)=>{
    const list=el('detailApps');
    el('detailUsage').hidden=!info;
    list.replaceChildren();
    if (!info?.apps.length) list.textContent=info||code===404?'No recorded traffic.':'Report unavailable.';
    else for (const a of info.apps.slice(0,4)) item(list,a.name,bytes(a.upload+a.download));
  });
  report('/v1/security-events?hours=720&q='+target,info=>{
    const list=el('detailEvents');
    const events=info?.events.filter(a=>a['p.device.mac']===mac);
    list.replaceChildren();
    if (!events?.length) list.textContent=info?'No matching events.':'Timeline unavailable.';
    else for (const a of events.slice(0,4)) item(list,a.title,new Date(a.at).toLocaleString());
  });
}
el('detailTraffic').onclick=()=>{
  historyHours=24;
  historySelection='device/'+detailMac;
  resetHistory('Loading traffic…');
};
el('detailUsage').onclick=()=>{
  usageHours=24;
  clearUsage('Loading report…');
  el('usageCategory').value='';
  el('usageDevice').replaceChildren(new Option(el('detailName').textContent,detailMac));
};
el('detailTimeline').onclick=()=>{
  clearEvents();
  eventHours='720';
  el('eventSearch').value=detailMac;
  eventControls();
};

function deviceLink(d) {
  const link=document.createElement('a');
  link.href='#/devices/'+d.mac;
  link.textContent=d.name||d.mac;
  return link;
}
function interfaceRole(i) {
  return i.type==='lan'&&/^fwv\d+$/.test(i.name)?'VLAN '+i.name.slice(3):i.type.toUpperCase();
}

const mapLimits=new Map(),mapClosed=new Set();
el('mapSearch').oninput=()=>{
  mapLimits.clear();
  if (data && page==='topology') renderTopology();
};
function renderTopology() {
  const tree=el('mapTree'),q=el('mapSearch').value.trim().toLowerCase();
  const focus=tree.contains(document.activeElement)?document.activeElement.dataset.key:null;
  const links=new Map(data.links?.map(l=>[l.name,l.state]));
  const lans=data.interfaces.filter(i=>i.type==='lan');
  const wans=data.interfaces.filter(i=>i.type==='wan');
  const other=data.interfaces.filter(i=>!['lan','wan'].includes(i.type));
  const members=new Map(lans.filter(i=>i.uuid).map(i=>[i.uuid,[]]));
  const unknown=[],saved=[];
  const inventory=deviceInventory(false,true);
  const blocked=new Set(data.blocks),isolated=new Set(data.quarantined),pending=new Set(data.auto?.pending);
  for (const d of inventory) {
    if (d.saved || d.status==='offline') saved.push(d);
    else (members.get(d.intf)||unknown).push(d);
  }
  tree.replaceChildren();
  let matches=0;
  function add(parent,tag,cls,text) {
    const node=document.createElement(tag);
    node.className=cls;
    if (text!=null) node.textContent=text;
    parent.append(node);
    return node;
  }
  function address(i) {
    return i.subnet||i.ip_address||i.ip6_subnets?.[0]||'';
  }
  function port(parent,i) {
    const state=links.get(i.name);
    const node=add(parent,'div','mapPort');
    add(node,'b','',interfaceRole(i)+' · '+i.name);
    add(node,'span',state==='UP'?'recent':state==='DOWN'?'mapDown':'',state||'Link unknown');
    if (address(i)) add(node,'small','',address(i));
    return node;
  }
  function branch(parent,key,label,clients,i) {
    const network=i?[label,i.name,address(i)].join(' '):label;
    const all=network.toLowerCase().includes(q);
    const devices=all?clients:clients.filter(d=>[d.name,d.mac,d.ip,...(d.ipv6Addr||[])].join(' ').toLowerCase().includes(q));
    if (!all&&!devices.length) return;
    matches+=devices.length;
    const wrap=add(parent,'div','mapBranch');
    const group=add(wrap,'details','');
    const title=add(group,'summary','');
    title.dataset.key=key;
    if (i) port(title,i);
    else add(title,'b','',label);
    add(title,'small','',devices.length+(devices.length===1?' device':' devices'));
    group.open=q?true:!mapClosed.has(key);
    group.ontoggle=()=>{
      if (!q && group.isConnected) {
        if (group.open) mapClosed.delete(key);
        else mapClosed.add(key);
      }
    };
    const limit=mapLimits.get(key)||deviceLimit;
    for (const d of devices.slice(0,limit)) {
      const a=deviceLink(d);
      group.append(a);
      a.dataset.key=d.mac;
      const status=pending.has(d.mac)?'Pending approval':isolated.has(d.mac)?'Quarantined':
        blocked.has(d.mac)?'Internet blocked':data.policies?.scheduled?.[d.mac];
      add(a,'small','',d.ip||d.mac);
      add(a,'span',status?'blockedBadge':d.status==='recent'?'recent':'',status||d.status);
    }
    if (devices.length>limit) {
      const more=add(group,'button','','Show more · '+(devices.length-limit)+' remaining');
      more.dataset.key='more-'+key;
      more.onclick=()=>{
        mapLimits.set(key,limit+deviceLimit);
        renderTopology();
        [...tree.querySelectorAll('a')].find(a=>a.dataset.key===devices[limit].mac)?.focus();
      };
    }
  }
  if (wans.length) {
    const upstream=add(tree,'div','mapFork mapWan');
    for (const i of wans) port(add(upstream,'div','mapBranch'),i);
  }
  const router=add(tree,'a','mapRouter','Openwalla');
  router.href='#/network';
  router.dataset.key='router';
  add(router,'small','',wans.length+' WAN · '+lans.length+' LAN / VLAN');
  const downstream=add(tree,'div','mapFork mapLan');
  for (const i of lans) branch(downstream,'lan-'+i.name,interfaceRole(i),members.get(i.uuid)||[],i);
  if (!downstream.childElementCount) downstream.remove();
  if (other.length) {
    const loose=add(tree,'div','mapLoose');
    for (const i of other) port(loose,i);
  }
  if (unknown.length) branch(tree,'unknown','Network unknown',unknown);
  if (saved.length) branch(tree,'saved','Saved offline',saved);
  el('mapCount').textContent=q?matches+' of '+inventory.length+' devices match':
    inventory.length+' devices · '+saved.length+' saved offline · '+unknown.length+' without a known network';
  if (focus) [...tree.querySelectorAll('[data-key]')].find(n=>n.dataset.key===focus)?.focus({preventScroll:true});
}

// Keep one set of live controls. Derive compact card labels from the table headings
// after each render, including columns inserted by the rules and VPN editors.
const compactTables=matchMedia('(max-width: 700px)');
const mobileTables=[...document.querySelectorAll('main table:not(#mytable)')];
const tableChanges=new MutationObserver(records=>{
  const rows=new Set();
  for (const {target,addedNodes} of records) {
    if (target.tagName==='TBODY') {
      for (const node of addedNodes) if (node.tagName==='TR') rows.add(node);
    } else if (target.tagName==='TR') rows.add(target);
  }
  for (const row of rows) if (row.isConnected) labelCells(row);
});
function labelCells(row) {
  const headers=row.closest('table').tHead?.rows[0]?.cells;
  for (const cell of row.cells) {
    const heading=headers?.[cell.cellIndex];
    cell.dataset.label=heading?.textContent.trim()||heading?.querySelector('input')?.getAttribute('aria-label')||'';
  }
}
function mobileCards() {
  tableChanges.disconnect();
  if (!compactTables.matches) return;
  for (const table of mobileTables) {
    table.classList.add('mobileCards');
    for (const body of table.tBodies) {
      for (const row of body.rows) labelCells(row);
      tableChanges.observe(body,{childList:true,subtree:true});
    }
  }
}
compactTables.addEventListener('change',mobileCards);
mobileCards();

let diagSeq=0,diagEntries=null,diagLimit=25;
const failedState=state=>['failed','unavailable','maintenance','stale','DOWN','LOWERLAYERDOWN'].includes(state);
function clearDiagnostics() {
  diagSeq++;
  diagEntries=null;
  diagLimit=25;
  el('diagSearch').value='';
  el('diagIssues').checked=false;
  el('diagDownload').disabled=el('diagMore').hidden=true;
  for (const id of ['diagStatus','diagMetrics','diagLinks','diagServices','diagServiceStatus','diagLog','diagCount'])
    el(id).replaceChildren();
}
function diagnosticItem(parent,label,value,note) {
  const item=document.createElement(parent.id==='diagLog'?'li':'div');
  const name=document.createElement('span'),state=document.createElement('strong');
  name.textContent=label;
  state.textContent=value;
  if (failedState(value)) state.className='diagFailed';
  if (['UP','active','running','current','connected','recovered'].includes(value)) state.className='recent';
  item.append(name,state);
  if (note) {
    const detail=document.createElement('small');
    detail.textContent=note;
    item.append(detail);
  }
  parent.append(item);
}
function filteredDiagnostics() {
  const q=el('diagSearch').value.trim().toLowerCase();
  return (diagEntries||[]).filter(r=>(!el('diagIssues').checked||failedState(r.state))&&
    (r.name+' '+r.state).toLowerCase().includes(q));
}
function drawDiagnosticLog() {
  const rows=filteredDiagnostics(),log=el('diagLog');
  log.replaceChildren();
  el('diagCount').textContent=!diagEntries?'Log storage unavailable.':
    rows.length?'Showing '+Math.min(rows.length,diagLimit)+' of '+rows.length+' entries · Newest first':'No matching entries.';
  for (const r of rows.slice(0,diagLimit))
    diagnosticItem(log,r.name,r.state,new Date(r.at).toLocaleString()+(r.restarts!=null?' · Automatic restarts '+r.restarts:''));
  el('diagDownload').disabled=!rows.length;
  el('diagMore').hidden=rows.length<=diagLimit;
}
el('diagSearch').oninput=el('diagIssues').onchange=()=>{diagLimit=25;drawDiagnosticLog();};
el('diagMore').onclick=()=>{diagLimit+=25;drawDiagnosticLog();};
el('diagDownload').onclick=()=>{
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(filteredDiagnostics(),null,2)],{type:'application/json'}));
  a.download='openwalla-system-log.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
async function refreshDiagnostics() {
  const seq=++diagSeq;
  if (!diagEntries) el('diagStatus').textContent='Checking system health…';
  const res=await api('/v1/system/diagnostics').catch(()=>null);
  const info=res?.ok?await res.json().catch(()=>null):null;
  if (seq!==diagSeq||page!=='diagnostics'||el('dashboard').hidden) return;
  if (res?.status===401) return session(false);
  if (!info) {
    clearDiagnostics();
    el('diagStatus').textContent='Diagnostics unavailable. Try refreshing.';
    return;
  }
  const {services,metrics,disk,uptime}=info;
  const cards=el('diagMetrics'),links=el('diagLinks'),units=el('diagServices');
  for (const group of [cards,links,units]) group.replaceChildren();
  el('diagStatus').textContent='Uptime '+Math.floor(uptime/86400)+'d '+Math.floor(uptime/3600%24)+'h '+Math.floor(uptime/60%60)+'m · Updated '+new Date(info.at).toLocaleTimeString();
  diagnosticItem(cards,'Redis',info.redis?'connected':'unavailable');
  diagnosticItem(cards,'FireMain',info.fresh?'current':info.observedAt?'stale':'unavailable',
    info.fresh?info.errors+' observation errors':info.observedAt?new Date(info.observedAt).toLocaleString():'');
  diagnosticItem(cards,'Zeek',info.zeek,info.flowError?'Flow processing error':'');
  diagnosticItem(cards,'CPU',metrics?.cpuUsagePercent!=null?metrics.cpuUsagePercent+'%':'—',
    metrics?metrics.cpuCoreCount+' cores · Load '+metrics.load[0].toFixed(2):'');
  diagnosticItem(cards,'Memory available',metrics?bytes(metrics.memoryFree):'—',metrics?'of '+bytes(metrics.memoryTotal):'');
  diagnosticItem(cards,'Disk available',disk?bytes(disk.available):'—',disk?.low?'Low disk space':'');
  for (const i of info.links) diagnosticItem(links,interfaceRole(i)+' · '+i.name,i.state);
  if (!info.links.length) links.textContent='No current FireRouter observations.';
  el('diagServiceStatus').textContent=(services.rows.length?'Sampled '+new Date(services.at).toLocaleTimeString()+' · 30-second interval':'Service manager unavailable.')+
    (services.writeError?' Could not save the service log.':'');
  for (const r of services.rows) diagnosticItem(units,r.name,r.state,r.restarts?'Automatic restarts '+r.restarts:'');
  diagEntries=info.logs;
  drawDiagnosticLog();
}

let updateSeq=0,updateState=null,updateBusy=false;
function releaseName(seq) {
  return seq?'Release '+seq:'Installed baseline';
}
async function loadUpdates() {
  if (updateBusy || page!=='settings') return;
  const seq=++updateSeq;
  const response=await api('/v1/system/updates').catch(()=>null);
  const state=response?.ok?await response.json().catch(()=>null):null;
  if (seq!==updateSeq||page!=='settings') return;
  if (response?.status===401) return session(false);
  updateState=state;
  el('updateControls').hidden=!state;
  if (!state) {
    el('updateStatus').textContent='Update service unavailable. Run the Ubuntu installer with --updates.';
    return;
  }
  el('updateStatus').textContent=releaseName(state.current)+' · '+state.result+' · '+new Date(state.checkedAt).toLocaleString();
  el('updateControls').inert=['installing','restoring','recovery required'].includes(state.result);
  el('updateAuto').setAttribute('aria-checked',String(state.automatic));
  el('updateAuto').textContent=state.automatic?'On':'Off';
  el('updateSource').textContent=(state.paused?'Daily checks paused by the administrator. ':'')+
    (state.trusted?'Signed local feed configured. ':'Local approval required in the Ubuntu terminal. ')+
    (state.available?releaseName(state.available)+' queued.':'No queued update.');
  el('updateApply').disabled=!state.available;
  el('updateRollback').disabled=state.previous==null;
  el('updateRollback').textContent=state.previous==null?'Roll back':'Restore '+releaseName(state.previous);
}
async function requestUpdate(action) {
  if (!updateState||updateBusy) return;
  const prompts={
    enable:'Install approved worker updates automatically at 04:00 router time?',
    apply:'Install '+releaseName(updateState.available)+'? Workers will restart. Sign back in afterward.',
    rollback:'Restore '+releaseName(updateState.previous)+' and turn off automatic installation? Configuration and history stay in place.'
  };
  if (prompts[action]&&!confirm(prompts[action])) return;
  updateBusy=true;
  const seq=++updateSeq;
  el('updateControls').inert=true;
  el('updateStatus').textContent='Sending request…';
  const response=await api('/v1/system/updates',{action,confirm:true}).catch(()=>null);
  updateBusy=false;
  if (seq!==updateSeq) return;
  if (response?.status===401) return session(false);
  el('updateStatus').textContent=response?.ok?'Request queued. Checking status…':'Request not confirmed. Checking status…';
  setTimeout(()=>{if (seq===updateSeq) loadUpdates();},2000);
}
el('updateAuto').onclick=()=>requestUpdate(updateState?.automatic?'disable':'enable');
el('updateCheck').onclick=()=>requestUpdate('check');
el('updateApply').onclick=()=>requestUpdate('apply');
el('updateRollback').onclick=()=>requestUpdate('rollback');

let adminSeq=0, adminRevision, adminTask, keyTimer;
function hideAdminKey() {
  clearTimeout(keyTimer);
  el('adminSecret').hidden=true;
  el('adminKey').value='';
}
function cancelAdmin() {
  adminTask=null;
  el('adminConfirm').hidden=true;
  el('ownerProof').value='';
}
function clearAdmins() {
  adminSeq++;
  cancelAdmin();
  hideAdminKey();
  el('ownerPassword').reset();
  el('passwordMessage').textContent='';
  el('administrators').open=false;
  el('adminOwner').hidden=true;
  el('adminList').replaceChildren();
  el('adminName').value=el('adminIdentity').textContent=el('adminMessage').textContent='';
}
function prepareAdmin(action,name,label) {
  hideAdminKey();
  cancelAdmin();
  el('adminMessage').textContent='';
  adminTask={action,name,revision:adminRevision};
  el('adminPrompt').textContent=label+' · '+name+(action==='create'?' will receive full router controls.':' will be signed out on every device.');
  el('adminConfirm').hidden=false;
  el('ownerProof').focus();
}
async function loadAdmins() {
  const seq=++adminSeq;
  const res=await api('/v1/administrators').catch(()=>null);
  const info=res?.ok?await res.json().catch(()=>null):null;
  if (seq!==adminSeq) return;
  if (res?.status===401) return session(false);
  if (!info) { el('adminMessage').textContent='Unable to load administrators. Reopen to retry.'; return; }
  adminRevision=info.revision;
  const count=info.items.find(a=>a.name===info.current).sessions;
  el('adminIdentity').textContent='Signed in as '+info.current+' · '+count+' active session'+(count===1?'':'s');
  el('adminOwner').hidden=info.current!=='owner';
  el('adminList').replaceChildren();
  el('adminCreate').hidden=info.items.length>=17;
  for (const a of info.items) {
    if (a.name==='owner') continue;
    const row=document.createElement('div'), title=document.createElement('strong'), note=document.createElement('span');
    row.className='bar';
    title.textContent=a.name;
    note.textContent=a.sessions+' online · Key issued '+new Date(a.created).toLocaleDateString();
    row.append(title,note);
    for (const [action,label] of [['disconnect','Sign out'],['rotate','Replace key'],['remove','Remove']]) {
      const button=document.createElement('button');
      button.textContent=label;
      if (action==='remove') button.className='dangerButton';
      button.onclick=()=>prepareAdmin(action,a.name,label);
      row.append(button);
    }
    el('adminList').append(row);
  }
}
async function changeAdmin(body) {
  const seq=++adminSeq;
  cancelAdmin();
  hideAdminKey();
  el('adminMessage').textContent='Saving…';
  const res=await api('/v1/administrators',body).catch(()=>null);
  const result=res?.status===200?await res.json().catch(()=>null):null;
  if (seq!==adminSeq) return;
  if (res?.status===401) return session(false);
  el('adminMessage').textContent=res?.ok?'Saved.':res?.status===403?'Check your owner password or key.':
    res?.status===409?'List changed, name taken or limit reached. Review and retry.':
    res?.status===429?'Try again in one minute.':'Unable to confirm. Check the list before retrying.';
  if (result?.key) {
    el('adminName').value='';
    el('adminMessage').textContent='New key for '+result.name;
    el('adminKey').value=result.key;
    el('adminSecret').hidden=false;
    keyTimer=setTimeout(hideAdminKey,120000);
    el('adminKey').focus();
    el('adminKey').select();
  }
  await loadAdmins();
}
el('administrators').ontoggle=()=>el('administrators').open?loadAdmins():clearAdmins();
el('ownerPassword').onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget, note=el('passwordMessage');
  const key=el('ownerCurrent').value, password=el('ownerNew').value, confirm=el('ownerRepeat').value;
  if (password!==confirm) {
    note.textContent='New passwords do not match.';
    el('ownerRepeat').focus();
    return;
  }
  if ([...password].length<8 || [...password].length>256 || !password.trim() || /[\x00-\x1f]/.test(password)) {
    note.textContent='Use 8–256 characters without control characters or all spaces.';
    return;
  }
  if (password===key) { note.textContent='Choose a different password.'; return; }
  const seq=++adminSeq;
  cancelAdmin();
  hideAdminKey();
  form.inert=true;
  note.textContent='Changing password…';
  const res=await api('/v1/administrators',{action:'password',key,password,confirm,revision:adminRevision}).catch(()=>null);
  form.inert=false;
  if (seq!==adminSeq) return;
  form.reset();
  if (res?.status===204) {
    session(false);
    el('loginError').textContent='Password changed. Sign in with your new password.';
    el('key').focus();
    return;
  }
  if (res?.status===401) return session(false);
  note.textContent=res?.status===403?'Check your current password or owner key.':
    res?.status===429?'Try again in one minute.':res?.status===409?'Reopen Administrators and try again.':
    'Could not confirm the password change. Check the router and sign in again.';
};
el('adminLogout').onclick=()=>changeAdmin({action:'logoutOthers'});
el('adminCreate').onsubmit=e=>{ e.preventDefault(); prepareAdmin('create',el('adminName').value,'Add administrator'); };
el('adminConfirm').onsubmit=e=>{ e.preventDefault(); if (adminTask) changeAdmin({...adminTask,key:el('ownerProof').value}); };
el('adminCancel').onclick=cancelAdmin;
el('adminDone').onclick=hideAdminKey;
el('adminKey').onclick=e=>e.target.select();

// Phase 13. Only the public catalog and request button are available before login.
el('timeAsk').ontoggle=async()=>{
  if (!el('timeAsk').open||el('askApp').length) return;
  try {
    const apps=await (await api('/v1/time-catalog')).json();
    for (const a of apps) el('askApp').add(new Option(a.name,a.id));
  } catch { el('askStatus').textContent='App list unavailable.'; }
};
el('askTime').onclick=async()=>{
  try {
    const r=await api('/v1/time-request',{app:el('askApp').value});
    el('askStatus').textContent=r.ok?'Requested. An administrator can approve this under Quotas.':
      'Use the LAN address from a device with an active time limit.';
  } catch { el('askStatus').textContent='Request failed. Try again.'; }
};
function insightRow(parent,text,actions=[]) {
  const row=document.createElement('div'),title=document.createElement('span');
  row.className='bar insightRow';
  title.textContent=text;
  row.append(title);
  for (const [label,fn] of actions) {
    const button=document.createElement('button');
    button.type='button';
    button.textContent=label;
    button.onclick=fn;
    row.append(button);
  }
  parent.append(row);
  return row;
}
function insightOptions(id,options) {
  const node=el(id),old=node.value;
  node.replaceChildren();
  for (const [value,label] of options) node.add(new Option(label,value));
  if ([...node.options].some(o=>o.value===old)) node.value=old;
}
const noticeTypes={'*':'All events',ALARM_DEVICE_OFFLINE:'Offline',ALARM_DEVICE_BACK_ONLINE:'Back online',
  ALARM_LARGE_UPLOAD:'Upload spikes',ALARM_ABNORMAL_BANDWIDTH_USAGE:'Bandwidth spikes',ALARM_NEW_DEVICE:'New device',
  ALARM_BRO_NOTICE:'Scan alerts',ALARM_SURICATA_NOTICE:'Suricata',ALARM_INTEL:'Active Protect',LOCAL_INTERNET:'Internet blocks',
  LOCAL_OUTAGE:'Service outage',LOCAL_RECOVERY:'Service recovery',LOCAL_RELEASE:'Quarantine release',ALARM_OVER_DATA_PLAN_USAGE:'Data quotas'};
async function loadNotices(body) {
  const status=el('noticeStatus');
  try {
    const reply=await api('/v1/notifications',body);
    if (!reply.ok) throw Error();
    const p=await reply.json();
    if (page!=='alerts'||!data||el('dashboard').hidden) return;
    const names=new Map([...data.devices,...(data.offlineDevices||[])].map(d=>[d.mac,d.name+' · '+d.mac]));
    for (const mac of Object.keys(p.devices)) if (!names.has(mac)) names.set(mac,mac);
    insightOptions('noticeMac',names);
    insightOptions('muteMac',[['*','All devices and services'],...names]);
    insightOptions('muteType',Object.entries(noticeTypes));
    el('noticeMac').onchange=()=>{
      const cfg=p.devices[el('noticeMac').value];
      for (const key of ['Offline','Online','Upload','Bandwidth']) el('notice'+key).value=cfg?.[key.toLowerCase()]||0;
    };
    el('noticeMac').onchange();
    el('muteList').replaceChildren();
    for (const e of p.exceptions) insightRow(el('muteList'),[noticeTypes[e.type]||e.type,e.mac==='*'?'All':names.get(e.mac)||e.mac,
      e.until?new Date(e.until).toLocaleString():'Until removed'].join(' · '),[['Resume',()=>loadNotices({...e,duration:-1})]]);
    status.textContent=body?'Notification settings saved.':'';
    return true;
  } catch { status.textContent='Unable to load or save notification settings.'; return false; }
}
el('noticePreferences').ontoggle=()=>{ if (el('noticePreferences').open) loadNotices(); };
el('noticeForm').onsubmit=e=>{
  e.preventDefault();
  loadNotices({device:{mac:el('noticeMac').value,offline:+el('noticeOffline').value,online:+el('noticeOnline').value,
    upload:+el('noticeUpload').value,bandwidth:+el('noticeBandwidth').value}});
};
el('muteForm').onsubmit=e=>{
  e.preventDefault();
  loadNotices({mac:el('muteMac').value,type:el('muteType').value,duration:+el('muteMinutes').value});
};
let timeSeq=0;
async function loadTime(change) {
  const seq=++timeSeq,status=el('timeStatus'),rows=el('timeRows'),requests=el('timeRequests');
  try {
    if (change&&!(await api('/v1/budgets',change)).ok) throw Error();
    const r=await api('/v1/budgets');
    if (!r.ok) throw Error();
    const {revision,rules,pending,grants,error,live}=await r.json();
    if (seq!==timeSeq||page!=='quotas'||!data?.catalog||el('dashboard').hidden) return;
    const scopes=ruleScopes(),targets=new Map([...data.catalog.apps.map(a=>['app/'+a.id,a.name]),
      ...Object.entries(data.catalog.categories).map(([key,name])=>['category/'+key,'Category · '+name])]);
    insightOptions('timeScope',scopes);
    insightOptions('timeTarget',targets);
    rows.replaceChildren();
    requests.replaceChildren();
    status.textContent=error?'Enforcement update failed. Check the policy service.':!live?'LAN capture unavailable. Usage may be incomplete.':
      rules.length?'Monitoring observed minutes.':'No time limits yet.';
    rules.forEach((rule,i)=>insightRow(rows,[scopes.get(rule.scope)||rule.scope,targets.get(rule.type+'/'+rule.target),
      rule.used+' / '+rule.minutes+' min',rule.until?'Limit reached':'Tracking'].join(' · '),
      [['Remove',()=>loadTime({revision,rules:rules.filter((_,j)=>i!==j)})]]));
    for (const {mac,app,until} of grants) insightRow(requests,(scopes.get(mac)||mac)+' · '+targets.get('app/'+app)+' · granted until '+new Date(until).toLocaleTimeString());
    for (const {id,mac,app,expires} of pending) {
      const select=document.createElement('select');
      select.setAttribute('aria-label','Additional minutes');
      for (const n of [5,15,30,60]) select.add(new Option(n+' min',n));
      const row=insightRow(requests,(scopes.get(mac)||mac)+' · '+targets.get('app/'+app)+' · pending until '+new Date(expires).toLocaleTimeString(),
        [['Approve',()=>loadTime({revision,id,minutes:+select.value})],['Deny',()=>loadTime({revision,id,minutes:0})]]);
      row.insertBefore(select,row.querySelector('button'));
    }
    if (!pending.length&&!grants.length) requests.textContent='No pending requests or grants.';
    el('timeForm').onsubmit=e=>{
      e.preventDefault();
      const [type,target]=el('timeTarget').value.split('/');
      loadTime({revision,rules:[...rules,{scope:el('timeScope').value,type,target,minutes:+el('timeMinutes').value}]});
    };
  } catch { status.textContent='Unable to load or save limits. Refresh and check for duplicate targets.'; }
}
el('timeForm').onsubmit=e=>e.preventDefault();
el('timeRefresh').onclick=()=>loadTime();

let serviceSeq=0;
async function loadLanServices(edit) {
  const seq=++serviceSeq,box=el('lanServices'),status=el('lanServiceStatus');
  status.textContent=edit?'Applying settings…':'Reading services…';
  try {
    const reply=await api('/v1/lanServices',edit);
    if (seq!==serviceSeq||page!=='network'||el('dashboard').hidden) return;
    if (reply.status===409) {status.textContent=(await reply.json()).error;return;}
    if (!reply.ok) throw Error();
    const {services,links}=await reply.json();
    box.replaceChildren();
    for (const {id,state,title,note,fields,status:health} of services) {
      const card=document.createElement('details'),heading=document.createElement('summary');
      const form=document.createElement('form'),hint=document.createElement('p');
      card.open=edit?.id===id;
      heading.textContent=title+' · '+health;
      hint.textContent=note;
      form.className='bar';
      for (const [key,label,type,initial] of fields) {
        const wrap=document.createElement('label');
        const options=type==='lan'||type==='vlan'?links.filter(l=>type==='lan'||l.vid).map(l=>[l.lan,l.label]):
          Array.isArray(type)?type:null;
        const input=document.createElement(options?'select':'input');
        input.name=key;
        wrap.textContent=label+' ';
        if (options) for (const [value,name] of options) input.add(new Option(name,value));
        else input.type=type==='check'?'checkbox':type;
        if (type==='check') input.checked=!!state[key];
        else input.value=state[key]??initial??input.value;
        wrap.append(input);
        form.append(wrap);
      }
      const save=document.createElement('button');
      save.className='primary';
      save.textContent=state.enabled?'Apply changes':'Enable';
      form.append(save);
      form.onsubmit=e=>{
        e.preventDefault();
        const values={};
        for (const input of form.elements) if (input.name)
          values[input.name]=input.type==='checkbox'?input.checked:input.value;
        loadLanServices({id,values,revision:state.revision,enabled:true});
      };
      if (state.enabled) {
        const off=document.createElement('button');
        off.type='button';
        off.textContent='Disable';
        off.onclick=()=>loadLanServices({id,revision:state.revision,enabled:false});
        form.append(off);
      }
      card.append(heading,hint,form);
      box.append(card);
    }
    status.textContent=edit?'Settings applied. Refresh to check health.':'';
  } catch {status.textContent='LAN services unavailable. Check the Phase 14 installation.';}
}
el('lanServiceRefresh').onclick=()=>loadLanServices();
