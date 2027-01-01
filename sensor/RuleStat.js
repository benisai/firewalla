'use strict';

// Shared by RuleStatsPlugin and the standalone firewall counter collector.
class RuleStat {
  constructor() {
    this.count = 0;
    this.lastHitTs = 0;
    this.lastHitStatsTs = 0;
  }
  account(record, hitTs, recordStatsTs = hitTs) {
    if (record.ct > 1) {
      this.count += record.ct;
    } else {
      this.count++;
    }
    if (hitTs > this.lastHitTs) {
      this.lastHitTs = hitTs;
      this.lastHitStatsTs = recordStatsTs;
    }
  }
}

module.exports = RuleStat;
