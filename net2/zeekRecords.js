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

// BroDetect helpers shared with the unprivileged reader. Built-ins only.
const net = require('node:net');
// far above what a normal DNS response carries
const MAX_DNS_ADDRESSES = 64;
const MAX_DNS_NAMES = 16;

// every address is saved under every name, so an unlimited response could flood redis
function limitDnsAnswers(answers) {
  let addressCount = 0;
  let nameCount = 0;
  return answers.filter(answer => {
    if (net.isIP(answer)) {
      addressCount++;
      return addressCount <= MAX_DNS_ADDRESSES;
    }
    nameCount++;
    return nameCount <= MAX_DNS_NAMES;
  });
}

function validateCounters(obj, threshold, log = {debug(){}}) {
  const iptcpRatio = threshold.IPTCPRatio || 10000;
  const S2S3MaxBytes = threshold.S2S3MaxBytes || 100000; // 100KB

  const missed_bytes = obj.missed_bytes;
  const resp_bytes = obj.resp_bytes;
  const orig_bytes = obj.orig_bytes;
  const orig_ip_bytes = obj.orig_ip_bytes;
  const resp_ip_bytes = obj.resp_ip_bytes;
  const orig_pkts = obj.orig_pkts;
  const resp_pkts = obj.resp_pkts;
  const resp_port = obj["id.resp_p"];
  // missed bytes that are randomly skipped on ssl traffic may lead to inaccurate ip tcp ratio
  // check random-pick-ssl in local.bro, HTTPS drops rate is 50%
  const multipler = resp_port == 443 ? 2 : 1;

  // S2 and S3 with enough volumn, ignore
  if (missed_bytes > S2S3MaxBytes && (missed_bytes == orig_bytes || missed_bytes == resp_bytes)) {
    log.debug("Conn:Drop:MissedBytes:Equal", obj.conn_state, obj);
    return false
  }

  if (missed_bytes / (resp_bytes + orig_bytes) > threshold.missedBytesRatio * multipler) {
      log.debug("Conn:Drop:MissedBytes:RatioTooLarge", obj.conn_state, obj);
      return false;
  }

  if (orig_ip_bytes && orig_bytes &&
    (orig_ip_bytes > 1000 || orig_bytes > 1000) &&
    orig_pkts > 0 && (orig_ip_bytes / orig_pkts < 1400) && // if multiple packets are assembled into one packet, orig(resp)_ip_bytes may be much less than orig(resp)_bytes
    (orig_bytes / orig_ip_bytes) > iptcpRatio * multipler) {
    log.debug("Conn:Drop:IPTCPRatioTooLow:Orig", obj.conn_state, obj);
    return false;
  }

  if (resp_ip_bytes && resp_bytes &&
    (resp_ip_bytes > 1000 || resp_bytes > 1000) &&
    resp_pkts > 0 && (resp_ip_bytes / resp_pkts < 1400) &&
    (resp_bytes / resp_ip_bytes) > iptcpRatio * multipler) {
    log.debug("Conn:Drop:IPTCPRatioTooLow:Resp", obj.conn_state, obj);
    return false;
  }

  if(threshold.maxSpeed) {
    const maxBytesPerSecond = threshold.maxSpeed / 8;
    const duration = obj.duration;
    const maxBytes = maxBytesPerSecond * duration;

    // more than the therotical possible number
    if(obj.missed_bytes > maxBytes) {
      log.debug("Conn:Drop:MissedBytes:TooLarge", obj.conn_state, obj);
      return false;
    }

    // if duration too small then it's probably just 1 packet
    if(obj.resp_bytes > maxBytes && duration > 0.0001 || obj.resp_bytes > 2000 && duration <= 0.0001) {
      log.debug("Conn:Drop:RespBytes:TooLarge", obj.conn_state, obj);
      return false;
    }

    if(obj.orig_bytes > maxBytes && duration > 0.0001 || obj.orig_bytes > 2000 && duration <= 0.0001) {
      log.debug("Conn:Drop:OrigBytes:TooLarge", obj.conn_state, obj);
      return false;
    }
  }

  return true;
}

function fillUDPBytes(obj) {
  if (obj.proto == 'udp') {
    // IP header (20) + UDP header (8)
    if (obj.orig_ip_bytes && obj.orig_bytes == undefined) obj.orig_bytes = obj.orig_ip_bytes - 28
    if (obj.resp_ip_bytes && obj.resp_bytes == undefined) obj.resp_bytes = obj.resp_ip_bytes - 28
  }
}

function subtractPrevious(obj, previous) {
  obj.orig_bytes -= previous.orig_bytes
  obj.resp_bytes -= previous.resp_bytes
}

function dnsKey(ip) {
  return require('util').format("rdns:ip:%s", ip);
}

function failedHandshake(obj) {
  return (obj.conn_state == "REJ" ||
          obj.conn_state == "RSTOS0" || obj.conn_state == "RSTRH" ||
          obj.conn_state == "SH" || obj.conn_state == "SHR" ||
          obj.conn_state == "S0") && (obj.orig_bytes == 0 || obj.resp_bytes == 0);
}

function scanMessage(scanner,target,srcName,dstName) {
  return `${srcName ? srcName : scanner} was scanning ports of ${dstName ? dstName + `(${target})`: target}.`;
}

module.exports = {failedHandshake,scanMessage,dnsKey,limitDnsAnswers,validateCounters,fillUDPBytes,subtractPrevious};
