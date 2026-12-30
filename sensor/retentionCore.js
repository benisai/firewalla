'use strict';

// Shared with OldDataCleanSensor. Redis scores may be seconds or milliseconds.
function expireScores(key,seconds,scale=1,now=Date.now()) {
  return ['zremrangebyscore',key,'-inf',now/(1000/scale)-seconds*scale];
}

// Restrict standalone maintenance to known local telemetry. Interface-specific
// samples already carry a one-day TTL set by their writer.
async function cleanTelemetry(call,now) {
  for (const target of ['1.1.1.1','8.8.8.8'])
    await call(...expireScores('firewalla:standalone:quality:'+target,86400,1000,now));
  await call(...expireScores('firewalla:standalone:speed:results',30*86400,1,now));
}
module.exports={expireScores,cleanTelemetry};
