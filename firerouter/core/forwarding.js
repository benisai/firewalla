'use strict';

module.exports = function forwarding({lan,wan,network}) {
  return [
    ['-i', lan, '-o', wan, '-s', network, '-j', 'FIREWALLA_POLICY'],
    ['-i', wan, '-o', lan, '-d', network,
      '-m', 'conntrack', '--ctstate', 'ESTABLISHED,RELATED', '-j', 'ACCEPT'],
    ['-i', lan, '-o', wan, '-s', network,
      '-m', 'conntrack', '--ctstate', 'NEW,ESTABLISHED,RELATED', '-j', 'ACCEPT'],
    ['-j', 'DROP'],
  ];
};
