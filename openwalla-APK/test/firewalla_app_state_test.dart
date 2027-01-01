import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart' hide Router;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/models/router.dart' as model;
import 'package:openwalla/services/firewalla_mock.dart';
import 'package:openwalla/services/interfaces/api_service_interface.dart';
import 'package:openwalla/services/interfaces/auth_service_interface.dart';
import 'package:openwalla/services/router_access_guard.dart';
import 'package:openwalla/services/router_service.dart';
import 'package:openwalla/services/router_snapshot_cache.dart';
import 'package:openwalla/state/app_state.dart';
import 'package:package_info_plus/package_info_plus.dart';

class _Auth implements IAuthService {
  @override
  String? get sysauth => null;
  @override
  bool get isAuthenticated => false;
  @override
  bool get useHttps => false;
  @override
  String? get ipAddress => null;
  @override
  Future<void> login(
    String ipAddress,
    String username,
    String password,
    bool useHttps, {
    BuildContext? context,
    bool saveCredentials = true,
  }) async {}
  @override
  Future<void> logout() async {}
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Api implements IApiService {
  @override
  Future<dynamic> call(
    String ipAddress,
    String sysauth,
    bool useHttps, {
    required String object,
    required String method,
    Map<String, dynamic>? params,
    BuildContext? context,
    Duration? receiveTimeout,
    Duration? sendTimeout,
  }) async {
    throw StateError('OpenWrt API should not be called for Firewalla');
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late HttpServer server;
  late Directory directory;
  late RouterSnapshotCache cache;
  late RouterService routers;
  late AppState state;
  late List<Map<String, dynamic>> alerts;
  late List<Map<String, dynamic>> alertMarks;
  late List<String> requestLog;
  late int sessionRequests;
  late Set<String> blocked;
  late Set<String> quarantined;
  late Map<String, String> names;
  late bool autoEnabled;
  late List<String> autoApproved;
  late Map<String, dynamic>? newDevicesRequest;
  late int statsRequests;
  late String adminKey;
  late String activeCookie;
  late Map<String, dynamic> qualityConfig;
  late bool speedRunRequested;
  late bool speedConflict;
  late Map<String, dynamic>? administratorRequest;
  late bool rebootRequested;
  const alertMarkHeader = 'x-firewalla';

  setUp(() async {
    HttpOverrides.global = null;
    FlutterSecureStorage.setMockInitialValues({});
    PackageInfo.setMockInitialValues(
      appName: 'Openwalla',
      packageName: 'test.openwalla',
      version: '1',
      buildNumber: '1',
      buildSignature: '',
    );
    RouterAccessGuard.offline = false;
    directory = await Directory.systemTemp.createTemp('openwalla-firewalla-');
    cache = RouterSnapshotCache(directory: () async => directory);
    routers = RouterService();
    alerts = FirewallaMockData.alerts();
    alertMarks = [];
    requestLog = [];
    sessionRequests = 0;
    final mockStats = FirewallaMockData.stats();
    blocked = (mockStats['blocks'] as List).cast<String>().toSet();
    quarantined = (mockStats['quarantined'] as List).cast<String>().toSet();
    names = {};
    autoEnabled = false;
    autoApproved = ((mockStats['auto'] as Map)['approved'] as List)
        .cast<String>()
        .toList();
    newDevicesRequest = null;
    statsRequests = 0;
    adminKey = 'secret';
    activeCookie = '';
    qualityConfig = {
      'enabled': true,
      'target': '1.1.1.1',
      'minutes': 5,
    };
    speedRunRequested = false;
    speedConflict = false;
    administratorRequest = null;
    rebootRequested = false;

    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((request) async {
      final body = await utf8.decoder.bind(request).join();
      requestLog.add('${request.method} ${request.uri.path}');
      Future<void> json(Object value, {int status = 200}) async {
        request.response.statusCode = status;
        request.response.headers.contentType = ContentType.json;
        request.response.write(jsonEncode(value));
        await request.response.close();
      }

      if (request.uri.path == '/v1/session' && request.method == 'POST') {
        sessionRequests++;
        final data = jsonDecode(body) as Map<String, dynamic>;
        final valid =
            data['key'] == adminKey &&
            request.headers.value(alertMarkHeader) == '1';
        if (valid) {
          activeCookie = 'session-$sessionRequests';
          request.response.statusCode = 204;
          request.response.headers.add(
            'set-cookie',
            'firewalla_session=$activeCookie; Path=/; HttpOnly; SameSite=Strict',
          );
        } else {
          request.response.statusCode = 401;
        }
        await request.response.close();
        return;
      }
      final cookie = request.headers.value('cookie');
      if (activeCookie.isEmpty || cookie != 'firewalla_session=$activeCookie') {
        request.response.statusCode = 401;
        await request.response.close();
        return;
      }
      if (request.uri.path == '/dashboard/json/stats.json') {
        statsRequests++;
        final data = FirewallaMockData.stats();
        for (final device in (data['devices'] as List).whereType<Map>()) {
          final mac = device['mac'].toString().toUpperCase();
          if (names.containsKey(mac)) device['name'] = names[mac];
        }
        data['blocks'] = blocked.toList();
        data['quarantined'] = quarantined.toList();
        data['auto'] = {
          'enabled': autoEnabled,
          'approved': autoApproved,
          'pending': <String>[],
        };
        return json(data);
      }
      final hostMatch = RegExp(
        r'^/v1/host/([^/]+)/(name|internet|quarantine)$',
      ).firstMatch(request.uri.path);
      if (hostMatch != null && request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        final mac = Uri.decodeComponent(hostMatch.group(1)!).toUpperCase();
        final action = hostMatch.group(2)!;
        final data = jsonDecode(body) as Map<String, dynamic>;
        if (action == 'name') {
          names[mac] = data['name'].toString();
        } else if (action == 'internet') {
          if (data['blocked'] == true) {
            blocked.add(mac);
          } else {
            blocked.remove(mac);
          }
        } else if (action == 'quarantine') {
          if (data['quarantined'] == true) {
            quarantined.add(mac);
          } else {
            quarantined.remove(mac);
          }
        }
        request.response.statusCode = 204;
        await request.response.close();
        return;
      }
      if (request.uri.path == '/v1/policy/new-devices' &&
          request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        newDevicesRequest = jsonDecode(body) as Map<String, dynamic>;
        autoEnabled = newDevicesRequest!['enabled'] == true;
        if (autoEnabled) {
          autoApproved = (newDevicesRequest!['known'] as List)
              .cast<String>()
              .toList();
        }
        return json({
          'auto': {
            'enabled': autoEnabled,
            'approved': autoApproved,
            'pending': <String>[],
          },
        });
      }
      if (request.uri.path == '/v1/system/resources') {
        return json(FirewallaMockData.resources());
      }
      if (request.uri.path == '/v1/quality' && request.method == 'GET') {
        final quality = FirewallaMockData.quality();
        quality['config'] = qualityConfig;
        return json(quality);
      }
      if (request.uri.path == '/v1/quality' && request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        qualityConfig = Map<String, dynamic>.from(
          jsonDecode(body) as Map<String, dynamic>,
        );
        request.response.statusCode = 204;
        await request.response.close();
        return;
      }
      if (request.uri.path == '/v1/storage') {
        return json({
          'days': 7,
          'rows': 1000,
          'bytes': 123456789,
          'reusable': 1024,
          'count': 5,
          'disk': {
            'available': 50 * 1024 * 1024 * 1024,
            'total': 100 * 1024 * 1024 * 1024,
            'low': false,
          },
        });
      }
      if (request.uri.path == '/v1/system/diagnostics') {
        final now = DateTime.now().millisecondsSinceEpoch;
        return json({
          'at': now,
          'redis': true,
          'zeek': 'running',
          'services': {
            'at': now,
            'rows': [
              {
                'name': 'firewalla-main',
                'state': 'active',
                'restarts': 0,
              },
            ],
          },
          'logs': [
            {
              'at': now - 60000,
              'name': 'firewalla-watchdog',
              'state': 'active',
            },
          ],
          'links': [
            {'name': 'lan0', 'type': 'lan', 'state': 'UP'},
          ],
        });
      }
      if (request.uri.path == '/v1/system/reboot' && request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        rebootRequested = true;
        return json({'rebooting': true}, status: 202);
      }
      if (request.uri.path == '/v1/administrators' &&
          request.method == 'GET') {
        return json({
          'current': 'owner',
          'revision': 'rev-1',
          'items': [
            {'name': 'owner', 'created': null, 'sessions': 1},
          ],
        });
      }
      if (request.uri.path == '/v1/administrators' &&
          request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        administratorRequest = jsonDecode(body) as Map<String, dynamic>;
        if (administratorRequest?['action'] == 'password' &&
            administratorRequest?['key'] == adminKey &&
            administratorRequest?['revision'] == 'rev-1') {
          adminKey = administratorRequest!['password'].toString();
          activeCookie = '';
          request.response.statusCode = 204;
        } else {
          request.response.statusCode = 403;
        }
        await request.response.close();
        return;
      }
      if (request.uri.path == '/v1/alerts' && request.method == 'GET') {
        return json(alerts);
      }
      if (request.uri.path == '/v1/alerts' && request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        final data = jsonDecode(body) as Map<String, dynamic>;
        alertMarks.add(data);
        final id = (data['id'] as num).toInt();
        final through = data['through'] == true;
        for (final alert in alerts) {
          final aid = (alert['aid'] as num).toInt();
          if (through ? aid <= id : aid == id) {
            alert['read'] = true;
          }
        }
        request.response.statusCode = 204;
        await request.response.close();
        return;
      }
      if (request.uri.path == '/v1/speed' && request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        if (speedConflict) {
          request.response.statusCode = 409;
          await request.response.close();
          return;
        }
        speedRunRequested = jsonDecode(body)['run'] == true;
        request.response.statusCode = 202;
        await request.response.close();
        return;
      }
      if (request.uri.path == '/v1/speed' && request.method == 'GET') {
        final now = DateTime.now().millisecondsSinceEpoch ~/ 1000;
        return json({
          'results': [
            {
              'timestamp': now - 3600,
              'success': true,
              'server': {'sponsor': 'Cloudflare', 'host': 'speed.test'},
              'result': {'download': 412.5, 'upload': 38.2},
            },
            {
              'timestamp': now - 7200,
              'success': false,
              'err': 'timeout',
            },
          ],
        });
      }
      if (request.uri.path == '/v1/session/logout') {
        request.response.statusCode = 204;
        await request.response.close();
        return;
      }
      request.response.statusCode = 404;
      await request.response.close();
    });

    state = AppState.withServices(
      cache: cache,
      routerService: routers,
      apiService: _Api(),
      authService: _Auth(),
    );
    await state.initialized;
  });

  tearDown(() async {
    state.dispose();
    RouterAccessGuard.offline = false;
    await server.close(force: true);
    await directory.delete(recursive: true);
  });

  Future<void> login() async {
    final ok = await state.login(
      '127.0.0.1:${server.port}',
      '',
      'secret',
      false,
      backendType: model.RouterBackendType.firewalla,
    );
    expect(ok, isTrue);
    expect(sessionRequests, 1);
  }

  test('Firewalla login populates dashboard, clients and resources', () async {
    await login();

    expect(state.isFirewallaSelected, isTrue);
    expect(state.sysauth, 'firewalla');
    expect(state.selectedRouter?.backendType, model.RouterBackendType.firewalla);
    expect(state.selectedRouter?.adminKey, 'secret');
    expect(state.dashboardError, isNull);

    final data = state.dashboardData!;
    expect((data['boardInfo'] as Map)['hostname'], isNotNull);
    expect(data['rulesCount'], 4);
    expect(data['notificationCount'], 3);
    expect(data['deviceCount'], 1);
    expect(data['quarantinedMacs'], contains('20:6D:31:31:56:D4'));
    expect(data['pingSamples'], hasLength(48));
    expect((data['sysInfo'] as Map)['cpuUsagePercent'], 19);
    expect((data['interfaceDump'] as Map)['interface'], hasLength(2));

    final clients = await state.fetchClientsForSelectedRouter();
    expect(clients, hasLength(4));
    expect(
      clients.firstWhere((c) => c.macAddress == '12:0B:E6:DE:42:35').isBlocked,
      isTrue,
    );
    expect(
      clients
          .firstWhere((c) => c.macAddress == '20:6D:31:31:56:D4')
          .isQuarantined,
      isTrue,
    );
    expect(
      (await state.fetchAggregatedClients()).length,
      clients.length,
    );
  });

  test('Firewalla alerts map to notifications and archive state', () async {
    await login();

    final active = await state.fetchNotifications();
    expect(active, hasLength(3));
    expect(active.map((n) => n.id), isNot(contains(1)));
    expect(active.first.title, contains('New device'));
    expect(active.any((n) => n.category == 'network_health'), isTrue);

    final all = await state.fetchNotifications(includeArchived: true);
    expect(all, hasLength(4));
    expect(await state.fetchNotificationCount(), 3);
    expect(state.hasUnseenNotifications, isTrue);

    await state.archiveNotification(4);
    expect(alertMarks.last, {'id': 4, 'through': false});
    expect(await state.fetchNotificationCount(), 2);

    await state.archiveAllNotifications();
    expect(alertMarks.last, {'id': 4, 'through': true});
    expect(await state.fetchNotificationCount(), 0);
    expect(await state.fetchNotifications(), isEmpty);
    expect(
      (await state.fetchNotifications(includeArchived: true)),
      hasLength(4),
    );
  });

  test('Firewalla quality and speed endpoints feed monitor screens', () async {
    await login();

    final settings = await state.fetchNetworkMonitorSettings();
    expect(settings.target, '1.1.1.1');

    final samples = await state.fetchPingMonitorSamples(limit: 100);
    expect(samples, hasLength(48));
    expect(samples.first.status, 'OK');
    expect(samples.last.latencyMs, isNotNull);

    final speed = await state.fetchSpeedtestMonitorSamples(limit: 10);
    expect(speed, hasLength(2));
    expect(speed.first.status, 'OK');
    expect(speed.first.downloadMbps, 412.5);
    expect(speed.last.status, 'FAIL');
    expect(speed.last.message, 'timeout');
  });

  test('Firewalla login failure keeps session unauthenticated', () async {
    final ok = await state.login(
      '127.0.0.1:${server.port}',
      '',
      'wrong-key',
      false,
      backendType: model.RouterBackendType.firewalla,
    );
    expect(ok, isFalse);
    expect(state.isFirewallaSelected, isFalse);
    expect(state.sysauth, isNull);
    expect(state.errorMessage, 'Incorrect administrator key.');
  });

  test('Firewalla device identity, block, pause and quarantine actions', () async {
    await login();

    var firewall = await state.fetchDeviceFirewallStateForSelectedRouter();
    expect(firewall.available, isTrue);
    expect(firewall.blockedMacs, contains('12:0B:E6:DE:42:35'));
    expect(firewall.quarantinedMacs, contains('20:6D:31:31:56:D4'));

    var clients = await state.fetchClientsForSelectedRouter();
    final pixel = clients.firstWhere(
      (c) => c.macAddress == '12:0B:E6:DE:42:35',
    );
    final tv = clients.firstWhere(
      (c) => c.macAddress == '20:6D:31:31:56:D4',
    );

    // Unblock a quarantined device: both block and quarantine must clear.
    await state.setClientInternetBlocked(tv, false);
    firewall = await state.fetchDeviceFirewallStateForSelectedRouter();
    expect(firewall.blockedMacs, isNot(contains('20:6D:31:31:56:D4')));
    expect(firewall.quarantinedMacs, isNot(contains('20:6D:31:31:56:D4')));

    // Block and unblock a normal client.
    await state.setClientInternetBlocked(pixel, false);
    expect(
      (await state.fetchDeviceFirewallStateForSelectedRouter()).blockedMacs,
      isNot(contains('12:0B:E6:DE:42:35')),
    );
    await state.setClientInternetBlocked(pixel, true);
    expect(
      (await state.fetchDeviceFirewallStateForSelectedRouter()).blockedMacs,
      contains('12:0B:E6:DE:42:35'),
    );

    // Pause maps to Firewalla internet blocking and resumes cleanly.
    expect(await state.pauseClientInternet(pixel.macAddress, pause: true), isTrue);
    expect(state.isInternetPaused(pixel.macAddress), isTrue);
    expect(
      (await state.fetchDeviceFirewallStateForSelectedRouter()).blockedMacs,
      contains('12:0B:E6:DE:42:35'),
    );
    expect(await state.pauseClientInternet(pixel.macAddress, pause: false), isTrue);
    expect(state.isInternetPaused(pixel.macAddress), isFalse);

    // Rename updates the Firewalla host record.
    await state.saveClientDeviceIdentity(
      pixel,
      hostname: 'Renamed Pixel',
      deviceIcon: 'phone',
    );
    clients = await state.fetchClientsForSelectedRouter();
    expect(
      clients.firstWhere((c) => c.macAddress == '12:0B:E6:DE:42:35').hostname,
      'Renamed Pixel',
    );

    await expectLater(
      state.saveClientStaticIpReservation(
        pixel,
        staticIpEnabled: true,
        staticIpAddress: '192.168.1.50',
      ),
      throwsA(isA<StateError>()),
    );
    await expectLater(
      state.hideOpenwallaDeviceRecord(pixel),
      throwsA(isA<StateError>()),
    );
  });

  test('Firewalla quarantine settings and release map to new-device policy', () async {
    await login();

    var quarantine = await state.fetchQuarantineSnapshot();
    expect(quarantine.enabled, isFalse);
    expect(quarantine.devices.map((c) => c.macAddress), [
      '20:6D:31:31:56:D4',
    ]);

    final saved = await state.saveQuarantineSettings(
      enabled: true,
      intervalSeconds: 30,
    );
    expect(saved.enabled, isTrue);
    expect(saved.running, isTrue);
    expect(newDevicesRequest?['enabled'], isTrue);
    expect(newDevicesRequest?['known'], contains('A8:8F:D9:54:3A:2E'));
    expect(newDevicesRequest?['known'], contains('12:0B:E6:DE:42:35'));

    quarantine = await state.fetchQuarantineSnapshot();
    expect(quarantine.enabled, isTrue);

    await state.releaseQuarantinedDevice(
      quarantine.devices.first,
    );
    quarantine = await state.fetchQuarantineSnapshot();
    expect(quarantine.devices, isEmpty);
    expect(quarantined, isEmpty);

    final disabled = await state.saveQuarantineSettings(
      enabled: false,
      intervalSeconds: 30,
    );
    expect(disabled.enabled, isFalse);
    expect(newDevicesRequest?['enabled'], isFalse);
    expect(newDevicesRequest?['known'], isEmpty);
    await state.runQuarantineDiscovery();
    expect(statsRequests, greaterThan(1));
  });

  test('Firewalla network performance settings and speed tests', () async {
    await login();

    var settings = await state.fetchNetworkMonitorSettings();
    expect(settings.target, '1.1.1.1');
    expect(settings.thresholdMs, 100);

    await state.saveNetworkMonitorSettings(
      const NetworkMonitorSettings(target: '8.8.8.8', thresholdMs: 180),
    );
    expect(qualityConfig['target'], '8.8.8.8');
    expect(qualityConfig['enabled'], isTrue);
    expect(qualityConfig['minutes'], 5);
    settings = await state.fetchNetworkMonitorSettings();
    expect(settings.target, '8.8.8.8');
    expect(settings.thresholdMs, 180);
    expect(state.dashboardData?['pingThresholdMs'], 180);

    await expectLater(
      state.saveNetworkMonitorSettings(
        const NetworkMonitorSettings(target: 'example.com', thresholdMs: 100),
      ),
      throwsA(isA<StateError>()),
    );

    await state.saveDnsMonitorSettings(const DnsMonitorSettings(hostname: 'example.com'));
    expect((await state.fetchDnsMonitorSettings()).hostname, 'example.com');

    await state.saveSpeedtestMonitorSettings(
      const SpeedtestMonitorSettings(
        enabled: false,
        runDate: null,
        runHour: 4,
        runMinute: 45,
      ),
    );
    final speedSettings = await state.fetchSpeedtestMonitorSettings();
    expect(speedSettings.enabled, isFalse);
    expect(speedSettings.runHour, 4);
    expect(speedSettings.runMinute, 45);

    await state.runSpeedtestMonitorOnce();
    expect(speedRunRequested, isTrue);
    speedConflict = true;
    await expectLater(
      state.runSpeedtestMonitorOnce(),
      throwsA(isA<StateError>()),
    );

    final speed = await state.fetchSpeedtestMonitorSamples(limit: 10);
    expect(speed.first.server, 'Cloudflare');
  });

  test('Firewalla storage, diagnostics logs, reboot and password change', () async {
    await login();

    final storage = await state.fetchSystemStorageDetails();
    expect(storage.mounts, hasLength(1));
    expect(storage.mounts.single.totalBytes, 100 * 1024 * 1024 * 1024);
    expect(storage.mounts.single.freeBytes, 50 * 1024 * 1024 * 1024);

    final logs = await state.fetchSystemLogs(limit: 100);
    expect(logs.any((line) => line.contains('firewalla-watchdog: active')), isTrue);
    expect(logs.any((line) => line.contains('[service] firewalla-main: active')), isTrue);
    expect(logs.any((line) => line.contains('[link] lan0: UP')), isTrue);

    await state.changeRouterPassword('new-password');
    expect(administratorRequest?['action'], 'password');
    expect(administratorRequest?['key'], 'secret');
    expect(administratorRequest?['password'], 'new-password');
    expect(state.selectedRouter?.adminKey, 'new-password');
    expect(state.isFirewallaSelected, isTrue);
    expect(await state.fetchClientsForSelectedRouter(), hasLength(4));

    expect(await state.reboot(), isTrue);
    expect(rebootRequested, isTrue);
  });

  test('Firewalla logout clears session and dashboard', () async {
    await login();
    await state.logout();

    expect(state.isFirewallaSelected, isFalse);
    expect(state.sysauth, isNull);
    expect(state.dashboardData, isNull);
    expect(requestLog, contains('POST /v1/session/logout'));
  });
}
