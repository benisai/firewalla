/// Local sample data for Flutter tests and reviewer mode.
///
/// Mirrors the shapes returned by the Firewalla standalone API without
/// requiring a router.
class FirewallaMockData {
  FirewallaMockData._();

  static Map<String, dynamic> stats() {
    final now = DateTime.now().millisecondsSinceEpoch;
    return {
      'observedAt': now,
      'interfaces': [
        {
          'name': 'lan0',
          'type': 'lan',
          'uuid': 'lan-uuid',
          'ip_address': '192.168.1.1',
          'subnet': '192.168.1.0/24',
        },
        {
          'name': 'wan0',
          'type': 'wan',
          'uuid': 'wan-uuid',
          'ip_address': '192.0.2.10',
          'subnet': '192.0.2.0/24',
        },
        {
          'name': 'fwv20',
          'type': 'lan',
          'uuid': 'vlan20-uuid',
          'ip_address': '192.168.20.1',
          'subnet': '192.168.20.0/24',
        },
      ],
      'links': [
        {
          'name': 'lan0',
          'state': 'UP',
          'rxBytes': 1200000000,
          'txBytes': 300000000,
        },
        {
          'name': 'wan0',
          'state': 'UP',
          'rxBytes': 350000000,
          'txBytes': 950000000,
        },
      ],
      'devices': [
        {
          'mac': 'A8:8F:D9:54:3A:2E',
          'macAddr': 'A8:8F:D9:54:3A:2E',
          'name': 'Bens-Air',
          'ip': '192.168.1.244',
          'intf': 'lan-uuid',
          'status': 'recent',
          'totalDownload': 239380000,
          'totalUpload': 56110000,
        },
        {
          'mac': '12:0B:E6:DE:42:35',
          'macAddr': '12:0B:E6:DE:42:35',
          'name': 'Pixel-9a',
          'ip': '192.168.1.188',
          'intf': 'lan-uuid',
          'status': 'recent',
          'totalDownload': 84410000,
          'totalUpload': 1460000,
        },
        {
          'mac': '20:6D:31:31:56:D4',
          'macAddr': '20:6D:31:31:56:D4',
          'name': 'Living Room TV',
          'ip': '192.168.1.1',
          'intf': 'lan-uuid',
          'status': 'offline',
          'totalDownload': 0,
          'totalUpload': 0,
        },
        {
          'mac': '6C:1F:F7:0C:35:FC',
          'macAddr': '6C:1F:F7:0C:35:FC',
          'name': 'Printer',
          'ip': '192.168.1.10',
          'intf': 'lan-uuid',
          'status': 'offline',
          'totalDownload': 0,
          'totalUpload': 0,
        },
      ],
      'offlineDevices': [],
      'blocks': ['12:0B:E6:DE:42:35'],
      'quarantined': ['20:6D:31:31:56:D4'],
      'auto': {
        'enabled': false,
        'approved': [
          'A8:8F:D9:54:3A:2E',
          '12:0B:E6:DE:42:35',
          '20:6D:31:31:56:D4',
        ],
        'pending': [],
      },
      'policies': {'rules': 4},
      'errors': [],
    };
  }

  static Map<String, dynamic> resources() => {
    'cpuUsagePercent': 19,
    'cpuCoreCount': 4,
    'load': [0.4, 0.3, 0.2],
    'memoryTotal': 1000000000,
    'memoryFree': 620000000,
  };

  static Map<String, dynamic> quality() {
    final now = DateTime.now().millisecondsSinceEpoch;
    final samples = List.generate(48, (index) {
      final at = now - (47 - index) * 5 * 60000;
      final hour = DateTime.fromMillisecondsSinceEpoch(at).hour;
      final spike = hour == 19 || hour == 20 ? 80 : 0;
      final latency = 21 + (index % 5) * 1.5 + spike;
      final loss = index > 40 && index < 44 ? 10 : 0;
      return {
        'at': at,
        'latency': latency,
        'loss': loss,
        'variation': 4,
        'mean': latency,
        'dnsMs': 13,
        'dnsFailures': 0,
      };
    });
    return {
      'now': now,
      'online': true,
      'pending': false,
      'config': {'enabled': true, 'target': '1.1.1.1', 'minutes': 5},
      'samples': samples,
    };
  }

  static List<Map<String, dynamic>> alerts() {
    final now = DateTime.now().millisecondsSinceEpoch ~/ 1000;
    return [
      {
        'aid': 4,
        'timestamp': now - 720,
        'title': 'New device Pixel-9a joined the network',
        'device': 'Pixel-9a',
        'type': 'ALARM_NEW_DEVICE',
        'description': 'Pixel-9a joined the network at 192.168.1.188.',
        'read': false,
      },
      {
        'aid': 3,
        'timestamp': now - 1800,
        'title': 'High latency detected',
        'device': '1.1.1.1',
        'type': 'LOCAL_OUTAGE',
        'description': 'Latency to 1.1.1.1 reached 56.7 ms.',
        'read': false,
      },
      {
        'aid': 2,
        'timestamp': now - 2700,
        'title': 'Internet connection restored',
        'device': '1.1.1.1',
        'type': 'LOCAL_RECOVERY',
        'description': 'Connectivity restored.',
        'read': false,
      },
      {
        'aid': 1,
        'timestamp': now - 7200,
        'title': 'Internet connection lost',
        'device': '1.1.1.1',
        'type': 'LOCAL_OUTAGE',
        'description': 'Openwalla could not reach 1.1.1.1.',
        'read': true,
      },
    ];
  }
}
