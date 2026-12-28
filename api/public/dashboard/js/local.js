'use strict';
const el = id => document.getElementById(id);
let data, generation = 0, lastActivity = 0;
async function api(path, body) {
  return fetch(path, body === undefined ? {} : {
    method:'POST',headers:{'Content-Type':'application/json','X-Firewalla':'1'},body:JSON.stringify(body)
  });
}
function session(active) {
  el('login').hidden = active;
  el('dashboard').hidden = el('logout').hidden = !active;
  if (!active) {
    generation++;
    flowPage = 0;
    data = null;
    for (const id of ['devices','interfaces','cards','output','errors','status','flows','flowSummary','flowTarget']) el(id).replaceChildren();
    el('flowTable').hidden = true;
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
function devices() {
  el('devices').replaceChildren();
  const q = el('search').value.trim().toLowerCase();
  for (const d of data.devices) {
    if (![d.name,d.ip,d.mac].join(' ').toLowerCase().includes(q)) continue;
    const tr = row('devices',[d.name,d.ip,d.mac,d.status,
      d.lastActiveTimestamp ? new Date(d.lastActiveTimestamp*1000).toLocaleString() : '—']);
    if (d.status === 'recent') tr.cells[3].className = 'recent';
    const actions = tr.insertCell();
    for (const [label,fn] of [['Flows',showFlows],['Rename',rename],['Draft block',draft]]) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = () => fn(d);
      actions.append(b);
    }
  }
  if (!el('devices').children.length)
    row('devices',[q ? 'No matching devices' : 'No LAN devices observed']).cells[0].colSpan = 6;
}
function showFlows(device) {
  flowPage = 0;
  el('flowTarget').value = device.mac;
  refreshFlows();
  el('flowPanel').scrollIntoView({block:'start'});
}
let flowRequest = 0, flowPage = 0;
async function refreshFlows() {
  const target = el('flowTarget').value;
  const seq = ++flowRequest, current = generation;
  const summary = el('flowSummary');
  el('flows').replaceChildren();
  el('flowTable').hidden = true;
  el('flowPages').hidden = true;
  summary.textContent = 'Loading connections…';
  const res = await api('/v1/flows/'+encodeURIComponent(target)+'/'+flowPage).catch(()=>null);
  const result = await res?.json().catch(()=>null);
  if (seq !== flowRequest || current !== generation) return;
  if (res?.status === 401) return session(false);
  if (!res?.ok || !result?.flows) {
    summary.textContent = result?.error || 'Unable to load flows.';
    return;
  }
  let sent = 0, received = 0;
  for (const f of result.flows) {
    sent += f.upload;
    received += f.download;
    const ip = f.ip.includes(':') ? '['+f.ip+']' : f.ip;
    row('flows',[new Date(f.ts*1000).toLocaleString(),f.direction,ip+':'+f.port,f.host,
      [f.protocol,f.service].filter(Boolean).join(' · '),bytes(f.upload),bytes(f.download),
      f.duration.toFixed(1)+' s'+(f.ongoing ? ' · active' : '')]);
  }
  el('flowTable').hidden = !result.flows.length;
  el('flowPages').hidden = !flowPage && !result.more;
  el('older').disabled = !result.more;
  el('newer').disabled = flowPage === 0;
  el('pageNumber').textContent = 'Page '+(flowPage+1);
  summary.textContent = result.flows.length ?
    (result.live ? '' : 'Saved history · ')+result.flows.length+' connections · '+bytes(sent)+' sent · '+bytes(received)+' received' :
    flowPage ? 'This page has expired. Select Newer.' : 'No matches in '+result.records+' captured connections on '+data.zeek?.interface+
      ' for '+(target === 'self' ? result.addresses.join(', ') || 'an unaddressed interface' : target)+'.';
}
el('flowTarget').onchange = () => { flowPage = 0; refreshFlows(); };
el('older').onclick = () => { flowPage++; refreshFlows(); };
el('newer').onclick = () => { flowPage--; refreshFlows(); };
function render() {
  el('snapshot').hidden = false;
  el('status').textContent = 'Updated ' + new Date(data.observedAt).toLocaleTimeString() + ' · Refreshes every 15 seconds';
  if (data.zeek) {
    const z = data.zeek;
    el('status').textContent += ' · Zeek ' + z.state + (z.interface ? ' on ' + z.interface + ' · ' + bytes(z.bytes) + ' of logs' : '');
  }
  el('errors').textContent = (data.errors || []).join(' · ');
  el('cards').replaceChildren();
  for (const [label,value] of [['Devices',data.devices.length],['Recent',data.devices.filter(d=>d.status==='recent').length],
    ['Local rules',data.policies?.rules ?? '—']]) {
    const card = document.createElement('div');
    for (const [tag,text] of [['span',label],['strong',value]]) {
      const node = document.createElement(tag);
      node.textContent = text;
      card.append(node);
    }
    el('cards').append(card);
  }
  devices();
  const select = el('flowTarget'), selected = select.value;
  select.replaceChildren(new Option('This firewall','self'));
  for (const d of data.devices) select.add(new Option(d.name+' · '+d.ip,d.mac));
  for (const mac of data.pastDevices || []) select.add(new Option(mac+' · saved',mac));
  if ([...select.options].some(o=>o.value === selected)) select.value = selected;
  else flowPage = 0;
  refreshFlows();
  el('interfaces').replaceChildren();
  for (const i of data.interfaces) {
    const link = data.links?.find(l=>l.name===i.name);
    row('interfaces',[i.name,i.type,i.subnet || i.ip6_subnets?.[0],link?.state,bytes(link?.rxBytes),bytes(link?.txBytes)]);
  }
}
async function refresh() {
  const request = ++generation;
  try {
    const res = await api('/dashboard/json/stats.json');
    if (request !== generation) return;
    if (res.status === 401) return session(false);
    if (!res.ok && res.status !== 503) throw Error();
    session(true);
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
  const key = el('key').value.trim();
  el('key').value = '';
  const res = await api('/v1/session',{key}).catch(()=>null);
  el('loginError').textContent = res?.ok ? '' : res?.status===429 ? 'Try again in one minute.' :
    res?.status===401 ? 'Incorrect key.' : 'Cannot sign in. Check the local API.';
  if (res?.ok) refresh();
};
el('logout').onclick = async () => {
  const res = await api('/v1/session/logout',{}).catch(()=>null);
  if (res?.ok || res?.status===401) session(false);
  else alert('Sign-out failed. Close this browser session.');
};
async function rename(d) {
  const name = prompt('Device name (clear to reset)',d.name);
  if (name === null) return;
  const res = await api('/v1/host/'+encodeURIComponent(d.mac)+'/name',{name}).catch(()=>null);
  if (res?.status===401) return session(false);
  if (!res?.ok) return alert('Unable to save this name. Use up to 64 characters.');
  refresh();
}
function draft(d) {
  try {
    const list = JSON.parse(el('draft').value);
    list.push({type:'mac',target:d.mac,action:'block'});
    el('draft').value = JSON.stringify(list,null,2);
    el('draft').oninput();
    el('editor').open = true;
    el('editor').scrollIntoView();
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
el('search').oninput = () => { if (data) devices(); };
el('refresh').onclick = refresh;
for (const event of ['keydown','pointerdown']) document.addEventListener(event,()=>{
  if (!el('dashboard').hidden && Date.now()-lastActivity > 60000) {
    lastActivity = Date.now();
    api('/v1/session/keepalive',{}).then(r=>{if(r.status===401) session(false);}).catch(()=>{});
  }
});
refresh();
setInterval(()=>{ if (!el('dashboard').hidden) refresh(); },15000);
