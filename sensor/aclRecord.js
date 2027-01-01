'use strict';

// Shared kernel fields from ACLAuditLogPlugin._processIptablesLog.
function* fields(content) {
  for (const param of content.split(' ')) {
    const pair=param.split('=');
    if (pair.length===2 && pair[1]!=='') yield pair;
  }
}
function ethernet(value) {
  return {dstMac:value.substring(0,17).toUpperCase(),srcMac:value.substring(18,35).toUpperCase()};
}
module.exports={fields,ethernet};
