/*    Copyright 2019-2026 Firewalla Inc.
 *
 *    This program is free software: you can redistribute it and/or modify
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

let instance = null;
const log = require('../util/logger.js')(__filename);
const rclient = require('../util/redis_manager').getRedisClient();
const ns = require('./network_setup.js');
const { exec, execFile } = require('child-process-promise');
const { spawn } = require('child_process')
const readline = require('readline');
const _ = require('lodash');
const pl = require('../platform/PlatformLoader.js');
const platform = pl.getPlatform();
const r = require('../util/firerouter.js');
const op = require('./onboard_profile.js');
const AsyncLock = require('async-lock');
const lock = new AsyncLock();

const fsp = require('fs').promises;
const crypto = require('crypto');
const util = require('../util/util.js');
const validateConfig = require('./validate_config');
const { spawnWpaCliInteractive, parseSsidTempDisabled } = require('../util/wpa_cli.js');
const pluginConfig = require('../util/config.js').getConfig();

const LOCK_SWITCH_WIFI = "LOCK_SWITCH_WIFI";
const LOCK_CONFIG_RW = "LOCK_CONFIG_RW";
// the shortest interval between WLAN scans while the Wi-Fi client is connected
const WLAN_SCAN_MIN_INTERVAL_STA_CONNECTED = 60000;
// right after the Wi-Fi client connected, a list scanned up to WLAN_SCAN_MAX_AGE_STA_JUST_CONNECTED ago is returned without scanning
const WLAN_SCAN_NO_SCAN_AFTER_STA_CONNECTED = 120000;
const WLAN_SCAN_MAX_AGE_STA_JUST_CONNECTED = 300000;

// the app checks a WAN live again right after it passed, before it finishes the setup of a WAN
const LIVE_PASS_REUSE_MAX_AGE = 10000;
// how long a check waits for the lease of the uplink a Wi-Fi WAN just joined
const LEASE_WAIT_FOR_CHECK = 20000;

// no failure, and the http check got the expected page: no captive portal, whose login the app may be waiting for
function isCleanPass(result) {
  const http = result && result.http;
  return Boolean(result && result.active && _.isEmpty(result.failures) && http && http.statusCode === http.expectedCode
    && !http.redirectURL && !http.contentMismatch);
}

// TEMP-DISABLED reasons that mean the credentials were rejected, wpa_supplicant's retry won't help
const EARLY_FAIL_REASONS = new Set(['WRONG_KEY', 'AUTH_FAILED']);

const WPA_ALLOWED_KEYS = new Set([
  'ssid', 'psk', 'key_mgmt', 'eap', 'identity', 'password',
  'phase1', 'phase2', 'ca_cert', 'client_cert', 'private_key',
  'bssid', 'priority', 'scan_ssid', 'proto', 'pairwise', 'group',
  'anonymous_identity', 'domain_suffix_match', 'altsubject_match',
  // WPA3 and WPA2/WPA3 uplinks, as the app sends them
  'ieee80211w', 'sae_password',
]);

const Promise = require('bluebird');

class NetworkConfigManager {
  constructor() {
    if(instance === null) {
      this.wanTestResult = {};
      this._livePass = {};
      this._otherChecks = {};
      this._runningChecks = {};
      instance = this;
    }

    return instance;
  }

  async getPhyInterfaceNames() {
    const intfs = await exec("ls -l /sys/class/net | awk '/^l/ && !/virtual/ {print $9}'").then((result) => result.stdout.split("\n").filter(line => line.length > 0));
    return intfs;
  }

  async getWANs() {
    const configs = await ns.getWANs();
    return configs;
  }

  async getLANs() {
    const configs = await ns.getLANs();
    return configs;
  }

  async getInterfaces() {
    const configs = await ns.getInterfaces();
    return configs;
  }

  async getInterface(intf) {
    return ns.getInterface(intf);
  }

  async getInterfaceSimple(intf) {
    const pluginLoader = require('../plugins/plugin_loader.js');
    const plugin = pluginLoader.getPluginInstance('interface', intf);
    // ethX interfaces are always presented in config for now

    if(!plugin) {
      return {carrier : 0};
    }

    const result = (await plugin.readyToConnect().catch((err) => false)) ? 1 : 0;
    return { carrier : result };
  }

  isSwitchingWifi() {
    return lock.isBusy(LOCK_SWITCH_WIFI)
  }

  async switchWifi(intf, ssid, params = {}, testOnly = false) {
    const pluginLoader = require('../plugins/plugin_loader.js');
    return new Promise((resolve, reject) => {
      lock.acquire(LOCK_SWITCH_WIFI, async (done) => {
        let checkTask = null;
        let monitor = null;
        let finished = false;
        // from preparing the selection on, the platform may have moved things for the new uplink
        let selecting = false;
        // every exit goes through here so the lock is released once, cleanup runs after claiming the exit
        const finish = async (errors, cleanup) => {
          if (finished)
            return;
          finished = true;
          clearInterval(checkTask);
          if (monitor)
            monitor.quit();
          if (cleanup)
            await cleanup();
          // back on the previous uplink, nothing to wait for
          if (heldBySwitch && !_.isEmpty(errors))
            await pluginLoader.releasePublishes(intf, "switch failed").catch(() => {});
          if (selecting)
            await platform.onSwitchWifiFinished(intf, _.isEmpty(errors) && !testOnly).catch((err) => {
              log.error(`Failed to finish the switch on ${intf}`, err.message);
            });
          done(null, errors);
        };
        let undoDisable = null;
        let heldBySwitch = false;
        try {
          // only the config is needed, the state of the interface takes many commands while a config apply keeps the box busy
          const iface = await ns.getInterface(intf, false);
          const ssidHex = util.getHexStrArray(ssid).map(hex => `\\x${hex}`).join("");
          if (!iface) {
            await finish([`Interface ${intf} is not found`]);
            return;
          }
          const config = iface.config;
          if (config.enabled !== true) {
            await finish([`Interface ${intf} is not enabled`]);
            return;
          }
          if (config.meta.type !== "wan") {
            await finish([`Interface ${intf} is not a WAN interface`]);
            return;
          }
          if (!config.wpaSupplicant) {
            await finish([`wpa_supplicant is not configured on ${intf}`]);
            return;
          }
          const wpaCliPath = await platform.getWpaCliBinPath();
          const socketDir = `${r.getRuntimeFolder()}/wpa_supplicant/${intf}`;
          const wpaCli = (...args) => execFile("sudo", [wpaCliPath, "-p", socketDir, "-i", intf, ...args]);
          const wpaCliOK = (...args) => wpaCli(...args).then((result) => util.expectWpaCliOK(result, args));
          const isWPAComplate = async () => {
            return await exec(`sudo ${wpaCliPath} -p ${socketDir} -i ${intf} status | grep wpa_state`).then(result => result.stdout.trim().endsWith("=COMPLETED")).catch((err) => false);
          };
          // refresh interface link state to relinquish resources due to potential driver bug
          const resetLinkIfNeeded = async () => {
            if (platform.needResetLinkBeforeSwitchWifi()) {
              await execFile("sudo", ["ip", "link", "set", intf, "down"]).catch((err) => {});
              await execFile("sudo", ["ip", "link", "set", intf, "up"]).catch((err) => {});
            }
          };
          const networks = await exec(`sudo ${wpaCliPath} -p ${socketDir} -i ${intf} list_networks | tail -n +2`).then(result => result.stdout.trim().split('\n').map(line => {
            // TODO: taking care of SSID with '\t'?
            const [id, ssid, bssid, flags] = line.split('\t', 4);
            const hexArray = [];
            for (let i = 0; i < ssid.length; i++) {
              if (ssid.substring(i).startsWith("\\x")) {
                hexArray.push(ssid.substr(i + 2, 2));
                i += 3;
              } else {
                hexArray.push(util.getHexStrArray(ssid.substr(i, 1))[0]);
              }
            }
            const ssidHex = hexArray.map(hex => `\\x${hex}`).join("");
            return {id, ssid, ssidHex, bssid, flags};
          })).catch(err => {
            log.error('Failed to parse network list', err)
            return []
          });
          const currentNetwork = networks.find(n => n.flags && n.flags.includes("CURRENT"));
          const state = await isWPAComplate();
          const isCurrentSsid = currentNetwork && (currentNetwork.ssid === ssid || currentNetwork.ssidHex === ssidHex);
          if (isCurrentSsid && state === true) {
            log.info(`WPA state is already complete on current SSID ${ssid}, no need to switch`);
            await finish([]);
            // e.g. joined while the config that added it was applied
            if (!testOnly)
              this._checkSwitchedWan(intf, 0).catch((err) => {
                log.warn(`Failed to check the WAN switched to ${ssid} on ${intf}`, err.message);
              });
            return;
          }
          // a real switch: what firewalla reloads for it waits until the WAN is up on the new uplink
          // a hold the config apply started stays with it if the switch fails
          if (!testOnly)
            heldBySwitch = pluginLoader.holdPublishes(intf, `switch to ${ssid}`);
          await platform.prepareSwitchWifi();
          await resetLinkIfNeeded();
          let selectedNetwork = networks.find(n => n.ssid === ssid || n.ssidHex === ssidHex); // in case of non-ascii characters, need to compare with hex string
          if (!selectedNetwork) {
            log.info(`ssid ${ssid} is not configured in ${intf} settings yet, will try to add a new network ...`);
            const networkId = await wpaCli("add_network").then((result) => result.stdout.trim()).catch((err) => null);
            if (networkId === null) {
              await finish([`Failed to add new network ${ssid}`]);
              return;
            }
            selectedNetwork = {id: networkId, ssid: ssid, bssid: params.bssid, flags: null};
          }
          // select_network disables all other networks, re-enable the ones that were enabled
          const enableOthers = async (keptId) => {
            for (const network of networks) {
              if (network.id !== keptId && (!network.flags || !network.flags.includes("DISABLED")))
                await wpaCli("enable_network", String(network.id)).catch((err) => { });
            }
          };
          // switch back to the previous setup
          const restorePrevious = async () => {
            await resetLinkIfNeeded();
            // restore config from configuration file
            await wpaCli("reconfigure").catch((err) => { });
            if (currentNetwork) // switch back to previous ssid
              await wpaCli("select_network", String(currentNetwork.id)).catch((err) => { });
            else // deselect ssid
              await wpaCli("disable_network", String(selectedNetwork.id)).catch((err) => { });
            await enableOthers(currentNetwork ? currentNetwork.id : undefined);
          };
          if (!params.hasOwnProperty("ssid"))
            params.ssid = ssid;
          const invalidKey = Object.keys(params).find(key => !WPA_ALLOWED_KEYS.has(key));
          // an empty key is itself invalid, so compare with undefined rather than test truthiness
          if (invalidKey !== undefined) {
            await finish([`Invalid wpa_supplicant parameter: ${invalidKey}`]);
            return;
          }
          // stop any attempt with the old settings, it reports nothing for this network once disabled
          await wpaCli("disable_network", String(selectedNetwork.id)).catch((err) => { });
          // a setup error leaves the target as enabled as it was before the disable above
          // flags is the raw list_networks column, match the exact token so [TEMP-DISABLED] still counts as enabled
          if (networks.includes(selectedNetwork) && !(selectedNetwork.flags && selectedNetwork.flags.includes("[DISABLED]")))
            undoDisable = () => wpaCli("enable_network", String(selectedNetwork.id)).catch((err) => { });
          // watch the control socket so an attempt rejected for its credentials fails right away, attached only
          // after the disable above: wpa_supplicant sends a monitor only events raised after it attaches
          const attached = await new Promise((resolve) => {
            const timer = setTimeout(() => resolve(false), 2000);
            monitor = spawnWpaCliInteractive({
              wpaCliPath, socketDir, intf, timeout: '45s', completeLines: true,
              onLine: (line) => {
                // PONG means the monitor connection is attached, wpa_cli reads stdin only after that
                if (/(^|> )PONG$/.test(line)) {
                  clearTimeout(timer);
                  resolve(true);
                  return;
                }
                const event = parseSsidTempDisabled(line);
                if (!event || finished || event.id !== String(selectedNetwork.id))
                  return;
                log.warn(`wpa_supplicant temporarily disabled ${ssid} on ${intf}, reason ${event.reason}`);
                // other reasons such as CONN_FAILED can be transient and wpa_supplicant retries, keep polling
                if (EARLY_FAIL_REASONS.has(event.reason))
                  finish([event.reason], restorePrevious);
              }
            });
            monitor.child.on('error', (err) => {
              log.warn(`Failed to run wpa_cli monitor on ${intf}`, err.message);
              resolve(false);
            });
            monitor.child.on('exit', () => resolve(false));
            monitor.write('ping');
          });
          if (!attached) {
            log.warn(`wpa_cli monitor is not attached on ${intf}, will only poll the connection state`);
            monitor.quit();
            monitor = null;
          }
          for (const key of Object.keys(params)) {
            const value = await util.generateWpaSupplicantConfig(key, params);
            // the key is allowlisted above but the value is caller supplied, keep it out of a shell
            const error = await wpaCliOK("set_network", String(selectedNetwork.id), key, String(value)).then(() => null)
              .catch((err) => util.wpaCliFailureMessage(err, `set ${key} on ${intf}`));
            if (error) {
              await finish([error], undoDisable);
              return;
            }
          }
          // only now that the network is set up, as preparing may disconnect the current uplink
          const bssid = params.bssid || (selectedNetwork.bssid && selectedNetwork.bssid !== "any" ? selectedNetwork.bssid : null);
          selecting = true;
          const disconnected = await platform.prepareSelectWifi(intf, ssid, bssid, selectedNetwork.id).catch((err) => {
            log.error(`Failed to prepare selecting ${ssid} on ${intf}`, err.message);
            return false;
          });
          let error = await wpaCliOK("select_network", String(selectedNetwork.id)).then(() => null).catch((err) => err.message);
          if (error) {
            await finish([error], disconnected ? restorePrevious : undoDisable);
            return;
          }
          // the attempt may already have failed while select_network was returning
          if (finished)
            return;
          const t1 = Date.now() / 1000;
          let t2 = null;
          checkTask = setInterval(async () => {
            if (finished)
              return;
            const state = await isWPAComplate();
            if (finished)
              return;
            if (state === true) {
              if (!testOnly) {
                log.info(`WPA state complete on new SSID ${ssid}, enabling other networks`);
                await finish([], () => enableOthers(selectedNetwork.id));
                this._checkSwitchedWan(intf, t1 * 1000).catch((err) => {
                  log.warn(`Failed to check the WAN switched to ${ssid} on ${intf}`, err.message);
                });
                return;
              }
            } else {
              t2 = Date.now() / 1000;
              await wpaCli("bssid_ignore", "clear").catch((err) => { });
              if (finished)
                return;
            }
            // if timeout exceeded or test only is set and connection is successful, switch back to previous setup
            if (t2 - t1 > 30 || state === true && testOnly) {
              await finish(state === true ? [] : [`Failed to switch to ${ssid}`], restorePrevious);
            }
          }, 3000);
        } catch(err) {
          await finish([err], undoDisable)
        }
      }, (err, ret) => {
        platform.setDFSScanState(false);
        if (err)
          reject(err);
        else
          resolve(ret);
      });
    });
  }

  // a Wi-Fi WAN that just joined an uplink has no usable address, DNS or routes until its lease is applied, a check before fails
  // and the app checks again a round later. Until the deadline, the check then goes on as before
  // ofNewUplink: wait whether or not another WAN is ready
  async _awaitLease(intfPlugin, deadline, ofNewUplink = false) {
    const awaiting = () => ofNewUplink && intfPlugin.isAwaitingNewUplinkLease ? intfPlugin.isAwaitingNewUplinkLease()
      : intfPlugin.isAwaitingLease ? intfPlugin.isAwaitingLease() : false;
    while (intfPlugin && Date.now() < deadline && await Promise.resolve(awaiting()).catch(() => false))
      await util.delay(1000);
  }

  // leaseDeadline: until when to wait for the lease, e.g. of a caller that waited for it already
  async checkWanConnectivity(iface, options = {pingTestCount: 1}, leaseDeadline = Date.now() + LEASE_WAIT_FOR_CHECK) {
    const pluginLoader = require('../plugins/plugin_loader.js');
    const intfPlugin = pluginLoader.getPluginInstance("interface", iface);
    if (!intfPlugin)
      throw new Error(`Interface ${iface} is not found in network config`);
    if (!intfPlugin.isWAN())
      throw new Error(`Interface ${iface} is not a WAN interface`);

    await this._awaitLease(intfPlugin, leaseDeadline);

    let result = {};

    // always enable ping/dns test in manual test
    options.pingTestEnabled = true;
    options.dnsTestEnabled = true;
    result = await intfPlugin.checkWanConnectivity(["1.1.1.1", "8.8.8.8", "9.9.9.9"], 1, 0.5, "github.com", options);
    if (result.dns === null) {
      result.dns = false;
    }

    // if carrier not ready, just skip http testings
    if(result.carrier) {
      const sites = options.httpSites || ["http://captive.apple.com", "http://cp.cloudflare.com", "http://clients3.google.com/generate_204"];

      // use firewalla-hosted captive check page to check status code as well as content
      let httpResult = await intfPlugin.checkHttpStatus("http://captive.firewalla.com", 200, "<html><body>FIREWALLA SUCCESS</body></html>\n");
      if (!httpResult) {
        httpResult = await Promise.any(sites.map(async (site) => {
          const result = await intfPlugin.checkHttpStatus(site);
          if(!result) {
            throw new Error("http check failed on site " + site);
          }
          return result;
        })).catch((err) => {
          log.error("Failed to check http status on all sites, err:", err.message);
        });
      }
      // return if any of them succeeds
      if (httpResult) {
        result.http = httpResult;
      }
    }

    result.ts = Math.floor(new Date() / 1000);

    this.wanTestResult[iface] = result.ts;
    // whoever asked, a pass from before is not taken again after a check with another result, e.g. a captive portal
    if (!isCleanPass(result))
      this._otherChecks[iface] = (this._otherChecks[iface] || 0) + 1;

    if (result.active) {
      // if the wan is active after live check, immediately set the wan connectivity status to true on this wan to speed up the status update
      // propagate it like WanConnCheckSensor does, so the routing plugin can select this wan now instead of after the next periodic check
      const event = require('./event.js');
      intfPlugin.propagateEvent(event.buildEvent(event.EVENT_WAN_CONN_CHECK, {intf: iface, active: true, forceState: true, failures: []}));
    } else if (pluginLoader.isPublishHoldJoined(iface)
      && !(intfPlugin.isAwaitingNewUplinkLease && await intfPlugin.isAwaitingNewUplinkLease().catch(() => false))) {
      // no event for a failed manual check, it ends a hold of the WAN on its new uplink itself, once the lease is there
      await pluginLoader.releasePublishes(iface, "check failed").catch(() => {});
    }

    return result;
  }

  // a WAN that switched uplink and is not ready waits for the periodic check, up to 20s apart and skipped while a config is
  // applied. A live check as soon as it has the lease of the new uplink lets routing take it at once, its result propagates
  // like a manual one. The address of the old uplink stays until that lease replaces it, a lease with the same address
  // changes nothing and the check runs after the wait. since: when the switch selected the uplink, 0 if it had joined already
  async _checkSwitchedWan(intf, since) {
    const pluginLoader = require('../plugins/plugin_loader.js');
    const intfPlugin = pluginLoader.getPluginInstance("interface", intf);
    if (!intfPlugin || intfPlugin.isReady())
      return;
    // a static IPv4 address raises no address change
    const awaitingLease = async () => (Boolean(_.get(intfPlugin, "networkConfig.dhcp")) && (intfPlugin.ipChangeTs || 0) < since)
      || Boolean(intfPlugin.isAwaitingLease && await intfPlugin.isAwaitingLease().catch(() => false));
    for (let i = 0; i < 20 && await awaitingLease(); i++)
      await util.delay(1000);
    if (intfPlugin.isReady() || _.isEmpty(await intfPlugin.getIPv4Addresses().catch(() => null)))
      return;
    log.info(`Checking the WAN connectivity of ${intf} after it switched uplink`);
    await this._liveCheckWan(intf);
  }

  // a live check of a WAN that passed seconds ago without a captive portal is taken again while nothing of the WAN changed
  // since: its config, no event of its link, uplink, address or DNS, no check with another result, and it is still ready.
  // A caller joins a check of the WAN that is running already: the app's check runs while the one after an uplink switch does,
  // and the http check of the second one would be skipped and fall back to other sites
  async _liveCheckWan(name) {
    const pluginLoader = require('../plugins/plugin_loader.js');
    const intfPlugin = pluginLoader.getPluginInstance("interface", name);
    // a reapply configures every instance again with an equal copy of its config. The addresses, as a lease that expires or
    // fails raises no event
    // the counters read after the lookup, a change meanwhile is in them
    const state = async () => {
      if (!intfPlugin)
        return null;
      const ip4s = await intfPlugin.getIPv4Addresses().catch(() => null);
      return _.cloneDeep([intfPlugin.networkConfig, intfPlugin.stateChangeCount, this._otherChecks[name], ip4s]);
    };
    // the lease of a new uplink first: a check that started before it would not be joined by one after it, e.g. the app's check
    // and the one after an uplink switch, whose http checks of the same page would collide. Also while another WAN is ready, as
    // the one after the switch waits for it then too. The check takes the same deadline
    const leaseDeadline = Date.now() + LEASE_WAIT_FOR_CHECK;
    await this._awaitLease(intfPlugin, leaseDeadline, true);
    const last = this._livePass[name];
    const age = last && this._now() - last.ts;
    // the same instance, not one the WAN was created again as
    if (last && last.plugin === intfPlugin && age >= 0 && age < LIVE_PASS_REUSE_MAX_AGE && intfPlugin && intfPlugin.isReady()
      && _.isEqual(await state(), last.state)) {
      log.info(`Taking the live check of ${name} that passed ${age}ms ago`);
      return _.cloneDeep(last.result);
    }
    delete this._livePass[name];
    const before = await state();
    const running = this._runningChecks[name];
    if (running && running.plugin === intfPlugin && _.isEqual(running.state, before)) {
      log.info(`Joining the running live check of ${name}`);
      return _.cloneDeep(await running.promise);
    }
    const check = {plugin: intfPlugin, state: before, promise: this.checkWanConnectivity(name, {pingTestCount: 1}, leaseDeadline)};
    this._runningChecks[name] = check;
    let result;
    try {
      result = await check.promise;
    } finally {
      if (this._runningChecks[name] === check)
        delete this._runningChecks[name];
    }
    if (isCleanPass(result) && intfPlugin && _.isEqual(await state(), before))
      this._livePass[name] = {plugin: intfPlugin, ts: this._now(), state: before, result: _.cloneDeep(result)};
    return result;
  }

  // a monotonic clock, unlike Date.now() not moved by a clock correction
  _now() {
    return Number(process.hrtime.bigint() / 1000000n);
  }

  getWanTestResult() {
    return this.wanTestResult;
  }

  async isAnyWanConnected(options = {}) {
    const pluginLoader = require('../plugins/plugin_loader.js');
    const routingPlugin = pluginLoader.getPluginInstance("routing", "global");
    if (!routingPlugin) {
      return null;
    }

    const overallStatus = routingPlugin.isAnyWanConnected();
    const wans = overallStatus && overallStatus.wans;
    if(_.isEmpty(wans)) {
      return overallStatus;
    }

    const results = {};

    if(options.live) {
      const promises = [];

      for(const name in wans) {
        let checkFunc = async () => {
          results[name] = await this._liveCheckWan(name);
        };
        promises.push(checkFunc());
      }

      await Promise.all(promises);
    } else {
      for(const name in wans) {
        const intfPlugin = pluginLoader.getPluginInstance("interface", name);
        results[name] = intfPlugin.getWanStatus();
      }
    }

    overallStatus.wans = results;
    return overallStatus;
  }

  async getWlanAvailable(intf) {
    await platform.setDFSScanState(true);
    const iwScan = spawn('sudo', ['timeout', '20s', 'iw', 'dev', intf, 'scan'])
    iwScan.on('error', err => {
      log.error('Error running wpa_cli', err.message)
    })
    iwScan.on('exit', code => {
      if (code)
        log.warn('iw scan exited with code', code)
    })

    const rl = readline.createInterface({input: iwScan.stdout});

    const results = []
    let wlan, ie

    for await (const line of rl) {
      try {
        if (line.startsWith('BSS ')) {
          wlan && results.push(wlan)

          const mac = line.substring(4, 21).toUpperCase()
          wlan = { mac }
        }

        const ln = line.trimStart() // don't trim end in case SSID has trailing spaces

        if (ln.startsWith('signal:')) {
          // https://git.kernel.org/pub/scm/linux/kernel/git/jberg/iw.git/tree/nl80211.h
          // * @NL80211_BSS_SIGNAL_MBM: signal strength of probe response/beacon
          // *  in mBm (100 * dBm) (s32)
          // * @NL80211_BSS_SIGNAL_UNSPEC: signal strength of the probe response/beacon
          // *  in unspecified units, scaled to 0..100 (u8)
          //
          // if unspecified unit, it's be positive number, while it's negative in dBm
          wlan.signal = Number(ln.substring(8).split(' ')[0])
        }
        else if (ln.startsWith('freq:')) {
          wlan.freq = Number(ln.substring(6))
        }
        else if (ln.startsWith('SSID:')) {
          const escaped = ln.substring(6)
          wlan.ssid = util.parseEscapedString(escaped)
          const testSet = new Set(wlan.ssid)
          if (testSet.size == 1 && testSet.values().next().value == '\x00') {
            wlan.ssid = ""
          }
        }
        // else if (ln.startsWith('HT Operation:')) {
        //   ie = { }
        // }
        else if (ln.startsWith('* primary channel:')) {
          wlan.channel = Number(ln.substring(19))
        }
        else if (ln.startsWith('RSN:')) {
          const index = ln.indexOf('Version:')
          ie = { ver: Number(ln.substring(index + 8)) }
          wlan.rsn = ie
        }
        else if (ln.startsWith('WPA:')) {
          const index = ln.indexOf('Version:')
          ie = { ver: Number(ln.substring(index + 8)) }
          wlan.wpa = ie
        }
        else if (ln.startsWith('* Group cipher:')) {
          ie.group = ln.substring(16)
        }
        else if (ln.startsWith('* Pairwise ciphers:')) {
          ie.pairwises = ln.substring(20).trim().split(' ')
        }
        else if (ln.startsWith('* Authentication suites:')) {
          const splited = ln.substring(25).trim().split(' ')

          ie.suites = []
          let i = 0
          while (i < splited.length) {
            if (splited[i].includes('IEEE')) {
              ie.suites.push(splited[i]  + " " + splited[i+1])
              i += 2
            } else {
              ie.suites.push(splited[i])
              i ++
            }
          }
        }
      } catch(err) {
        log.error('Error parsing line', line, '\n', err)
      }
    }

    if (wlan) results.push(wlan)

    const selfWlanMacs = await this._getSelfWlanMacs()
    await platform.setDFSScanState(false);

    return _.sortBy(results.filter(r => !selfWlanMacs.includes(r.mac)), 'channel')
  }

  // wait for scan done before parsing result if waitForScan is set to true
  async getWlansViaWpaSupplicant(waitForScan = false) {
    if(!waitForScan) {
      // the exclusive WLAN sibling need to wait for scan result before parsing result
      waitForScan = !!platform.getExclusiveWLANSibling(platform.getAPScanInterface())
    }
    log.info(`getWlansViaWpaSupplicant ${waitForScan ? '' : 'without waiting result'}`)
    const pluginLoader = require('../plugins/plugin_loader.js')
    const WLANInterfacePlugin = require('../plugins/interface/wlan_intf_plugin');
    if (!waitForScan && this.getRecentWlanScan(WLAN_SCAN_MAX_AGE_STA_JUST_CONNECTED)) {
      // a scan takes the radio off the connected STA's channel for seconds, cutting the WAN and the AP on the same radio,
      // while clients poll the list every few seconds. Right after the STA connected the list from before is still good
      const staIntf = platform.getWifiClientInterface();
      const staPlugin = staIntf && pluginLoader.getPluginInstance('interface', staIntf);
      if (staPlugin && _.get(await staPlugin.getWpaStatus().catch(() => null), "wpa_state") === "COMPLETED") {
        const justConnected = Date.now() - (staPlugin.wpaConnectedTs || 0) < WLAN_SCAN_NO_SCAN_AFTER_STA_CONNECTED;
        const recent = this.getRecentWlanScan(justConnected ? WLAN_SCAN_MAX_AGE_STA_JUST_CONNECTED : WLAN_SCAN_MIN_INTERVAL_STA_CONNECTED);
        if (recent) {
          log.info(`${staIntf} is connected, returning the ${recent.length} SSIDs scanned ${Math.round((Date.now() - this.lastWlanScan.ts) / 1000)}s ago`);
          return recent;
        }
      }
    }
    const apScanInterface = platform.getAPScanInterface();
    if (!waitForScan) {
      const searching = await this._getSearchingStaWlans(apScanInterface).catch((err) => {
        log.warn('Failed to read the scan results of the Wi-Fi client', err.message);
        return null;
      });
      if (searching)
        return searching;
    }
    const intfPlugin = pluginLoader.getPluginInstance('interface', apScanInterface);
    if (!intfPlugin) {
      log.warn(`AP scan interface ${apScanInterface} is not found in network config`);
      return [];
    }
    if (await intfPlugin.isInterfacePresent() === false) {
      log.warn(`WLAN interface ${apScanInterface} is not present yet`);
      return [];
    }

    const apScanAcquired = await WLANInterfacePlugin.prepareAPScanInterface(apScanInterface);
    try {
      const wpaCliPath = await platform.getWpaCliBinPath();
      const ctlSocket = `${r.getRuntimeFolder()}/wpa_supplicant/${apScanInterface}`

      // manually create a promise to return right after result parsing is finished, without waiting for process exit
      const deferred = {}
      deferred.promise = new Promise((resolve, reject) => {
        deferred.resolve = resolve
        deferred.reject = reject
      })

      await platform.setDFSScanState(true);
      const results = []

      let state = 'waitForResult'
      const scanResultCommand = platform.getWpaCliScanResultCommand();

      const { child: wpaCli } = spawnWpaCliInteractive({
        wpaCliPath, socketDir: ctlSocket, intf: apScanInterface, timeout: '25s',
        onLine: line => { try {
          log.debug(state, line)

          // as stdin and stdout are separate streams, the order between input output streams cannot be guaranteed
          // so the state machine here is not strict and only distinguishes the result parsing state

          // wait for scan finish
          // ignore FAIL-BUSY event, the ongoing scan will emit result event anyway
          if (waitForScan && line.includes('CTRL-EVENT-SCAN-FAILED')) {
            wpaCli.stdin.writable && wpaCli.stdin.write('quit\n', () => {
              log.verbose('quit written')
            })
            // reject immediately instead of waiting for timeout
            deferred.reject(new Error('Scan failed', line.substring(line.indexOf('CTRL'))))
            return
          }
          if (waitForScan && line.includes('CTRL-EVENT-SCAN-RESULTS')) {
            waitForScan = false
            log.info('scan done, getting result')
            wpaCli.stdin.writable && wpaCli.stdin.write(scanResultCommand + '\n', () => {
              log.verbose(scanResultCommand + ' written')
            })
            return
          }

          if (line.match(/^(> )?bssid \/ frequency/)) {
            log.verbose('result header seen, state => parsingResult')
            state = 'parsingResult'
            return
          }

          switch (state) {
            case 'parsingResult':
              if (line.startsWith('>')) {
                log.verbose('prompt seen, quit')
                state = 'done'
                deferred.resolve()

                wpaCli.stdin.writable && wpaCli.stdin.write('quit\n', () => {
                  log.verbose('quit written')
                })
                break
              }
              if (line.startsWith('<')) {
                log.verbose('ignoring event', line)
                break
              }

              const wlan = this._parseBssLine(line)
              if (!wlan) {
                log.verbose('ignoring line', line)
                break
              }
              results.push(wlan)

              break
            case 'done':
              // do nothing
          }
        } catch(err) {
          log.error(`Error parsing line \"${line}\"\n`, err)
        } }
      })
      wpaCli.on('error', err => {
        log.error('Error running wpa_cli', err.message)
      })
      wpaCli.on('exit', code => {
        // if the code is 255, wpa_supplicant is probably not initialized
        switch(code) {
          case 124: // timeout
          case 255: // wpa_supplicant not initialized
            deferred.reject(new Error(`wpa_cli exited with ${code}`))
            break;
          default:
            log.info('wpa_cli exited with code', code)
        }

        deferred.resolve()
      })

      // start scan right away
      wpaCli.stdin.write('scan\n', () => {
        log.verbose('scan wirtten')
        // only write after previous one finishes
        if (!waitForScan) {
          log.info('not waitForScan, getting result')
          wpaCli.stdin.write(scanResultCommand + '\n', () => {
            log.info(scanResultCommand + ' written')
          })
        }
      })

      const selfWlanMacs = await this._getSelfWlanMacs()

      return await new Promise((resolve, reject) => {
        deferred.promise.then(() => {
          log.verbose('returning')
          const final = results.filter(r => !selfWlanMacs.includes(r.mac))
          log.info(`Found ${final.length} SSIDs`)
          // the scan interface drops its results soon after, a switch to one of the SSIDs may still need them
          if (final.length)
            this.lastWlanScan = {ts: Date.now(), wlans: final};
          resolve(final)
        }).catch((err) => {
          reject(err)
        });
      });
    } finally {
      await platform.setDFSScanState(false);
      if (apScanAcquired) {
        WLANInterfacePlugin.releaseAPScanInterface();
      }
    }
  }

  // a Wi-Fi client searching for its network scans all channels every few seconds on the radio the AP scan interface shares,
  // which then has its scans refused and nothing to return for a minute. The client's own results are as fresh, null if it
  // has none or is not searching
  async _getSearchingStaWlans(apScanInterface) {
    const staIntf = platform.getWifiClientInterface();
    if (!staIntf || staIntf === apScanInterface)
      return null;
    const pluginLoader = require('../plugins/plugin_loader.js');
    const WLANInterfacePlugin = require('../plugins/interface/wlan_intf_plugin');
    const staPlugin = pluginLoader.getPluginInstance('interface', staIntf);
    if (!staPlugin || _.get(await staPlugin.getWpaStatus().catch(() => null), "wpa_state") !== "SCANNING")
      return null;
    const result = await WLANInterfacePlugin.execWpaCli(staIntf, `${r.getRuntimeFolder()}/wpa_supplicant/${staIntf}`, [platform.getWpaCliScanResultCommand()]);
    const selfWlanMacs = await this._getSelfWlanMacs();
    const wlans = result.stdout.split('\n').slice(1).map(line => this._parseBssLine(line)).filter(wlan => wlan && !selfWlanMacs.includes(wlan.mac));
    if (_.isEmpty(wlans))
      return null;
    log.info(`${staIntf} is searching for its network, returning the ${wlans.length} SSIDs of its scans`);
    this.lastWlanScan = {ts: Date.now(), wlans};
    return wlans;
  }

  // a row of scan_result or all_bss: bssid, frequency, signal level, flags and ssid separated by tabs, null for anything else
  _parseBssLine(line) {
    const split = line.split('\t');
    if (split.length < 4)
      return null;
    const mac = split.shift().toUpperCase()
    const freq = parseInt(split.shift())
    const signal = parseInt(split.shift())
    const flags = split.shift().split(/[\[\]]/).filter(Boolean)
    const wlan = { mac, freq, signal, flags }
    wlan.ssid = util.parseEscapedString(split.shift())
    const testSet = new Set(wlan.ssid)
    if (testSet.size == 1 && testSet.values().next().value == '\x00') {
      wlan.ssid = ""
    }
    return wlan
  }

  // MAC addresses of the box's own APs, left out of scan results
  async _getSelfWlanMacs() {
    const selfWlanMacs = []
    const config = await this.getActiveConfig()
    const hostapdIntf = _.isObject(config.hostapd) ? Object.keys(config.hostapd) : []
    for (const intf of hostapdIntf) {
      const buffer = await fsp.readFile(r.getInterfaceSysFSDirectory(intf) + '/address')
      selfWlanMacs.push(buffer.toString().trim().toUpperCase())
    }
    return selfWlanMacs
  }

  // the most recent non-empty result of getWlansViaWpaSupplicant, null if older than maxAge milliseconds
  getRecentWlanScan(maxAge = 600000) {
    if (!this.lastWlanScan || Date.now() - this.lastWlanScan.ts > maxAge)
      return null;
    return this.lastWlanScan.wlans;
  }

  async getAvailableChannelsHostapd() {
    const HostapdPlugin = require('../plugins/hostapd/hostapd_plugin')

    const channels = await HostapdPlugin.getAvailableChannels()
    const scores = HostapdPlugin.calculateChannelScores(await this.getWlansViaWpaSupplicant(true), false)

    const result = {}
    for (const channel of channels) {
      if (!scores[channel])
        result[channel] = { score: 0 }
      else
        result[channel] = { score: _.round(scores[channel], 10) }
    }

    return result
  }

  async getActiveConfig(transaction = false) {
    const configString = await rclient.getAsync(transaction ? "sysdb:transaction:networkConfig" : "sysdb:networkConfig");
    if(configString) {
      try {
        const config = JSON.parse(configString);
        return config;
      } catch(err) {
        return null;
      }
    } else {
      return null;
    }
  }

  // read onboard-config.json baked by the installer, returns {parsed, raw, path} or null
  async readOnboardConfig() {
    const onboardConfigFile = `${r.getFirewallaHiddenFolder()}/onboard-config.json`;
    try {
      const raw = await fsp.readFile(onboardConfigFile, {encoding: "utf8"});
      const parsed = JSON.parse(raw);
      // either a full network config, or the compact profile the cloud emits when it cannot know
      // how many ports the box has
      if (parsed && parsed.network && (parsed.network.interface || op.isProfileConfig(parsed.network)))
        return {parsed, raw, path: onboardConfigFile};
    } catch (err) {
      if (err.code !== "ENOENT")
        log.error(`Failed to load ${onboardConfigFile}`, err.message);
    }
    return null;
  }

  async resolveOnboardNetwork(network) {
    if (!op.isProfileConfig(network)) {
      // frcc config, from the migrate source or expanded by the crystal iso installer, follow the ports of this box
      try {
        const phyNames = await this.getPhyInterfaceNames();
        return op.reconcilePorts(_.omit(network, ["ncid", "reqId"]), phyNames);
      } catch (err) {
        log.error("Failed to reconcile onboard network with ports on this box", err.message);
        return null;
      }
    } else {
      // @deprecated
      // crystal iso installer will expand the adaptive config to frcc config, should not here
      log.warn(`Deprecated: expanding '${network.profile}' network profile on the box, the installer is expected to expand it`);
      try {
        const phyNames = await this.getPhyInterfaceNames();
        const config = op.expandProfile(network, phyNames);
        log.info(`Expanded '${network.profile}' network profile over ports ${phyNames.join(", ")}`);
        return config;
      } catch (err) {
        log.error("Failed to expand onboard network profile", err.message);
        return null;
      }
    }
  }

  // one-shot per flashed config: expand the onboard network and persist it as the active config,
  // overriding redis leftovers. The file itself is never rewritten — it is the record of intent.
  async consumeOnboardConfig() {
    if (!platform.isOnboardConfigSupported())
      return false;
    const data = await this.readOnboardConfig();
    if (!data)
      return false;
    const hash = crypto.createHash('sha256').update(data.raw).digest('hex');
    const consumedHash = await rclient.getAsync("sysdb:onboardConfigHash");
    if (consumedHash === hash)
      return false;
    const config = await this.resolveOnboardNetwork(data.parsed.network);
    if (!config)
      return false;
    const errors = await this.validateConfig(config);
    if (!_.isEmpty(errors)) {
      log.error("Invalid onboard network config, keep existing config", errors);
      return false;
    }
    await this.saveConfig(config);
    await rclient.setAsync("sysdb:onboardConfigHash", hash);
    log.info("Onboard network config is set as active config");
    return true;
  }

  // a NIC can be added, removed or replaced after flash, so the active config follows the ports on every boot
  async reconcileActiveConfig(config) {
    if (!platform.isOnboardConfigSupported())
      return config;
    const phyNames = await this.getPhyInterfaceNames();
    const reconciled = op.reconcilePorts(config, phyNames);
    if (_.isEqual(reconciled, config))
      return config;
    // a changed config gets a new ncid when it is saved
    return _.omit(reconciled, ["ncid", "reqId"]);
  }

  async getDefaultConfig() {
    // use onboard-config.json when first apply network on crystal platform.
    if (platform.isOnboardConfigSupported()) {
      const data = await this.readOnboardConfig();
      if (data) {
        const config = await this.resolveOnboardNetwork(data.parsed.network);
        const errors = config ? await this.validateConfig(config) : ["cannot resolve onboard network"];
        if (_.isEmpty(errors)) {
          log.info("Using provisioned network config from onboard-config");
          return config;
        }
        log.error("Invalid onboard network config, fall back to default setup", errors);
      }
    }
    const defaultConfigJson = platform.getDefaultNetworkJsonFile();
    const config = require(defaultConfigJson);
    return config;
  }

  async validateConfig(config, options) {
    return validateConfig(config, options, pluginConfig);
  }

  async acquireConfigRWLock(func) {
    return lock.acquire(LOCK_CONFIG_RW, async () => {
      log.info("Config RW Lock acquired");
      return func();
    }).finally(() => {
      log.info("Config RW Lock released");
    });
  }

  async tryApplyConfigWithRWLock(config, dryRun = false) {
    return await lock.acquire(LOCK_CONFIG_RW, async () => {
      const errors = await this.tryApplyConfig(config, dryRun);
      return errors;
    }).catch((err) => {
      return [err.message];
    });
  }

  async tryApplyConfig(config, dryRun = false) {
    const currentConfig = (await this.getActiveConfig()) || (await this.getDefaultConfig());
    // convert new config to integrated AP config
    const convertedConfig = await this.convertIntegratedAPConfig(config).catch((err) => {
      log.error(`Failed to convert effective config`, err.message);
      return config;
    });
    const errors = await ns.setup(convertedConfig, dryRun);
    if (errors && errors.length != 0) {
      log.error("Failed to apply network config, rollback to previous setup", errors);
      // convert current config to integrated AP config
      const convertedCurrentConfig = await this.convertIntegratedAPConfig(currentConfig).catch((err) => {
        log.error(`Failed to convert effective config`, err.message);
        return currentConfig;
      });
      await ns.setup(convertedCurrentConfig).catch((err) => {
        log.error("Failed to rollback network config", err);
      });
    }
    return errors;
  }

  async convertIntegratedAPConfig(config) {
    if (!platform.isWLANManagedByAPC()) {
      return config;
    }
    const fwapcExecPath = r.getFwapcExecPath();
    const tempFile = `/dev/shm/fr_orig_config_${util.generateUUID()}.json`;
    let data;
    try {
      await fsp.writeFile(tempFile, JSON.stringify(config));
      // turn off log output on stdout to avoid inteference with JSON parsing
      const response = await execFile(fwapcExecPath, ["ciap", tempFile], {env: Object.assign({}, process.env, {FW_LOG: "OFF"})});
      data = JSON.parse(response.stdout);
    } finally {
      await fsp.unlink(tempFile).catch((err) => {});
    }
    log.debug(`Converted effective config`, data);
    return data;
  }

  // apps before 1.71 don't know the presharedKey of a VPN server peer, and save the config without it
  isSavedByAppWithoutPresharedKey(networkConfig) {
    const { platform, version } = networkConfig.app || {};
    const [, major, minor] = /^(\d+)\.(\d+)/.exec(version) || [];
    return ["ios", "android"].includes(platform) && major !== undefined && (major < 1 || major == 1 && minor < 71);
  }

  // puts back the presharedKeys an older app dropped, otherwise those VPN clients can't connect
  async restorePresharedKeys(networkConfig, inTransaction = false) {
    if (!this.isSavedByAppWithoutPresharedKey(networkConfig)) return;
    const originConfig = await this.getActiveConfig(inTransaction);
    for (const type of ["wireguard", "amneziawg"]) {
      for (const intf in _.get(networkConfig, ["interface", type])) {
        const peersPath = ["interface", type, intf, "peers"];
        const originPeers = _.keyBy(_.get(originConfig, peersPath), "publicKey");
        for (const peer of _.get(networkConfig, peersPath) || []) {
          const { presharedKey } = originPeers[peer.publicKey] || {};
          if (presharedKey && peer.presharedKey === undefined) peer.presharedKey = presharedKey;
        }
      }
    }
  }

  async validateNcidOrReqId(networkConfig, inTransaction = false, skipNcid = false) {
    const originConfig = await this.getActiveConfig(inTransaction);
    // reqId is generated by client, if reqId matches, skip ncid validation
    // This is usually used if WAN is disconnected during the process of applying config change.
    // The client may retry with the same config but ncid mismatches after the WAN is back
    if (originConfig && originConfig.reqId && networkConfig.reqId && originConfig.reqId == networkConfig.reqId) {
      return;
    }
    if (originConfig && originConfig.ncid && networkConfig.ncid && originConfig.ncid !== networkConfig.ncid) {
      if (!skipNcid) return ["ncid not match"];
    }
  }

  async saveConfig(networkConfig, transaction = false) {
    // do not generate ncid in transaction
    if (!networkConfig.ncid && !transaction) {
      networkConfig.ncid = util.generateUUID();
    }
    const configString = JSON.stringify(networkConfig);
    if (configString) {
      await rclient.setAsync(transaction ? "sysdb:transaction:networkConfig" : "sysdb:networkConfig", configString);
      this._scheduleRedisBackgroundSave();
    }
  }

  _scheduleRedisBackgroundSave() {
    if (this.bgsaveTask)
      clearTimeout(this.bgsaveTask);
    this.bgsaveTask = setTimeout(() => {
      rclient.bgsaveAsync().then(() => execFile("sync", [])).catch((err) => {
        log.error("Redis background save returns error", err.message);
      });
    }, 3000);
  }

  async renewDHCPLease(intf) {
    const pluginLoader = require('../plugins/plugin_loader.js');
    const plugin = pluginLoader.getPluginInstance('interface', intf);
    
    if (!plugin) {
      throw new Error(`interface ${intf} is not found`);
    }
    if (_.get(plugin, "networkConfig.enabled") != true) {
      throw new Error(`interface ${intf} is not enabled`);
    }
    if (_.get(plugin, "networkConfig.dhcp") != true) {
      throw new Error(`dhcp is not enabled on interface ${intf}`);
    }
    const info = await plugin.renewDHCPLease().catch((err) => {
      log.error(`Failed to renew DHCP lease on ${intf}`, err.message);
      return null;
    });
    return info;
  }

  async renewDHCP6Lease(intf) {
    const pluginLoader = require('../plugins/plugin_loader.js');
    const plugin = pluginLoader.getPluginInstance('interface', intf);
    
    if (!plugin) {
      throw new Error(`interface ${intf} is not found`);
    }
    if (_.get(plugin, "networkConfig.enabled") != true) {
      throw new Error(`interface ${intf} is not enabled`);
    }
    if (!_.isObject(_.get(plugin, "networkConfig.dhcp6"))) {
      throw new Error(`dhcp is not enabled on interface ${intf}`);
    }
    const info = await plugin.renewDHCP6Lease().catch((err) => {
      log.error(`Failed to renew DHCP lease on ${intf}`, err.message);
      return null;
    });
    return info;
  }

  async getDHCPLease(intf) {
    const pluginLoader = require('../plugins/plugin_loader.js');
    const plugin = pluginLoader.getPluginInstance('interface', intf);
    
    if (!plugin) {
      throw new Error(`interface ${intf} is not found`);
    }
    if (_.get(plugin, "networkConfig.dhcp") != true) {
      throw new Error(`dhcp is not enabled on interface ${intf}`);
    }
    if (_.get(plugin, "networkConfig.enabled") != true) {
      throw new Error(`interface ${intf} is not enabled`);
    }
    const info = await plugin.getLastDHCPLeaseInfo();
    return info;
  }

  async getDHCP6Lease(intf) {
    const pluginLoader = require('../plugins/plugin_loader.js');
    const plugin = pluginLoader.getPluginInstance('interface', intf);
    
    if (!plugin) {
      throw new Error(`interface ${intf} is not found`);
    }
    if (!_.isObject(_.get(plugin, "networkConfig.dhcp6"))) {
      throw new Error(`dhcp is not enabled on interface ${intf}`);
    }
    if (_.get(plugin, "networkConfig.enabled") != true) {
      throw new Error(`interface ${intf} is not enabled`);
    }
    const info = await plugin.getLastDHCP6LeaseInfo();
    return info;
  }
}

module.exports = new NetworkConfigManager();
