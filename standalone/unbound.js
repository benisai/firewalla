'use strict';
const fs=require('node:fs');
function render() {
  // Keep Firewalla's cache, hardening and private-address protections.
  const template=fs.readFileSync(__dirname+'/../extension/unbound/unbound.template.conf','utf8');
  return template.split('remote-control:')[0]
    .replace(/{{[#^](\w+)}}([\s\S]*?){{\/\1}}/g,(all,key,body)=>['useDnssec','useVpnClient'].includes(key)&&all.startsWith('{{#')?body:'')
    .replace(/^    prefer-ip4:.*$/m,'')
    .replace(/^    directory:.*$/m,'    directory: "/"')
    .replace(/^    pidfile:.*$/m,'    pidfile: ""\n    use-syslog: no')
    .replace(/^    root-hints:.*$/m,'    # Use compiled root hints')
    .replace(/^    auto-trust-anchor-file:.*$/m,'    trust-anchor-file: "/usr/share/dns/root.key"');
}
function verify(dig) {
  const root=dig('.','DNSKEY');
  if (!/status: NOERROR/.test(root)||!/^;; flags: [^;]*\bad\b/m.test(root)) throw Error('Unsigned root response');
  if (!/status: SERVFAIL/.test(dig('dnssec-failed.org.','A'))) throw Error('Invalid DNSSEC response accepted');
}
module.exports={render,verify};
if (require.main===module) process.stdout.write(render());
