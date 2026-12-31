/*    Copyright 2019 Firewalla Inc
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

const _ = require('lodash');

module.exports = function takesOver(networkConfig, status, current) {
  if (!current)
    return true;
  const settings = networkConfig.default || {};
  if (!status.backup && current.backup)
    return settings.backupFailback !== false;
  if (settings.type === 'load_balance' && !status.backup)
    return true;
  const failback = status.backup ? _.get(settings, 'backup.failback') !== false : !!settings.failback;
  return failback && status.seq < current.seq;
};
