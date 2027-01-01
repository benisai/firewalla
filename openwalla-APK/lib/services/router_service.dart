import 'dart:math';

import 'package:openwalla/models/firewalla_router.dart';
import 'package:openwalla/services/secure_storage_service.dart';

class RouterService {
  final SecureStorageService _storage = SecureStorageService();

  List<FirewallaRouter> _routers = [];
  FirewallaRouter? _selectedRouter;

  List<FirewallaRouter> get routers => List.unmodifiable(_routers);
  FirewallaRouter? get selectedRouter => _selectedRouter;

  Future<void> loadRouters() async {
    _routers = await _storage.getRouters();
    final selectedId = await _storage.getSelectedRouterId();
    if (_routers.isEmpty) {
      _selectedRouter = null;
      return;
    }
    _selectedRouter = _routers.firstWhere(
      (router) => router.id == selectedId,
      orElse: () => _routers.first,
    );
    await _storage.saveSelectedRouterId(_selectedRouter!.id);
  }

  String generateId() {
    final now = DateTime.now().microsecondsSinceEpoch.toRadixString(36);
    final random = Random().nextInt(0x7fffffff).toRadixString(36);
    return 'fw-$now-$random';
  }

  FirewallaRouter createRouter({
    required String name,
    required String address,
    required String adminKey,
    required bool useHttps,
  }) {
    return FirewallaRouter(
      id: generateId(),
      name: name,
      address: address,
      adminKey: adminKey,
      useHttps: useHttps,
    );
  }

  Future<void> upsertRouter(FirewallaRouter router) async {
    final index = _routers.indexWhere((item) => item.id == router.id);
    if (index >= 0) {
      _routers[index] = router;
    } else {
      _routers.add(router);
    }
    if (_selectedRouter?.id == router.id || _selectedRouter == null) {
      _selectedRouter = router;
      await _storage.saveSelectedRouterId(router.id);
    }
    await _storage.saveRouters(_routers);
  }

  Future<FirewallaRouter?> selectRouter(String id) async {
    if (_routers.isEmpty) return null;
    final found = _routers.firstWhere(
      (router) => router.id == id,
      orElse: () => _routers.first,
    );
    _selectedRouter = found;
    await _storage.saveSelectedRouterId(found.id);
    return found;
  }

  Future<void> updateSelectedHostname(String hostname) async {
    final current = _selectedRouter;
    if (current == null || hostname.isEmpty) return;
    final updated = current.copyWith(lastKnownHostname: hostname);
    await upsertRouter(updated);
  }

  Future<bool> removeRouter(String id) async {
    final wasSelected = _selectedRouter?.id == id;
    _routers.removeWhere((router) => router.id == id);
    await _storage.deleteRouterScopedValues(id);
    await _storage.saveRouters(_routers);
    if (!wasSelected) return false;
    if (_routers.isEmpty) {
      _selectedRouter = null;
      await _storage.saveSelectedRouterId(null);
      return true;
    }
    _selectedRouter = _routers.first;
    await _storage.saveSelectedRouterId(_selectedRouter!.id);
    return true;
  }
}
