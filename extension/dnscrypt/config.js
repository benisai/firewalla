/*    Copyright 2019-2023 Firewalla Inc.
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

// Shared by the appliance and the offline Ubuntu resolver.
// A stamp is an "sdns:" or "sdns://" prefix plus a base64url payload.
// defaultServers.json ships both spellings - cloudflare and google use the bare
// colon, quad9 the slashes - and dnscrypt-proxy takes either, so neither may be
// turned away. It does reject base64 padding, which is dropped rather than
// treated as a bad stamp: the payload itself is fine.
const DNSCRYPT_STAMP_PREFIX = /^sdns:(\/\/)?/;
const DNSCRYPT_STAMP_PAYLOAD = /^[A-Za-z0-9_-]+$/;

// Returns the stamp in the spelling dnscrypt-proxy will take, or null when it
// is not a stamp at all. This is only a cheap pre-filter; checkConfig() has the
// final say, because whether a payload really decodes into a stamp is something
// only dnscrypt-proxy knows.
function normalizeStamp(stamp) {
  const prefix = (DNSCRYPT_STAMP_PREFIX.exec(stamp) || [])[0];
  if (!prefix) return null;
  const payload = stamp.substring(prefix.length).replace(/=+$/, "");
  if (!DNSCRYPT_STAMP_PAYLOAD.test(payload)) return null;
  // Buffer's base64 decoder skips what it cannot read, so round-trip it: only
  // a payload that re-encodes to itself decoded cleanly.
  const roundTrip = Buffer.from(payload, "base64").toString("base64")
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (roundTrip !== payload) return null;
  return prefix + payload;
}

// dnscrypt.sh picks the binary by `uname -m`; this is the same choice.
const DNSCRYPT_ARCH_BINARY = { x64: "x86_64", arm64: "aarch64", arm: "armv7l" };

// Quotes a user-supplied value as a TOML basic string. Names and stamps used to
// go into dnscrypt.toml as literal strings ('...'), which have no escape at all,
// so a name holding an apostrophe closed its [static.'<name>'] key early and
// dnscrypt-proxy exited FATAL on the whole file. See firecommit #10025.
function toTomlBasicString(str) {
  return JSON.stringify(str);
}

// The two things JSON escaping produces that a TOML basic string will not take:
// U+007F, which JSON.stringify passes through raw, and an unpaired surrogate,
// which it writes as \uD800 - not a valid TOML scalar. Both are rejected rather
// than stripped, because server_names is JSON.stringify'd from the very same
// name and the two spellings have to stay identical. Array.from walks by code
// point, so a properly paired surrogate arrives here as one two-char string.
function isTomlSafe(str) {
  return !Array.from(str).some((c) =>
    c === '\u007f' || (c.length === 1 && c >= '\ud800' && c <= '\udfff'));
}

class DNSCryptConfig {
  constructor(logger) { this.log = logger; }

  renderConfig(template, config, servers, selected) {
    // Only the servers that really make it into the toml may be named in
    // server_names, otherwise dnscrypt-proxy is pointed at a [static] table
    // that does not exist.
    const available = servers.map((x) => x.name);
    const serverList = selected.filter((n) => available.includes(n));
    if (serverList.length === 0) {
      this.log.warn("None of selected servers found in available list, falling back to all servers");
    }
    // Every replacement is a callback: as a replacement string, a server name
    // carrying $&, $` or $' would have those expanded by String.replace, and a
    // name like "Bob's $& DNS" would paste the placeholder it just matched into
    // the config - after all the TOML escaping, where nothing is left to catch it.
    return template
      .replace("%DNSCRYPT_FALLBACK_DNS%", () => config.fallbackDNS || "1.1.1.1")
      .replace(/%DNSCRYPT_LOCAL_PORT%/g, () => config.localPort || 8854)
      .replace("%DNSCRYPT_IPV6%", () => "false")
      // all servers stamps will be added in the toml file
      .replace("%DNSCRYPT_ALL_SERVER_LIST%", () => this.allServersToToml(servers))
      .replace("%DNSCRYPT_SERVER_LIST%", () => JSON.stringify(serverList));
  }

  // Drops every server dnscrypt-proxy could choke on, so that one bad entry
  // costs that entry only. Before this, a name with an apostrophe, a name
  // repeating another server's, or a malformed stamp was a parse error on the
  // whole file: the proxy exited FATAL and systemd restarted it in a loop, DoH
  // stopped for every device in scope, and no client showed an error.
  // Cloud servers are concatenated first, so a custom server named like a
  // built-in one loses rather than shadowing it.
  filterUsableServers(servers) {
    const seen = new Set();
    const usable = [];
    for (const s of servers) {
      if (!s || typeof s.name !== 'string' || typeof s.stamp !== 'string' || !s.name || !s.stamp) {
        this.log.warn("Ignored DoH server without a usable name and stamp:", s);
        continue;
      }
      if (!isTomlSafe(s.name)) {
        this.log.warn("Ignored DoH server whose name cannot be written as TOML:", JSON.stringify(s.name));
        continue;
      }
      const stamp = normalizeStamp(s.stamp);
      if (!stamp) {
        this.log.warn("Ignored DoH server with a malformed stamp:", s.name);
        continue;
      }
      if (seen.has(s.name)) {
        this.log.warn("Ignored DoH server with a duplicate name:", s.name);
        continue;
      }
      seen.add(s.name);
      usable.push({ name: s.name, stamp });
    }
    return usable;
  }

  // Expects servers already passed through filterUsableServers.
  allServersToToml(servers) {
    /*
    servers: [
      {name: string, stamp: string}
    ]
    */
    return servers.map((s) =>
      `[static.${toTomlBasicString(s.name)}]\n  stamp = ${toTomlBasicString(s.stamp)}\n`
    ).join("\n");
  }
}

module.exports = {DNSCryptConfig, DNSCRYPT_ARCH_BINARY};
