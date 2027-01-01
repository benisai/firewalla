import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:openwalla/models/firewalla_router.dart';
import 'package:openwalla/utils/logger.dart';

class SecureStorageService {
  final _storage = const FlutterSecureStorage();

  static const String _routersKey = 'firewalla_routers';
  static const String _selectedRouterKey = 'firewalla_selected_router_id';

  Future<void> saveRouters(List<FirewallaRouter> routers) async {
    try {
      await _storage.write(
        key: _routersKey,
        value: jsonEncode(routers.map((router) => router.toJson()).toList()),
      );
    } catch (e, stack) {
      Logger.exception('Failed to save Firewalla routers', e, stack);
      rethrow;
    }
  }

  Future<List<FirewallaRouter>> getRouters() async {
    try {
      final value = await _storage.read(key: _routersKey);
      if (value == null || value.isEmpty) return [];
      final decoded = jsonDecode(value);
      if (decoded is! List) return [];
      return decoded
          .whereType<Map>()
          .map((item) => FirewallaRouter.fromJson(Map<String, dynamic>.from(item)))
          .where((router) => router.id.isNotEmpty && router.address.isNotEmpty)
          .toList();
    } catch (e, stack) {
      Logger.exception('Failed to load Firewalla routers', e, stack);
      return [];
    }
  }

  Future<void> saveSelectedRouterId(String? id) async {
    try {
      if (id == null || id.isEmpty) {
        await _storage.delete(key: _selectedRouterKey);
      } else {
        await _storage.write(key: _selectedRouterKey, value: id);
      }
    } catch (e, stack) {
      Logger.exception('Failed to save selected Firewalla router', e, stack);
      rethrow;
    }
  }

  Future<String?> getSelectedRouterId() async {
    try {
      return await _storage.read(key: _selectedRouterKey);
    } catch (e, stack) {
      Logger.exception('Failed to load selected Firewalla router', e, stack);
      return null;
    }
  }

  Future<void> deleteRouterScopedValues(String routerId) async {
    try {
      final values = await _storage.readAll();
      for (final key in values.keys.where((key) => key.endsWith(':$routerId'))) {
        await _storage.delete(key: key);
      }
    } catch (e, stack) {
      Logger.exception(
        'Failed to delete router storage for: $routerId',
        e,
        stack,
      );
    }
  }

  Future<String?> readValue(String key) async {
    try {
      return await _storage.read(key: key);
    } catch (e, stack) {
      Logger.exception('Failed to read secure value: $key', e, stack);
      return null;
    }
  }

  Future<void> writeValue(String key, String value) async {
    await _storage.write(key: key, value: value);
  }

  Future<void> deleteValue(String key) async {
    await _storage.delete(key: key);
  }
}
