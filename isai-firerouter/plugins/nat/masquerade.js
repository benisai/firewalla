'use strict';

// Callers validate the subnet and outbound interface before rendering.
module.exports = function masquerade(subnet, out, owner) {
  return ['-s', subnet, '-o', out, ...(owner ? ['-m', 'comment', '--comment', owner] : []), '-j', 'MASQUERADE'];
};
