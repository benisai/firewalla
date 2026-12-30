'use strict';

// Run before importing any third-party module. Keep the appliance checkout intact.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const assert = require('node:assert/strict');
const pin = '17fb6b5903d32dec3a04b3ac0f8119ec52596c30';
const expected = '596b85359d0581bed1bba8ed1f8b4d2545c0686bbaf2a3be292fc36f83129632';
const direct = ['redis','express','ip','ip-address','lodash','uuid','validator','useragent'];

function inspect(root, privileged = false) {
  const hash = createHash('sha256');
  const packages = [];
  let files = 0, addons = 0;
  function walk(name) {
    const file = path.join(root,name);
    const stat = fs.lstatSync(file);
    if (privileged && (stat.uid !== 0 || (!stat.isSymbolicLink() && (stat.mode & 0o6022))))
      throw Error('Unsafe ownership or permissions on '+file);
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(file).sort()) walk(path.join(name,child));
      return;
    }
    const link = stat.isSymbolicLink();
    if (!link && !stat.isFile()) throw Error('Unexpected file type '+name);
    const bytes = link ? Buffer.from(fs.readlinkSync(file)) : fs.readFileSync(file);
    hash.update(JSON.stringify([name,link,bytes.length])).update(bytes);
    files++;
    if (name.endsWith('.node')) addons++;
    if (!link && /(^|\/)node_modules\/(?:@[^/]+\/)?[^/]+\/package\.json$/.test(name)) {
      const {name:pkg,version} = JSON.parse(bytes);
      packages.push({path:name.slice(0,-13),name:pkg,version});
    }
  }
  walk('node_modules');
  return {digest:hash.digest('hex'),files,addons,packages};
}

function verify(app) {
  assert.equal(process.versions.node.split('.')[0],'24');
  assert.ok(process.execArgv.includes('--no-addons'),'Native add-ons must be disabled');
  assert.equal(fs.readFileSync(app+'/scripts/NODE_MODULES_REVISION.gold','utf8').trim(),pin);
  const root = app+'/.standalone/'+pin;
  const modules = root+'/node_modules';
  assert.equal(fs.realpathSync(modules),modules);
  assert.equal(fs.realpathSync(app+'/firerouter/node_modules'),modules);
  const result = inspect(root,true);
  assert.equal(result.digest,expected,'Gold dependencies differ from the reviewed tree');
  console.log('Gold bundle verified, '+result.files+' entries, '+result.packages.length+' packages, '+result.addons+' native add-ons disabled.');
}
module.exports = {inspect,pin,expected,direct,verify};
if (require.main === module) verify(process.cwd());
