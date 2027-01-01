import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/models/firewalla_router.dart';

void main() {
  test('FirewallaRouter JSON round trip', () {
    const router = FirewallaRouter(
      id: 'fw-1',
      name: 'Home firewall',
      address: '192.168.1.1:8838',
      adminKey: 'secret-key',
      useHttps: true,
      lastKnownHostname: 'fw-home',
    );
    final decoded = FirewallaRouter.fromJson(router.toJson());
    expect(decoded.id, 'fw-1');
    expect(decoded.name, 'Home firewall');
    expect(decoded.address, '192.168.1.1:8838');
    expect(decoded.adminKey, 'secret-key');
    expect(decoded.useHttps, isTrue);
    expect(decoded.lastKnownHostname, 'fw-home');
  });

  test('FirewallaRouter builds API URIs from address and scheme', () {
    const httpRouter = FirewallaRouter(
      id: 'fw-1',
      name: 'Home',
      address: '127.0.0.1:8838',
      adminKey: 'key',
      useHttps: false,
    );
    expect(httpRouter.baseUrl, 'http://127.0.0.1:8838');
    expect(
      httpRouter.uri('/v1/session').toString(),
      'http://127.0.0.1:8838/v1/session',
    );

    const httpsRouter = FirewallaRouter(
      id: 'fw-2',
      name: 'Secure',
      address: 'firewalla.local',
      adminKey: 'key',
      useHttps: true,
    );
    expect(httpsRouter.baseUrl, 'https://firewalla.local');
    expect(
      httpsRouter.uri('/dashboard/json/stats.json').toString(),
      'https://firewalla.local/dashboard/json/stats.json',
    );
  });
}
