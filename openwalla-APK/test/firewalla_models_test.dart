import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/models/firewalla_quality.dart';
import 'package:openwalla/models/firewalla_snapshot.dart';
import 'package:openwalla/services/firewalla_mock.dart';

void main() {
  test('FirewallaSnapshot parses devices, state sets and links', () {
    final snapshot = FirewallaSnapshot.fromJson(FirewallaMockData.stats());
    expect(snapshot.devices.length, 4);
    expect(snapshot.interfaces.first.name, 'lan0');
    expect(snapshot.links.first.state, 'UP');
    expect(snapshot.blocked, contains('12:0B:E6:DE:42:35'));
    expect(snapshot.quarantined, contains('20:6D:31:31:56:D4'));
    expect(snapshot.rulesCount, 4);

    final pixel = snapshot.devices.firstWhere(
      (device) => device.displayName == 'Pixel-9a',
    );
    expect(pixel.isActive, isTrue);
    expect(pixel.toClient(blocked: true).isBlocked, isTrue);

    final clients = snapshot.toClients();
    expect(clients.length, 4);
    expect(clients.firstWhere((c) => c.macAddress == '12:0B:E6:DE:42:35').isBlocked, isTrue);
    expect(clients.firstWhere((c) => c.macAddress == '20:6D:31:31:56:D4').isQuarantined, isTrue);
  });

  test('FirewallaQuality parses samples and config', () {
    final quality = FirewallaQuality.fromJson(FirewallaMockData.quality());
    expect(quality.config.enabled, isTrue);
    expect(quality.config.target, '1.1.1.1');
    expect(quality.samples.length, 48);
    expect(quality.latest?.isOk, isTrue);
  });

  test('FirewallaMockData covers expected test states', () {
    expect(FirewallaMockData.alerts().where((a) => a['read'] == true).length, 1);
    expect(FirewallaMockData.resources()['cpuCoreCount'], 4);
  });
}
