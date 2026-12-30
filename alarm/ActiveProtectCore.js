// Extracted from Firewalla PolicyManager2, Policy and IntelAlarm (AGPL-3.0).
'use strict';

function policy() {
  return {target:'default_c',type:'category',category:'intel',method:'auto'};
}

function isActiveProtectRule(p) {
  return p.target == "default_c" && p.type === "category" && p.action == "block";
}

function readableDestination(info) {
  const name = info["p.dest.name"];
  const port = info["p.dest.port"];
  const url = info["p.dest.url"];

  if (url) {
    return url;
  } else if (name && port) {
    if (port == 80) {
      return `http://${name}`
    } else if (port == 443) {
      return `https://${name}`
    } else {
      return `${name}:${port}`
    }
  } else {
    if (name) {
      return name
    } else {
      return info["p.dest.ip"]
    }
  }
}

module.exports={policy,isActiveProtectRule,readableDestination};
