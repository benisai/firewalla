'use strict';

// Test preload only. Fail the service process on any non-loopback TCP attempt.
const {Socket} = require('node:net');
const connect = Socket.prototype.connect;
Socket.prototype.connect = function(...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof first === 'object' ? first.host : args[1];
  if (host !== '127.0.0.1') {
    console.error('Unexpected outbound connection:',host);
    process.exit(78);
  }
  return connect.apply(this,args);
};
