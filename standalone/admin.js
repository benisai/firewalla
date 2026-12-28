'use strict';

// Generate a high-entropy local credential. Store only its digest.
const fs = require('node:fs');
const path = require('node:path');
const {randomBytes, createHash} = require('node:crypto');
const file = process.argv[2] || path.join(__dirname, '../.standalone/admin.sha256');
const key = randomBytes(32).toString('base64url');
fs.writeFileSync(file, createHash('sha256').update(key).digest('hex') + '\n',
  {mode:0o600,flag:'wx'});
console.log('Save your administrator key now. It will not be displayed again.');
console.log(key);
