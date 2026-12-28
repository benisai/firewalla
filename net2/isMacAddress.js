'use strict';

module.exports = function isMacAddress(mac) {
  const macAddressPattern = /^([0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/
  return macAddressPattern.test(mac)
};
