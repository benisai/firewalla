import 'package:openwalla/models/firewalla_quality.dart';
import 'package:openwalla/models/firewalla_snapshot.dart';
import 'package:openwalla/services/firewalla_client.dart';

class FirewallaApi {
  const FirewallaApi(this.client);

  final FirewallaClient client;

  Future<Map<String, dynamic>> stats() async {
    final result = await client.getJson('/dashboard/json/stats.json');
    if (result is Map) return Map<String, dynamic>.from(result);
    return <String, dynamic>{};
  }

  Future<FirewallaSnapshot> snapshot() async {
    return FirewallaSnapshot.fromJson(await stats());
  }

  Future<Map<String, dynamic>> resources() async {
    final result = await client.getJson('/v1/system/resources');
    if (result is Map) return Map<String, dynamic>.from(result);
    return <String, dynamic>{};
  }

  Future<Map<String, dynamic>> systemStatus() async {
    final result = await client.getJson('/v1/system/status');
    if (result is Map) return Map<String, dynamic>.from(result);
    return <String, dynamic>{};
  }

  Future<Map<String, dynamic>> quality() async {
    final result = await client.getJson('/v1/quality');
    if (result is Map) return Map<String, dynamic>.from(result);
    return <String, dynamic>{};
  }

  Future<FirewallaQuality> qualityData() async {
    return FirewallaQuality.fromJson(await quality());
  }

  Future<List<dynamic>> alerts() async {
    final result = await client.getJson('/v1/alerts');
    return result is List ? result : const [];
  }

  Future<void> markAlert(int id, {bool through = false}) async {
    await client.postJson('/v1/alerts', {'id': id, 'through': through});
  }

  Future<Map<String, dynamic>> bandwidth(String name) => _asMap(
    client.getJson('/v1/bandwidth/${Uri.encodeComponent(name)}'),
  );

  Future<Map<String, dynamic>> traffic(
    int hours,
    String kind,
    String name,
  ) => _asMap(
    client.getJson(
      '/v1/traffic/$hours/${Uri.encodeComponent(kind)}/${Uri.encodeComponent(name)}',
    ),
  );

  Future<Map<String, dynamic>> appUsage(int hours, String device) => _asMap(
    client.getJson(
      '/v1/app-usage/$hours/${Uri.encodeComponent(device)}',
    ),
  );

  Future<Map<String, dynamic>> systemDiagnostics() =>
      _asMap(client.getJson('/v1/system/diagnostics'));

  Future<Map<String, dynamic>> systemUpdates() =>
      _asMap(client.getJson('/v1/system/updates'));

  Future<void> reboot() async {
    await client.postJson('/v1/system/reboot', {'confirm': true});
  }

  Future<Map<String, dynamic>> storage() => _asMap(client.getJson('/v1/storage'));

  Future<Map<String, dynamic>> securityEvents({
    String hours = '24',
    String kind = 'all',
    String priority = 'all',
    String query = '',
  }) {
    final params = <String, String>{
      'hours': hours,
      'kind': kind,
      'priority': priority,
      if (query.isNotEmpty) 'q': query,
    };
    final encoded = params.entries
        .map(
          (entry) =>
              '${Uri.encodeQueryComponent(entry.key)}=${Uri.encodeQueryComponent(entry.value)}',
        )
        .join('&');
    return _asMap(client.getJson('/v1/security-events?$encoded'));
  }

  Future<Map<String, dynamic>> administrators() =>
      _asMap(client.getJson('/v1/administrators'));

  Future<Map<String, dynamic>> lanTest() =>
      _asMap(client.getJson('/v1/lan-test'));

  Future<void> runLanTest(String peer) async {
    await client.postJson('/v1/lan-test', {'run': true, 'peer': peer});
  }

  Future<Map<String, dynamic>> vlans() => _asMap(client.getJson('/v1/vlans'));

  Future<Map<String, dynamic>> policyRoutes() =>
      _asMap(client.getJson('/v1/policy/routes'));

  Future<Map<String, dynamic>> standby() =>
      _asMap(client.getJson('/v1/standby'));

  Future<Map<String, dynamic>> wanWeb() =>
      _asMap(client.getJson('/v1/wan-web'));

  Future<Map<String, dynamic>> addressing() =>
      _asMap(client.getJson('/v1/addressing'));

  Future<Map<String, dynamic>> nat() => _asMap(client.getJson('/v1/nat'));

  Future<Map<String, dynamic>> ipv6() => _asMap(client.getJson('/v1/ipv6'));

  Future<Map<String, dynamic>> wgSite() =>
      _asMap(client.getJson('/v1/wgSite'));

  Future<Map<String, dynamic>> openvpn() =>
      _asMap(client.getJson('/v1/openvpn'));

  Future<Map<String, dynamic>> vpnRoutes() =>
      _asMap(client.getJson('/v1/policy/vpn-routes'));

  Future<void> setWanWebEnabled(bool enabled) async {
    await client.postJson('/v1/wan-web', {'enabled': enabled});
  }

  Future<List<dynamic>> hosts() async {
    final result = await client.getJson('/v1/host/all');
    if (result is Map && result['hosts'] is List) {
      return result['hosts'] as List;
    }
    return const [];
  }

  Future<Map<String, dynamic>> flows(String target, {int page = 0}) =>
      _asMap(
        client.getJson(
          '/v1/flows/${Uri.encodeComponent(target)}/$page',
        ),
      );

  Future<void> renameHost(String mac, String name) async {
    await client.postJson(
      '/v1/host/${Uri.encodeComponent(mac.toUpperCase())}/name',
      {'name': name},
    );
  }

  Future<void> setHostBlocked(String mac, bool blocked) async {
    await client.postJson(
      '/v1/host/${Uri.encodeComponent(mac.toUpperCase())}/internet',
      {'blocked': blocked},
    );
  }

  Future<void> setHostQuarantined(String mac, bool quarantined) async {
    await client.postJson(
      '/v1/host/${Uri.encodeComponent(mac.toUpperCase())}/quarantine',
      {'quarantined': quarantined},
    );
  }

  Future<dynamic> setHostSchedule(String mac, Object? schedule) {
    return client.postJson(
      '/v1/host/${Uri.encodeComponent(mac.toUpperCase())}/schedule',
      {'schedule': schedule},
    );
  }

  Future<void> approveHost(String mac) async {
    await client.postJson(
      '/v1/host/${Uri.encodeComponent(mac.toUpperCase())}/approve',
      {'approve': true},
    );
  }

  Future<void> revokeHost(String mac) async {
    await client.postJson(
      '/v1/host/${Uri.encodeComponent(mac.toUpperCase())}/revoke',
      {'revoke': true},
    );
  }

  Future<Map<String, dynamic>> _asMap(Future<dynamic> request) async {
    final result = await request;
    return result is Map
        ? Map<String, dynamic>.from(result)
        : <String, dynamic>{};
  }

  Future<dynamic> get(String path) => client.getJson(path);
  Future<dynamic> post(String path, [Object? body]) =>
      client.postJson(path, body);
}
