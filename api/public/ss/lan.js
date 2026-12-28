'use strict';
const el = id=>document.getElementById(id);
const state = el('state'), button = el('run');
const post = (url,body)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});

button.onclick = async ()=>{
  button.disabled = true;
  const started = await post('begin',{}).catch(()=>null);
  if (!started?.ok) {
    state.textContent = 'Test unavailable. Create a new link from the dashboard.';
    return;
  }
  const test = new Speedtest();
  const settings = {test_order:'PDU',time_dl_max:5,time_ul_max:5,time_dlGraceTime:1,time_ulGraceTime:1,
    xhr_dlMultistream:3,xhr_ulMultistream:3,xhr_ul_blob_megabytes:4,garbagePhp_chunkSize:8,
    xhr_ignoreErrors:0,enable_quirks:false,telemetry_level:0,overheadCompensationFactor:1};
  for (const [key,value] of Object.entries(settings)) test.setParameter(key,value);
  let result, ended = false;
  const timeout = setTimeout(()=>finish('Timed out'),30000);
  async function finish(reason) {
    if (ended) return;
    ended = true;
    clearTimeout(timeout);
    clearInterval(test.updater);
    test.worker?.terminate();
    button.hidden = true;
    state.textContent = reason || 'Saving result…';
    const response = await post('finish',reason ? {cancel:true} : result).catch(()=>null);
    if (!reason) state.textContent = response?.ok ? 'Complete. Results saved to the dashboard.' : 'Could not save. The link may have expired.';
  }
  test.onupdate = data=>{
    state.textContent = ['Starting…','Testing download…','Checking latency…','Testing upload…','Finishing…'][data.testState] || 'Testing…';
    for (const [id,value] of [['down',data.dlStatus],['up',data.ulStatus],['latency',data.pingStatus],['jitter',data.jitterStatus]])
      el(id).textContent = value || '—';
    result = {download:Number(data.dlStatus),upload:Number(data.ulStatus),
      latency:Number(data.pingStatus),jitter:Number(data.jitterStatus)};
  };
  test.onend = aborted=>finish(aborted || !(result?.download>0 && result.upload>0) ||
    !Number.isFinite(result.latency) || !Number.isFinite(result.jitter) ? 'Test failed. Try a fresh link.' : '');
  button.textContent = 'Cancel';
  button.disabled = false;
  button.onclick = ()=>finish('Canceled');
  try {
    test.start();
    test.worker.onerror = ()=>finish('Worker failed.');
  } catch { finish('Browser speed test unavailable.'); }
};
