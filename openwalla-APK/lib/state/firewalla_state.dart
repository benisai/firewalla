import 'dart:async';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:openwalla/models/firewalla_router.dart';
import 'package:openwalla/services/firewalla_api.dart';
import 'package:openwalla/services/firewalla_client.dart';
import 'package:openwalla/services/router_service.dart';
import 'package:openwalla/utils/url_parser.dart';

class FirewallaState extends ChangeNotifier {
  FirewallaState._();

  static final FirewallaState instance = FirewallaState._();

  final RouterService _routerService = RouterService();
  FirewallaClient? _client;
  FirewallaApi? _api;

  bool _initialized = false;
  bool _initializing = true;
  bool _busy = false;
  bool _refreshing = false;
  String? _error;
  DateTime? _lastUpdated;
  Timer? _refreshTimer;

  Map<String, dynamic>? _snapshot;
  Map<String, dynamic>? _resources;
  Map<String, dynamic>? _quality;
  List<dynamic> _alerts = const [];

  bool get initializing => _initializing;
  bool get busy => _busy;
  bool get refreshing => _refreshing;
  String? get error => _error;
  DateTime? get lastUpdated => _lastUpdated;
  bool get isAuthenticated => _client != null && _client!.isAuthenticated;
  FirewallaRouter? get selectedRouter => _routerService.selectedRouter;
  List<FirewallaRouter> get routers => _routerService.routers;
  Map<String, dynamic>? get snapshot => _snapshot;
  Map<String, dynamic>? get resources => _resources;
  Map<String, dynamic>? get quality => _quality;
  List<dynamic> get alerts => _alerts;
  FirewallaApi? get api => _api;

