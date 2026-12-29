/*    Copyright 2016-2026 Firewalla Inc.
 *
 *    This program is free software: you can redistribute it and/or  modify
 *    it under the terms of the GNU Affero General Public License, version 3,
 *    as published by the Free Software Foundation.
 *
 *    This program is distributed in the hope that it will be useful,
 *    but WITHOUT ANY WARRANTY; without even the implied warranty of
 *    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *    GNU Affero General Public License for more details.
 *
 *    You should have received a copy of the GNU Affero General Public License
 *    along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */
'use strict';

const net = require('net');
const Constants = require('./Constants');

// The appliance and Ubuntu supply their own Redis client and timing settings.
module.exports = (rclient, fc, log) => class HostRecords {
  async updateIPv4Host(host) {
    let uid = host.ipv4Addr;
    let key = this.getHostKey(uid);

    let hostCopy = JSON.parse(JSON.stringify(host))

    if(hostCopy.ipv6Addr) {
      delete hostCopy.ipv6Addr
    }

    const oldHostMac = await rclient.hgetAsync(key, 'mac')
    // new host taking over this ip, remove previous entry
    if (oldHostMac != host.mac) {
      await rclient.unlinkAsync(key)
    }

    this.cleanupData(hostCopy);
    await rclient.hmsetAsync(key, hostCopy)
    await rclient.expireatAsync(key, Math.floor(Date.now() / 1000) + fc.getConfig().timing['host.redis.ip4key.expire'])
  }

  async updateMACKey(host, skipUpdatingExpireTime) {

    let hostCopy = JSON.parse(JSON.stringify(host))

    if(hostCopy.mac && hostCopy.mac === "00:00:00:00:00:00") {
      log.error("Invalid MAC Address (00:00:00:00:00:00)", new Error().stack);
      //return Promise.reject(new Error("Invalid MAC Address (00:00:00:00:00:00)"));
      return // ignore 00:00:00:00:00:00
    }

    if(hostCopy.ipv6Addr && hostCopy.ipv6Addr.constructor.name === "Array") {
      hostCopy.ipv6Addr = JSON.stringify(hostCopy.ipv6Addr);
    }

    this.cleanupData(hostCopy);

    let key = this.getMacKey(hostCopy.mac);
    await rclient.hmsetAsync(key, hostCopy)
    this.invalidateMacEntryCache(hostCopy.mac);
    const ts = hostCopy.lastActiveTimestamp || hostCopy.firstFoundTimestamp
    if (ts) await rclient.zaddAsync(Constants.REDIS_KEY_HOST_ACTIVE, ts, hostCopy.mac)

    if(skipUpdatingExpireTime) {
      return;
    } else {
      return rclient.expireatAsync(key, Math.floor(Date.now() / 1000) + fc.getConfig().timing['host.redis.mackey.expire'])
    }
  }

  getHostKey(ipv4) {
    return "host:ip4:" + ipv4;
  }

  cleanupData(data) {
    Object.keys(data).forEach((key) => {
      if(data[key] == undefined) {
        delete data[key];
      }
    })
  }

  // the stored address of a device can be stale once DHCP has leased it to another device,
  // so only the owner's mapping is removed, atomically against a concurrent takeover
  deleteIPEntryIfOwner(ip, mac) {
    return rclient.evalAsync(
      'if redis.call("hget", KEYS[1], "mac") == ARGV[1] then return redis.call("unlink", KEYS[1]) end return 0',
      1, this.getIPEntryKey(ip), mac
    )
  }

  getIPOwner(ip) {
    return rclient.hgetAsync(this.getIPEntryKey(ip), 'mac')
  }

  getIPEntryKey(ip) {
    return net.isIPv4(ip) ? this.getHostKey(ip) : this.getIPv6HostKey(ip)
  }

  getMacKey(mac) {
    return "host:mac:" + mac;
  }

  mergeHosts(oldhost, newhost) {
    let changeset = {};
    for (let i in oldhost) {
      if (newhost[i] != null) {
        if (oldhost[i] != newhost[i]) {
          changeset[i] = newhost[i];
        }
      }
    }
    for (let i in newhost) {
      if (oldhost[i] == null) {
        changeset[i] = newhost[i];
      }
    }
    return changeset;
  }

  async getMACsByTime(ts, limit) {
    const MACs = await rclient.zrevrangebyscoreAsync(Constants.REDIS_KEY_HOST_ACTIVE, '+inf', ts,
      ...(limit ? ['LIMIT',0,limit] : []));
    return MACs.filter(Boolean);
  }

  getIPv6HostKey(ip) {
    return "host:ip6:" + ip;
  }

  async updateIPv6Host(host, ipv6Addr, skipTimeUpdate) {
    skipTimeUpdate = skipTimeUpdate || false;

    if (!Array.isArray(ipv6Addr)) return

    for (const addr of ipv6Addr) {
      const key = this.getIPv6HostKey(addr)

      const existingData = await rclient.hgetallAsync(key)
      let data = null

      if (existingData && existingData.mac === host.mac) {
        // just update last timestamp for existing device
        if (!skipTimeUpdate) {
          data = {
            lastActiveTimestamp: Date.now() / 1000
          }
        }
      } else {
        await rclient.unlinkAsync(key)
        data = {
          mac: host.mac
        };
        if (!skipTimeUpdate) {
          data.firstFoundTimestamp = Date.now() / 1000;
          data.lastActiveTimestamp = Date.now() / 1000;
        }
      }

      if (data) {
        await rclient.hmsetAsync(key, data)
        await rclient.expireatAsync(key, Math.floor(Date.now() / 1000) + fc.getConfig().timing['host.redis.ip6key.expire'])
      }
    }
  }

  filterOldDevices(hostList) {
    const validHosts = hostList.filter(host => host.o.mac != null)
    const activeHosts = {}
    for (const index in validHosts) {
      const host = validHosts[index]
      const ip = host.o.ipv4Addr
      if(!ip) {
        continue
      }

      if(!activeHosts[ip]) {
        activeHosts[ip] = host
      } else {
        const existingHost = activeHosts[ip]

        // new one is newer
        if(parseFloat(existingHost.lastActiveTimestamp || 0) < parseFloat(host.o.lastActiveTimestamp || 0)) {
          activeHosts[ip] = host
        }
      }
    }

    return Object.values(activeHosts).filter((host, index, array) => array.indexOf(host) == index)
  }
};
