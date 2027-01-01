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

  Future<dynamic> get(String path) => client.getJson(path);
  Future<dynamic> post(String path, [Object? body]) =>
      client.postJson(path, body);
}