  List<Map<String, dynamic>> get devices {
    final raw = _snapshot?['devices'];
    if (raw is! List) return const [];
    return raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  List<Map<String, dynamic>> get offlineDevices {
    final raw = _snapshot?['offlineDevices'];
    if (raw is! List) return const [];
    return raw.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  Future<void> initialize() async {
    if (_initialized) return;
    _initialized = true;
    await _routerService.loadRouters();
    final selected = _routerService.selectedRouter;
    if (selected != null) {
      await _connectWithRouter(selected, persist: false, silent: true);
    }
    _initializing = false;
    notifyListeners();
  }

  String _friendlyError(Object error) {
    if (error is FirewallaAuthException) return error.message;
    if (error is FirewallaApiException) return error.message;
    if (error is DioException) {
      final inner = error.error;
      if (inner is HandshakeException ||
          error.message?.contains('CERTIFICATE_VERIFY_FAILED') == true) {
        return 'The router certificate is not trusted.';
      }
      if (error.type == DioExceptionType.connectionTimeout ||
          error.type == DioExceptionType.receiveTimeout ||
          error.type == DioExceptionType.sendTimeout) {
        return 'The router did not respond in time.';
      }
      if (error.type == DioExceptionType.connectionError) {
        return 'Could not reach the Firewalla router.';
      }
    }
    return 'Could not connect to the Firewalla router.';
  }

  Uri? _normalizeAddress(String address) {
    final parsed = UrlParser.parse(address);
    if (!parsed.isValid) return null;
    return Uri.parse(UrlParser.buildUrl(parsed.host, parsed.port, parsed.useHttps));
  }

  String _addressWithoutScheme(Uri uri) {
    final defaultPort = uri.scheme == 'https' ? 443 : 80;
    if (uri.hasPort && uri.port != defaultPort) {
      return '${uri.host}:${uri.port}';
    }
    return uri.host;
  }

  Future<bool> connect({
    required String address,
    required String adminKey,
    String? name,
    BuildContext? context,
  }) async {
    if (_busy) return false;
    final normalized = _normalizeAddress(address);
    if (normalized == null) {
      _error = 'Enter a valid router address.';
      notifyListeners();
      return false;
    }
    final hostAddress = _addressWithoutScheme(normalized);
    final useHttps = normalized.scheme == 'https';
    FirewallaRouter? existing;
    for (final router in _routerService.routers) {
      if (router.address == hostAddress && router.useHttps == useHttps) {
        existing = router;
        break;
      }
    }
    final router = FirewallaRouter(
      id: existing?.id ?? _routerService.generateId(),
      name: name?.trim().isNotEmpty == true
          ? name!.trim()
          : (existing?.name.isNotEmpty == true ? existing!.name : normalized.host),
      address: hostAddress,
      adminKey: adminKey.trim(),
      useHttps: useHttps,
      lastKnownHostname: existing?.lastKnownHostname,
    );
    return _connectWithRouter(router, persist: true, context: context);
  }

  Future<bool> _connectWithRouter(
    FirewallaRouter router, {
    bool persist = true,
    bool silent = false,
    BuildContext? context,
  }) async {
    _busy = true;
    _error = null;
    notifyListeners();
    final previousClient = _client;
    final client = FirewallaClient(router);
    try {
      await client.login(context: context);
      final api = FirewallaApi(client);
      if (persist) {
        await _routerService.upsertRouter(router);
      }
      await _routerService.selectRouter(router.id);
      _client = client;
      _api = api;
      try {
        await previousClient?.logout();
      } catch (_) {}
      await _loadData();
      _startPolling();
      return true;
    } catch (error) {
      if (!silent) _error = _friendlyError(error);
      if (_client != client) {
        try {
          await client.logout();
        } catch (_) {}
      }
      return false;
    } finally {
      _busy = false;
      notifyListeners();
    }
  }

  Future<void> reconnectSavedRouter(String id, {BuildContext? context}) async {
    FirewallaRouter? router;
    for (final item in _routerService.routers) {
      if (item.id == id) {
        router = item;
        break;
      }
    }
    if (router != null) {
      await _connectWithRouter(router, persist: false, context: context);
    }
  }

  Future<void> removeSavedRouter(String id) async {
    final wasSelected = _routerService.selectedRouter?.id == id;
    await _routerService.removeRouter(id);
    if (wasSelected) {
      await logout();
    } else {
      notifyListeners();
    }
  }

  Future<bool> refresh() async {
    if (_api == null || _refreshing) return false;
    _refreshing = true;
    notifyListeners();
    try {
      await _loadData();
      return true;
    } catch (error) {
      _error = _friendlyError(error);
      return false;
    } finally {
      _refreshing = false;
      notifyListeners();
    }
  }

  Future<T?> _safe<T>(Future<T> future) async {
    try {
      return await future;
    } on FirewallaAuthException {
      rethrow;
    } catch (_) {
      return null;
    }
  }

  Future<void> _loadData() async {
    final api = _api;
    if (api == null) return;
    final results = await Future.wait<dynamic>([
      _safe(api.stats()),
      _safe(api.resources()),
      _safe(api.quality()),
      _safe(api.alerts()),
    ]);
    final stats = results[0];
    final resources = results[1];
    final quality = results[2];
    final alerts = results[3];
    if (stats is Map) _snapshot = Map<String, dynamic>.from(stats);
    if (resources is Map) _resources = Map<String, dynamic>.from(resources);
    if (quality is Map) _quality = Map<String, dynamic>.from(quality);
    if (alerts is List) _alerts = List<dynamic>.from(alerts);
    _lastUpdated = DateTime.now();
  }

  void _startPolling() {
    _refreshTimer?.cancel();
    _refreshTimer = Timer.periodic(const Duration(seconds: 15), (_) {
      if (isAuthenticated) unawaited(refresh());
    });
  }

  void stopPolling() {
    _refreshTimer?.cancel();
    _refreshTimer = null;
  }

  Future<void> logout() async {
    stopPolling();
    final client = _client;
    _client = null;
    _api = null;
    _snapshot = null;
    _resources = null;
    _quality = null;
    _alerts = const [];
    _lastUpdated = null;
    _error = null;
    notifyListeners();
    try {
      await client?.logout();
    } catch (_) {}
  }

  @override
  void dispose() {
    stopPolling();
    super.dispose();
  }
}
