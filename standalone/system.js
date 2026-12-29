'use strict';

// FireRouter supplies explicit roles. Never promote an unassigned port to LAN or WAN.
const topology = {
  getLogicIntfNames: () => Object.keys(system.sysinfo),
  getMonitoringIntfNames: () => system.lans,
  getWanIntfNames: () => system.wans,
  getDefaultWanIntfName: () => system.wans[0],
  getPrimaryWanIntfName: () => system.wans[0],
  getWanType: () => system.wans.length ? 'single' : null
};
class LocalSystem extends require('../net2/InterfaceView')(topology) {
  refresh(interfaces) {
    const names = type => interfaces.filter(i=>i.type === type).map(i=>i.name);
    const sysinfo = Object.create(null);
    const uuidMap = Object.create(null);
    for (const i of interfaces) {
      if (!i.name || !i.uuid || sysinfo[i.name] || uuidMap[i.uuid])
        throw Error('Missing or duplicate FireRouter interface identity');
      sysinfo[i.name] = uuidMap[i.uuid] = i;
    }
    this.wans = names('wan');
    this.lans = names('lan');
    this.config = {monitoringInterface:this.lans[0]};
    this.sysinfo = this.nicinfo = sysinfo;
    this.uuidMap = uuidMap;
    return this.getLogicInterfaces();
  }
}
const system = new LocalSystem();
system.refresh([]);
module.exports = system;
