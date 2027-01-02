'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const config = '/etc/firewalla/zeek-interface';
const status = '/run/firewalla-zeek/status.json';
const limit = 512 * 1024 * 1024;
const day = 86400000;
const stale = 210000;

function select(name, interfaces) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,14}$/.test(name) ||
      ['lo','any'].includes(name) || !interfaces.includes(name)) throw Error('Invalid capture interface: '+name);
  return name;
}

// Zeek rotates files to stream.YYYY-MM-DD-HH-MM-SS.log or stream-YY-MM-DD_HH.MM.SS.log.
// Never unlink active streams or unrelated files.
function prune(dir, now, budget = limit) {
  let bytes = 0;
  const rotated = [];
  for (const file of fs.readdirSync(dir,{withFileTypes:true})) {
    if (!file.isFile() || !file.name.endsWith('.log')) continue;
    const name = path.join(dir,file.name);
    const stat = fs.statSync(name,{throwIfNoEntry:false});
    if (!stat) continue; // Zeek may have rotated the stream during the scan.
    const {size,mtimeMs} = stat;
    bytes += size;
    if (/[.-]\d{2,4}-\d\d-\d\d[-_T.].*\.log$/.test(file.name)) rotated.push({name,size,mtimeMs});
  }
  for (const log of rotated.sort((a,b)=>a.mtimeMs-b.mtimeMs)) {
    if (now-log.mtimeMs <= day && bytes <= budget) break;
    fs.unlinkSync(log.name);
    bytes -= log.size;
  }
  return bytes;
}

function health(file = status, now = Date.now()) {
  try {
    const info = JSON.parse(fs.readFileSync(file,'utf8'));
    if (!Number.isFinite(info.checkedAt) || now-info.checkedAt > 45000) info.state = 'stale';
    return info;
  } catch (err) {
    return err.code === 'ENOENT' ? null : {state:'unavailable'};
  }
}

function start() {
  const name = select(fs.readFileSync(config,'utf8').trim(),fs.readdirSync('/sys/class/net'));
  const startTime = Date.now();
  const flows = require('./flows');
  const reader = flows.reader('.',name,startTime/1000);
  const child = spawn('/opt/zeek/bin/zeek',['-i',name,path.join(__dirname,'local.zeek')],{stdio:'inherit'});
  const discovery=require('../discovery').start(name);
  let stopping = false;
  function stop(code) {
    if (stopping) return;
    stopping = true;
    process.exitCode = code;
    child.kill('SIGTERM');
    setTimeout(()=>child.kill('SIGKILL'),20000).unref();
  }
  function check() {
    if (stopping) return;
    try {
      const now = Date.now();
      const bytes = prune('.',now);
      const disk = fs.statfsSync('.');
      if (bytes > limit || disk.bavail * disk.bsize < 1024**3) {
        console.error('Zeek capture stopped: log budget exceeded or less than 1 GiB free');
        return stop(78);
      }
      const heartbeat = fs.statSync('heartbeat.log',{throwIfNoEntry:false})?.mtimeMs || 0;
      if (now - Math.max(startTime,heartbeat) > stale) throw Error('Stale Zeek heartbeat');
      const info = {interface:name, checkedAt:now, heartbeat, bytes,
        state:heartbeat >= startTime && now-heartbeat < stale ? 'running' : 'waiting'};
      try { discovery.publish(); } catch { console.error("Service discovery unavailable"); }
      try { flows.publish(reader.poll()); }
      catch (err) {
        console.error('Zeek flows:',err.message);
        info.flowError = true;
      }
      fs.writeFileSync(status+'.new',JSON.stringify(info));
      fs.chmodSync(status+'.new',0o644);
      fs.renameSync(status+'.new',status);
    } catch (err) {
      console.error(err.message);
      stop(1);
    }
  }
  process.on('SIGTERM',()=>stop(0));
  process.on('SIGINT',()=>stop(0));
  child.on('error',err=>console.error(err.message));
  child.on('close',()=>{
    clearInterval(timer);
    discovery.close();
    reader.close();
    fs.rmSync(status,{force:true});
    if (!stopping) process.exitCode = 1;
  });
  const timer = setInterval(check,15000);
  check();
}

module.exports = {select, prune, health};
if (require.main === module) start();
