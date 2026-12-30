'use strict';

// Maintainer-only, explicit online check. No code from the bundle is executed.
// Reconstruct package locations and versions without guessing dependency edges.
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const bundle=require('./bundle-integrity');
const {packages,digest}=bundle.inspect(path.join(__dirname,'../.standalone',bundle.pin));
if (digest!==bundle.expected) throw Error('Unexpected Gold tree');
const dependencies=Object.fromEntries(packages.filter(p=>p.path==='node_modules/'+p.name).map(p=>[p.name,p.version]));
const lock={lockfileVersion:3,packages:{'':{dependencies},...Object.fromEntries(packages.map(p=>[p.path,{version:p.version}]))}};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'gold-advisories-'));
try {
  fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({private:true,dependencies}));
  fs.writeFileSync(path.join(dir,'package-lock.json'),JSON.stringify(lock));
  const result=spawnSync('npm',['audit','--ignore-scripts','--registry=https://registry.npmjs.org','--json'],
    {cwd:dir,encoding:'utf8',timeout:120000,maxBuffer:8*1024*1024});
  if (result.error) throw result.error;
  const report=JSON.parse(result.stdout);
  if (!report.metadata?.vulnerabilities || ![0,1].includes(result.status)) throw Error('Incomplete npm audit');
  const direct=bundle.direct.filter(n=>report.vulnerabilities[n]?.nodes.includes('node_modules/'+n));
  console.log({packages:packages.length,flaggedDirect:direct.length,...report.metadata.vulnerabilities});
  process.exitCode=result.status;
} finally { fs.rmSync(dir,{recursive:true,force:true}); }
