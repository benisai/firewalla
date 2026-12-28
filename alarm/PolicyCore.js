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

'use strict'

const _ = require('lodash');
const Constants = require('../net2/Constants.js');

// Policy ordering and flags shared with the offline packet filter.
class PolicyCore {
  priorityCompare(policy) {
    if ((this.seq || Constants.RULE_SEQ_REG) != (policy.seq || Constants.RULE_SEQ_REG)) {
      return (this.seq || Constants.RULE_SEQ_REG) - (policy.seq || Constants.RULE_SEQ_REG)
    }

    // specificity level, smaller is more specific: device=1, group=2, network=3, all=4
    const DEVICE_LEVEL = 1, TAG_LEVEL = 2, NETWORK_LEVEL = 3, ALL_LEVEL = 4;

    // specificity of the "apply to" dimension (scope / guids / tag)
    const scopeLevel = (policy) => {
      if (!_.isEmpty(policy.scope) || !_.isEmpty(policy.guids)) return DEVICE_LEVEL
      if (!_.isEmpty(policy.tag)) {
        if (policy.tag.some(t => t.startsWith(PolicyCore.TAG_PREFIX))) return TAG_LEVEL
        if (policy.tag.some(t => t.startsWith(PolicyCore.INTF_PREFIX))) return NETWORK_LEVEL
      }
      return ALL_LEVEL
    }

    // specificity of the "target" dimension; only local network types add specificity,
    // others fall through to ALL_LEVEL so the scope dimension decides
    const targetLevel = (policy) => {
      switch (policy.type) {
        case "device": return DEVICE_LEVEL
        case "tag": return TAG_LEVEL
        case "network": return NETWORK_LEVEL
        default: return ALL_LEVEL
      }
    }

    // follow the more specific (smaller) one of either scope or target
    const levelThis = Math.min(scopeLevel(this), targetLevel(this))
    const levelThat = Math.min(scopeLevel(policy), targetLevel(policy))
    if (levelThis != levelThat)
      return levelThis - levelThat

    if (this.action == policy.action) return 0
    if (this.action == 'allow' && policy.isBlockAction()) return -1
    if (this.isBlockAction() && policy.action == 'allow') return 1

    return NaN
  }

  isBlockAction() {
    return ['block', 'app_block'].includes(this.action)
  }

  isDisabled() {
    return this.disabled && this.disabled == '1'
  }
}

PolicyCore.INTF_PREFIX = "intf:";
PolicyCore.TAG_PREFIX = "tag:";
module.exports = PolicyCore;
