'use strict';

// Small common subset for both loaders. Never assume appliance binaries or board features.
const f = require('../net2/Firewalla');
module.exports = Object.freeze({
  getName: () => 'ubuntu',
  getPlatformName: f.getPlatform,
  isFireRouterManaged: () => true,
  getNetworkStatePath: () => f.getRuntimeInfoFolder() + '/active.json',
  isBonjourBroadcastEnabled: () => false,
  isOnboardConfigSupported: () => false,
  isNicCalibrationHWEnabled: async () => false
});
