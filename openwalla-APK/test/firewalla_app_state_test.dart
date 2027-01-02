import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart' hide Router;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/models/client.dart';
import 'package:openwalla/models/router.dart' as model;
import 'package:openwalla/models/system_resource_metrics.dart';
import 'package:openwalla/models/usage_chart_unit.dart';
import 'package:openwalla/modules/parental_controls/models/parental_profile.dart';
import 'package:openwalla/services/firewalla_mock.dart';
import 'package:openwalla/services/interfaces/api_service_interface.dart';
import 'package:openwalla/services/interfaces/auth_service_interface.dart';
import 'package:openwalla/services/router_access_guard.dart';
import 'package:openwalla/services/router_service.dart';
import 'package:openwalla/services/router_snapshot_cache.dart';
import 'package:openwalla/services/vlan_discovery_service.dart';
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
  late List<String> autoPending;
  late Map<String, String> savedNames;
  late Map<String, dynamic>? newDevicesRequest;
  late int statsRequests;
  late String adminKey;
  late String activeCookie;
  late Map<String, dynamic> qualityConfig;
  late bool speedRunRequested;
  late bool speedConflict;
  late Map<String, dynamic>? administratorRequest;
  late bool rebootRequested;
  late Map<String, dynamic> customRules;
  late Map<String, dynamic> groups;
  late Map<String, dynamic> qos;
  late Map<String, dynamic> schedules;
  late List<Map<String, dynamic>> ruleRequests;
  late List<Map<String, dynamic>> groupRequests;
  late List<Map<String, dynamic>> qosRequests;
  late List<Map<String, dynamic>> scheduleRequests;
  late Map<String, dynamic> adblock;
  late bool safeSearchDefault;
  late List<Map<String, dynamic>> adblockRequests;
  late Map<String, dynamic> localDns;
  late List<Map<String, dynamic>> dnsRequests;
  late List<String> adblockBlockList;
  late List<String> adblockAllowList;
  late List<String> adblockNormalList;
  late Map<String, dynamic> wgServer;
  late Map<String, dynamic> wgClient;
  late String? wgServerPublicKey;
  late Map<String, dynamic> vlansState;
  late Map<String, dynamic> policyRoutesState;
  late List<Map<String, dynamic>> policyRouteRequests;
  late Map<String, dynamic> standbyState;
  late Map<String, dynamic> wanWebState;
  late Map<String, List<Map<String, dynamic>>> flowsByTarget;
  late Map<String, int> flowConnectionsByTarget;
  late List<String> flowRequests;
  late List<String> trafficRequests;
  late Map<String, dynamic> addressingState;
  late List<Map<String, dynamic>> addressingRequests;
  late Map<String, dynamic> vpnRoutingState;
  late List<Map<String, dynamic>> vpnRouteRequests;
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
    autoPending = [];
    savedNames = {};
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
    customRules = {
      'revision': 0,
      'items': [
        {
          'uid': '1',
          'scope': 'A8:8F:D9:54:3A:2E',
          'action': 'block',
          'type': 'domain',
          'target': 'ads.example.com',
          'protocol': 'any',
          'port': '',
          'disabled': false,
        },
        {
          'uid': '2',
          'scope': 'firewall',
          'action': 'allow',
          'type': 'port',
          'target': '',
          'protocol': 'tcp',
          'port': '443',
          'disabled': true,
        },
      ],
    };
    groups = {
      'revision': 0,
      'items': [
        {
          'uid': '1',
          'name': 'Kids',
          'members': ['A8:8F:D9:54:3A:2E'],
          'blocked': false,
          'type': 'group',
          'schedule': {
            'zone': 'UTC',
            'windows': [
              {
                'mode': 'bedtime',
                'days': [1, 2, 3, 4, 5],
                'start': '21:00',
                'end': '07:00',
              },
            ],
          },
        },
      ],
    };
    qos = {
      'revision': 0,
      'enabled': false,
      'upload': null,
      'download': null,
      'rules': <dynamic>[],
    };
    schedules = {
      '12:0B:E6:DE:42:35': {
        'zone': 'UTC',
        'windows': [
          {
            'mode': 'bedtime',
            'days': [1, 2, 3, 4, 5],
            'start': '21:00',
            'end': '07:00',
          },
        ],
      },
    };
    ruleRequests = [];
    groupRequests = [];
    qosRequests = [];
    scheduleRequests = [];
    adblock = {
      'default': true,
      'protect': true,
      'encrypted': false,
      'devices': {'20:6D:31:31:56:D4': 'off'},
      'subscriptions': [
        {
          'id': 'sub-1',
          'name': 'AdGuard',
          'url': 'https://example.org/list.txt',
          'enabled': true,
          'count': 10,
          'updated': 1700000000000,
          'failed': null,
        },
      ],
      'active': true,
      'live': true,
      'native': true,
      'capturing': true,
      'busy': false,
      'lastError': '',
      'updated': 1700000000000,
      'mode': 'normal',
      'blocked': 123,
      'stats': {
        'day': 42,
        'week': 100,
        'top': [
          {'domain': 'ads.example.com', 'n': 4},
        ],
        'devices': [
          {'mac': 'A8:8F:D9:54:3A:2E', 'n': 3},
        ],
        'recent': [
          {
            'ts': 1700000000,
            'mac': 'A8:8F:D9:54:3A:2E',
            'domain': 'ads.example.com',
          },
        ],
      },
    };
    safeSearchDefault = false;
    adblockRequests = [];
    localDns = {
      'revision': 0,
      'records': [
        {'name': 'printer.home.arpa', 'ip': '192.168.1.10'},
      ],
      'servers': <dynamic>[],
    };
    dnsRequests = [];
    adblockBlockList = ['ads.example.com'];
    adblockAllowList = [];
    adblockNormalList = ['normal.example'];
    wgServer = {
      'revision': 0,
      'enabled': false,
      'address': '10.189.0.1/24',
      'listenPort': 51820,
      'endpoint': '',
      'peers': <dynamic>[],
    };
    wgClient = {
      'revision': 0,
      'enabled': false,
      'address': '',
      'endpoint': '',
      'port': 51820,
      'publicKey': '',
      'allowedIPs': ['0.0.0.0/0'],
      'keepalive': 20,
    };
    wgServerPublicKey = null;
    vlansState = {
      'revision': 0,
      'parent': 'lan0',
      'items': [
        {
          'vid': 20,
          'name': 'IoT',
          'enabled': true,
          'interface': 'fwv20',
          'status': 'enabled',
          'ipv4': {'gateway': '192.168.20.1/24'},
        },
      ],
    };
    policyRoutesState = {
      'revision': 1,
      'rules': [
        {
          'scope': '12:0B:E6:DE:42:35',
          'wan': 'backup',
        },
      ],
    };
    policyRouteRequests = [];
    vpnRoutingState = {
      'revision': 0,
      'defaultVpn': true,
      'strictVPN': false,
      'rules': <dynamic>[],
    };
    vpnRouteRequests = [];
    standbyState = {
      'primary': 'wan0',
      'backup': 'wan1',
      'candidates': <dynamic>[],
      'health': null,
    };
    wanWebState = {'enabled': false, 'address': null};
    final nowSec = DateTime.now().millisecondsSinceEpoch ~/ 1000;
    flowsByTarget = {
      '12:0B:E6:DE:42:35': List.generate(105, (index) {
        final even = index.isEven;
        return {
          'ts': nowSec - index * 60,
          'host': even ? 'example.com' : 'cdn.test',
          'service': even ? 'Web' : 'API',
          'protocol': even ? 'HTTPS' : 'TCP',
          'port': even ? 443 : 80,
          'devicePort': 40000 + index,
          'ip': even ? '203.0.113.10' : '198.51.100.20',
          'deviceIP': '192.168.1.188',
          'upload': 100 + index,
          'download': 1000 + index,
          'direction': 'Outbound',
          'interface': 'wan0',
        };
      }),
      '20:6D:31:31:56:D4': [
        {
          'ts': nowSec - 10,
          'host': 'tv.example.net',
          'service': 'Streaming',
          'protocol': 'TCP',
          'port': 443,
          'devicePort': 50000,
          'ip': '203.0.113.30',
          'deviceIP': '192.168.1.1',
          'upload': 50,
          'download': 500,
          'direction': 'Outbound',
          'interface': 'wan0',
        },
      ],
      'self': [
        {
          'ts': nowSec - 5,
          'host': 'router.example.net',
          'service': 'Router',
          'protocol': 'UDP',
          'port': 123,
          'devicePort': 123,
          'ip': '203.0.113.40',
          'deviceIP': '192.168.1.1',
          'upload': 10,
          'download': 20,
          'direction': 'Outbound',
          'interface': 'wan0',
        },
      ],
    };
    flowConnectionsByTarget = {
      '12:0B:E6:DE:42:35': 105,
      '20:6D:31:31:56:D4': 1,
      'self': 1,
    };
    flowRequests = [];
    trafficRequests = [];
    addressingState = {
      'revision': 0,
      'reservations': <dynamic>[],
      'routes': <dynamic>[],
      'links': [
        {
          'lan': 'lan0',
          'label': 'Main LAN',
          'network': '192.168.1.0/24',
          'wanOnly': false,
          'online': true,
          'ready': true,
        },
      ],
    };
    addressingRequests = [];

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
          'pending': autoPending,
        };
        data['savedNames'] = savedNames;
        data['catalog'] = {
          'countries': {'CN': 'China', 'US': 'United States'},
          'regions': {'asia': 'Asia'},
          'membership': {'CN': 'asia'},
        };
        data['policies'] = {
          'custom': customRules,
          'groups': groups,
          'qos': qos,
          'schedules': schedules,
        };
        return json(data);
      }
      final approvalMatch = RegExp(
        r'^/v1/host/([^/]+)/(approve|revoke)$',
      ).firstMatch(request.uri.path);
      if (approvalMatch != null && request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        final mac = Uri.decodeComponent(approvalMatch.group(1)!).toUpperCase();
        final action = approvalMatch.group(2)!;
        final data = jsonDecode(body) as Map<String, dynamic>;
        if (action == 'approve') {
          if (data['approve'] != true || !autoPending.contains(mac)) {
            request.response.statusCode = 404;
            await request.response.close();
            return;
          }
          autoPending.remove(mac);
          if (!autoApproved.contains(mac)) autoApproved.add(mac);
        } else {
          if (data['revoke'] != true || !autoApproved.contains(mac)) {
            request.response.statusCode = 404;
            await request.response.close();
            return;
          }
          autoApproved.remove(mac);
          if (!autoPending.contains(mac)) autoPending.add(mac);
        }
        return json({
          'auto': {
            'enabled': autoEnabled,
            'approved': autoApproved,
            'pending': autoPending,
          },
        });
      }
      final hostMatch = RegExp(
        r'^/v1/host/([^/]+)/(name|internet|quarantine|schedule)$',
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
        } else if (action == 'schedule') {
          scheduleRequests.add({'mac': mac, 'schedule': data['schedule']});
          if (data['schedule'] == null) {
            schedules.remove(mac);
          } else {
            schedules[mac] = data['schedule'];
          }
          return json({
            'schedule': data['schedule'],
            'paused': null,
          });
        }
        request.response.statusCode = 204;
        await request.response.close();
        return;
      }
      if (request.uri.path == '/v1/policy/rules' &&
          request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        final data = jsonDecode(body) as Map<String, dynamic>;
        ruleRequests.add(data);
        if ((data['revision'] as num?)?.round() !=
            (customRules['revision'] as num?)?.round()) {
          return json({'error': 'Refresh rules'}, status: 409);
        }
        final items = (customRules['items'] as List)
            .whereType<Map>()
            .map((item) => Map<String, dynamic>.from(item))
            .toList();
        if (data.containsKey('geography')) {
          final scope = data['scope']?.toString() ?? '';
          final type = data['geography']?.toString() ?? '';
          final targets = (data['targets'] as List? ?? const [])
              .map((value) => value.toString())
              .toList();
          final remaining = targets.toSet();
          final kept = <Map<String, dynamic>>[];
          for (final item in items) {
            if (item['scope']?.toString() != scope ||
                item['type']?.toString() != type) {
              kept.add(item);
              continue;
            }
            final target = item['target']?.toString() ?? '';
            if (remaining.remove(target)) {
              item['disabled'] = false;
              kept.add(item);
            }
          }
          for (final target in remaining) {
            kept.add({
              'uid': '${kept.length + 1}',
              'scope': scope,
              'action': 'block',
              'type': type,
              'target': target,
              'protocol': 'any',
              'port': '',
              'disabled': false,
            });
          }
          items
            ..clear()
            ..addAll(kept);
        } else if (data.containsKey('operation')) {
          final operation = data['operation']?.toString();
          final uids = (data['uids'] as List? ?? const [])
              .map((value) => value.toString())
              .toSet();
          if (operation == 'delete') {
            items.removeWhere(
              (item) => uids.contains(item['uid']?.toString()),
            );
          } else if (operation == 'disable' || operation == 'enable') {
            for (final item in items) {
              if (!uids.contains(item['uid']?.toString())) continue;
              item['disabled'] = operation == 'disable';
            }
          }
        } else {
          final uid = data['uid']?.toString();
          if (data['value'] == null) {
            items.removeWhere((item) => item['uid']?.toString() == uid);
          } else {
            final value = Map<String, dynamic>.from(
              data['value'] as Map<String, dynamic>,
            );
            final index = items.indexWhere(
              (item) => item['uid']?.toString() == uid,
            );
            if (index >= 0) {
              items[index] = {...items[index], ...value};
            } else {
              items.add({'uid': uid ?? '${items.length + 1}', ...value});
            }
          }
        }
        customRules = {
          'revision': ((data['revision'] as num?)?.round() ?? 0) + 1,
          'items': items,
        };
        return json({'custom': customRules});
      }
      if (request.uri.path == '/v1/policy/groups' &&
          request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        final data = jsonDecode(body) as Map<String, dynamic>;
        groupRequests.add(data);
        if ((data['revision'] as num?)?.round() !=
            (groups['revision'] as num?)?.round()) {
          request.response.statusCode = 409;
          await request.response.close();
          return;
        }
        final uid = data['uid']?.toString();
        final items = (groups['items'] as List)
            .whereType<Map>()
            .map((item) => Map<String, dynamic>.from(item))
            .toList();
        if (data['value'] == null) {
          items.removeWhere((item) => item['uid']?.toString() == uid);
        } else {
          final value = Map<String, dynamic>.from(
            data['value'] as Map<String, dynamic>,
          );
          final index = items.indexWhere(
            (item) => item['uid']?.toString() == uid,
          );
          if (index >= 0) {
            items[index] = {...items[index], ...value};
          } else {
            final nextUid = '${items.length + 1}';
            items.add({'uid': nextUid, 'type': 'group', ...value});
          }
        }
        groups = {
          'revision': ((data['revision'] as num?)?.round() ?? 0) + 1,
          'items': items,
        };
        return json({'groups': groups});
      }
      if (request.uri.path == '/v1/policy/qos' && request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        final data = jsonDecode(body) as Map<String, dynamic>;
        qosRequests.add(data);
        qos = {
          ...data,
          'revision': ((data['revision'] as num?)?.round() ?? 0) + 1,
        };
        return json({'qos': qos, 'qosActive': qos['enabled'] == true});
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
      if (request.uri.path == '/v1/adblock' && request.method == 'GET') {
        return json(adblock);
      }
      if (request.uri.path == '/v1/adblock' && request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        final data = jsonDecode(body) as Map<String, dynamic>;
        adblockRequests.add(data);
        final action = data['action']?.toString();
        if (action == 'dnsLogs') {
          final nowSec = DateTime.now().millisecondsSinceEpoch ~/ 1000;
          final search = (data['search'] ?? '').toString().toLowerCase();
          final rows = [
            {
              'ts': nowSec - 180,
              'mac': 'A8:8F:D9:54:3A:2E',
              'ip': '192.168.1.244',
              'domain': 'doubleclick.net',
              'action': 'block',
            },
            {
              'ts': nowSec - 60,
              'mac': '12:0B:E6:DE:42:35',
              'ip': '192.168.1.188',
              'domain': 'example.com',
              'action': 'allow',
            },
            {
              'ts': nowSec - 30,
              'mac': '12:0B:E6:DE:42:35',
              'ip': '192.168.1.188',
              'domain': 'cdn.example.com',
              'action': 'allow',
            },
          ]
              .where(
                (row) =>
                    search.isEmpty ||
                    row['domain']!.toString().contains(search),
              )
              .toList();
          return json({'rows': rows, 'more': false});
        }
        if (action == 'familyStatus') {
          return json({
            'native': true,
            'safeSearch': {
              'default': safeSearchDefault,
              'devices': <String, dynamic>{},
            },
          });
        }
        if (action == 'list') {
          final list = data['list']?.toString() ?? 'block';
          final search = (data['search'] ?? '').toString().toLowerCase();
          final source = switch (list) {
            'block' => adblockBlockList,
            'allow' => adblockAllowList,
            'normal' => adblockNormalList,
            'sub-1' => ['subscription.example'],
            _ => <String>[],
          };
          final entries = source
              .where((entry) => search.isEmpty || entry.contains(search))
              .toList();
          final page = (data['page'] as num?)?.round() ?? 0;
          final start = (page * 20).clamp(0, entries.length);
          final end = ((page + 1) * 20).clamp(0, entries.length);
          return json({
            'list': list,
            'page': page,
            'total': source.length,
            'matched': entries.length,
            'entries': entries.sublist(start, end),
          });
        }
        if (action == 'add' || action == 'decide') {
          final list = data['list']?.toString() ?? 'block';
          final domain = data['domain'].toString().toLowerCase();
          if (list == 'block' && !adblockBlockList.contains(domain)) {
            adblockBlockList.add(domain);
          }
          if ((list == 'allow' || action == 'decide') &&
              !adblockAllowList.contains(domain)) {
            adblockAllowList.add(domain);
          }
          if (action == 'decide' && list == 'block') {
            adblockAllowList.remove(domain);
          }
          if (action == 'decide' && list == 'allow') {
            adblockBlockList.remove(domain);
          }
          return json({'busy': false});
        }
        if (action == 'remove') {
          final list = data['list']?.toString() ?? 'block';
          final domain = data['domain'].toString().toLowerCase();
          if (list == 'block') adblockBlockList.remove(domain);
          if (list == 'allow') adblockAllowList.remove(domain);
          return json({'busy': false});
        }
        if (action == 'default' ||
            action == 'protect' ||
            action == 'encrypted') {
          adblock[action!] = data['value'] == 'on';
          return json({'busy': false});
        }
        if (action == 'safeSearch') {
          if (data['mac'] == 'default') {
            safeSearchDefault = data['value'] == 'on';
          }
          return json({'busy': false});
        }
        if (action == 'device') {
          final mac = data['mac'].toString().toUpperCase();
          final devices = Map<String, dynamic>.from(
            adblock['devices'] as Map,
          );
          if (data['value'] == 'inherit') {
            devices.remove(mac);
          } else {
            devices[mac] = data['value'];
          }
          adblock['devices'] = devices;
          return json({'busy': false});
        }
        if (action == 'disable' ||
            action == 'local' ||
            action == 'enable' ||
            action == 'subscriptions') {
          adblock['mode'] = switch (action) {
            'disable' => 'off',
            'local' => 'local',
            'subscriptions' => 'subscriptions',
            _ => 'normal',
          };
          return json({'busy': false});
        }
        if (action == 'reset') {
          adblock['stats'] = {
            'day': 0,
            'week': 0,
            'top': <dynamic>[],
            'devices': <dynamic>[],
            'recent': <dynamic>[],
          };
          return json({'busy': false});
        }
        if (action == 'subscribe') {
          final subs = (adblock['subscriptions'] as List)
              .map((item) => Map<String, dynamic>.from(item as Map))
              .toList();
          subs.add({
            'id': 'sub-${subs.length + 1}',
            'name': data['name'],
            'url': data['url'],
            'enabled': true,
            'count': 0,
            'updated': 1700000001000,
            'failed': null,
          });
          adblock['subscriptions'] = subs;
          return json({'busy': false});
        }
        if (action == 'pause' ||
            action == 'resume' ||
            action == 'refresh' ||
            action == 'unsubscribe') {
          final id = data['id']?.toString();
          final subs = (adblock['subscriptions'] as List)
              .map((item) => Map<String, dynamic>.from(item as Map))
              .where((item) {
                if (item['id'] != id) return true;
                if (action == 'unsubscribe') return false;
                if (action == 'pause') item['enabled'] = false;
                if (action == 'resume') item['enabled'] = true;
                return true;
              })
              .toList();
          adblock['subscriptions'] = subs;
          return json({'busy': false});
        }
        if (action == 'update') {
          adblock['updated'] = 1700000002000;
          return json({'busy': false});
        }
        return json({'ok': true});
      }
      if (request.uri.path == '/v1/localDns' && request.method == 'GET') {
        return json(localDns);
      }
      if (request.uri.path == '/v1/localDns' && request.method == 'POST') {
        expect(request.headers.value(alertMarkHeader), '1');
        final data = jsonDecode(body) as Map<String, dynamic>;
        dnsRequests.add(data);
        if ((data['revision'] as num?)?.round() !=
            (localDns['revision'] as num?)?.round()) {
          return json({'error': 'Refresh DNS settings'}, status: 409);
        }
        final records = (localDns['records'] as List)
            .map((item) => Map<String, dynamic>.from(item as Map))
            .toList();
        final index = data['index'];
        if (index == null) {
          records.add(Map<String, dynamic>.from(data['item'] as Map));
        } else if (index is int && index >= 0 && index < records.length) {
          if (data['item'] == null) {
            records.removeAt(index);
          } else {
            records[index] = Map<String, dynamic>.from(data['item'] as Map);
          }
        } else {
          return json({'error': 'Invalid DNS edit'}, status: 409);
        }
        localDns = {
          'revision': (localDns['revision'] as int) + 1,
          'records': records,
          'servers': localDns['servers'],
        };
        return json(localDns);
      }
      Map<String, dynamic> wgList(
        String role,
        Map<String, dynamic> settings,
        String? publicKey,
      ) {
        final peers = settings['peers'];
        final clientKey = settings['publicKey']?.toString() ?? '';
        final stats = role == 'server' && peers is List && peers.isNotEmpty
            ? <String, dynamic>{
                (peers.first as Map)['publicKey']: {
                  'last': 1700000000,
                  'rx': 2048,
                  'tx': 4096,
                },
              }
            : role == 'client' &&
                  settings['enabled'] == true &&
                  clientKey.isNotEmpty
            ? <String, dynamic>{
                clientKey: {'last': 1700000100, 'rx': 1234, 'tx': 5678},
              }
            : <String, dynamic>{};
        return {
          'settings': settings,
          'publicKey': publicKey,
          'running': settings['enabled'] == true,
          'recent': role == 'client' && settings['enabled'] == true,
          'stats': stats,
          'lan': '192.168.1.0/24',
          'dns': '192.168.1.1',
        };
      }

      if (request.uri.path == '/v1/wgServer') {
        if (request.method == 'GET') {
          return json(wgList('server', wgServer, wgServerPublicKey));
        }
        expect(request.headers.value(alertMarkHeader), '1');
        final data = jsonDecode(body) as Map<String, dynamic>;
        if ((data['revision'] as num?)?.round() !=
            (wgServer['revision'] as num?)?.round()) {
          return json({'error': 'Refresh WireGuard'}, status: 409);
        }
        final action = data['action']?.toString();
        final next = Map<String, dynamic>.from(wgServer);
        next['revision'] = (wgServer['revision'] as int) + 1;
        if (action == 'save') {
          final value = Map<String, dynamic>.from(data['value'] as Map);
          next['address'] = value['address'];
          next['listenPort'] = value['listenPort'];
          next['endpoint'] = value['endpoint'];
          wgServerPublicKey ??= base64Encode(List<int>.filled(32, 7));
        } else if (action == 'enable') {
          final enabled = data['value'] == true;
          if (enabled && (next['peers'] as List).isEmpty) {
            return json({'error': 'Add a peer before enabling'}, status: 409);
          }
          next['enabled'] = enabled;
        } else if (action == 'add') {
          final value = Map<String, dynamic>.from(data['value'] as Map);
          next['peers'] = [...(next['peers'] as List), value];
          if (next['enabled'] == true) next['enabled'] = false;
        } else if (action == 'remove') {
          final index = data['value'] as int;
          final peers = [...(next['peers'] as List)];
          if (index >= 0 && index < peers.length) peers.removeAt(index);
          next['peers'] = peers;
          if (peers.isEmpty) next['enabled'] = false;
        } else {
          return json({'error': 'Invalid server change'}, status: 409);
        }
        wgServer = next;
        return json(wgList('server', wgServer, wgServerPublicKey));
      }
      if (request.uri.path == '/v1/wgClient') {
        const routerPublicKey =
            'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=';
        if (request.method == 'GET') {
          return json(wgList('client', wgClient, routerPublicKey));
        }
        expect(request.headers.value(alertMarkHeader), '1');
        final data = jsonDecode(body) as Map<String, dynamic>;
        if ((data['revision'] as num?)?.round() !=
            (wgClient['revision'] as num?)?.round()) {
          return json({'error': 'Refresh WireGuard'}, status: 409);
        }
        final action = data['action']?.toString();
        final next = Map<String, dynamic>.from(wgClient);
        next['revision'] = (wgClient['revision'] as int) + 1;
        if (action == 'save') {
          if (wgClient['enabled'] == true) {
            return json({
              'error': 'Disconnect before editing and provide only public settings',
            }, status: 409);
          }
          final value = Map<String, dynamic>.from(data['value'] as Map);
          next.addAll(value);
        } else if (action == 'enable') {
          next['enabled'] = data['value'] == true;
        } else if (action == 'key') {
          // Fixture already exposes a stable router public key.
        } else {
          return json({'error': 'Invalid client change'}, status: 409);
        }
        wgClient = next;
        return json(wgList('client', wgClient, routerPublicKey));
      }
      if (request.uri.path == '/v1/policy/vpn-routes') {
        if (request.method == 'GET') {
          return json({
            'state': vpnRoutingState,
            'client': wgClient['enabled'] == true ? 'WireGuard' : null,
            'prefixes': wgClient['allowedIPs'],
            'applied': true,
          });
        }
        expect(request.headers.value(alertMarkHeader), '1');
        final data = jsonDecode(body) as Map<String, dynamic>;
        vpnRouteRequests.add(data);
        if ((data['revision'] as num?)?.round() !=
            (vpnRoutingState['revision'] as num?)?.round()) {
          return json({'error': 'Refresh and check VPN targets'}, status: 409);
        }
        vpnRoutingState = {
          'revision': (vpnRoutingState['revision'] as int) + 1,
          'defaultVpn': data['defaultVpn'] == true,
          'strictVPN': data['strictVPN'] == true,
          'rules': data['rules'] is List ? data['rules'] : <dynamic>[],
        };
        return json({
          'state': vpnRoutingState,
          'client': wgClient['enabled'] == true ? 'WireGuard' : null,
          'prefixes': wgClient['allowedIPs'],
          'applied': true,
        });
      }
      final flowsMatch = RegExp(
        r'^/v1/flows/([^/]+)(?:/(\d+))?$',
      ).firstMatch(request.uri.path);
      if (flowsMatch != null && request.method == 'GET') {
        final target = Uri.decodeComponent(flowsMatch.group(1)!).toUpperCase();
        final page = int.tryParse(flowsMatch.group(2) ?? '0') ?? 0;
        flowRequests.add('$target:$page');
        final rows = flowsByTarget[target == 'SELF' ? 'self' : target];
        if (rows == null) {
          request.response.statusCode = 404;
          await request.response.close();
          return;
        }
        const pageSize = 100;
        final start = page * pageSize;
        final slice = start >= rows.length
            ? <Map<String, dynamic>>[]
            : rows.sublist(
                start,
                (start + pageSize).clamp(0, rows.length).toInt(),
              );
        final nowSec = DateTime.now().millisecondsSinceEpoch ~/ 1000;
        final hour = (nowSec ~/ 3600) * 3600;
        return json({
          'days': 7,
          'summary': {
            'hourly': [
              {
                'start': hour,
                'upload': 1,
                'download': 2,
                'connections':
                  flowConnectionsByTarget[target == 'SELF' ? 'self' : target] ??
                  rows.length,
              },
            ],
            'daily': <dynamic>[],
          },
          'more': start + pageSize < rows.length,
          'flows': slice,
          'checkedAt': nowSec,
          'live': true,
          'addresses': ['192.168.1.188'],
          'records': rows.length,
        });
      }
      final trafficMatch = RegExp(
        r'^/v1/traffic/(\d+)/([^/]+)/(.+)$',
      ).firstMatch(request.uri.path);
      if (trafficMatch != null && request.method == 'GET') {
        final hours = int.tryParse(trafficMatch.group(1)!) ?? 24;
        final kind = trafficMatch.group(2)!;
        final name = Uri.decodeComponent(trafficMatch.group(3)!);
        trafficRequests.add('$hours:$kind:$name');
        final nowSec = DateTime.now().millisecondsSinceEpoch ~/ 1000;
        final points = [3, 2, 1].map((index) {
          return {
            'at': nowSec - index * 3600,
            'upload': 100 * (4 - index),
            'download': 1000 * (4 - index),
          };
        }).toList();
        return json({
          'start': nowSec - hours * 3600,
          'end': nowSec,
          'step': 3600,
          'total': {'upload': 600, 'download': 6000},
          'points': points,
          'top': <dynamic>[],
        });
      }
      final appUsageMatch = RegExp(
        r'^/v1/app-usage/(\d+)/(.+)$',
      ).firstMatch(request.uri.path);
      if (appUsageMatch != null && request.method == 'GET') {
        return json({
          'start': 0,
          'end': 0,
          'apps': [
            {
              'id': 'web',
              'name': 'Web Browsing',
              'category': 'Web',
              'upload': 300,
              'download': 4000,
              'connections': 5,
              'minutes': 10,
            },
            {
              'id': 'video',
              'name': 'Video',
              'category': 'Streaming',
              'upload': 100,
              'download': 9000,
              'connections': 2,
              'minutes': 30,
            },
          ],
          'saved': <dynamic>[],
        });
      }
      if (request.uri.path == '/v1/addressing') {
        if (request.method == 'GET') return json(addressingState);
        expect(request.headers.value(alertMarkHeader), '1');
        final data = jsonDecode(body) as Map<String, dynamic>;
        addressingRequests.add(data);
        if ((data['revision'] as num?)?.round() !=
            (addressingState['revision'] as num?)?.round()) {
          return json({'error': 'Refresh addressing'}, status: 409);
        }
        final kind = data['kind']?.toString() ?? '';
        if (kind != 'reservations' && kind != 'routes') {
          return json({'error': 'Invalid addressing edit'}, status: 400);
        }
        final list = (addressingState[kind] as List)
            .map((item) => Map<String, dynamic>.from(item as Map))
            .toList();
        final index = data['index'];
        if (index == null) {
          final item = Map<String, dynamic>.from(data['item'] as Map);
          if (kind == 'routes') item['active'] = true;
          list.add(item);
        } else if (index is int && index >= 0 && index < list.length) {
          list.removeAt(index);
        } else {
          return json({'error': 'Invalid removal'}, status: 400);
        }
        addressingState = {
          ...addressingState,
          'revision': (addressingState['revision'] as int) + 1,
          kind: list,
        };
        return json(addressingState);
      }
      if (request.uri.path == '/v1/vlans' && request.method == 'GET') {
        return json(vlansState);
      }
      if (request.uri.path == '/v1/policy/routes') {
        if (request.method == 'GET') {
          return json({
            'state': policyRoutesState,
            'vlans': [
              {'vid': 20, 'name': 'IoT'},
            ],
            'backup': standbyState['backup'],
            'health': null,
          });
        }
        expect(request.headers.value(alertMarkHeader), '1');
        final data = jsonDecode(body) as Map<String, dynamic>;
        policyRouteRequests.add(data);
        if ((data['revision'] as num?)?.round() !=
            (policyRoutesState['revision'] as num?)?.round()) {
          return json({'error': 'Invalid WAN preference'}, status: 409);
        }
        policyRoutesState = {
          'revision': (policyRoutesState['revision'] as int) + 1,
          'rules': data['rules'],
        };
        return json({
          'state': policyRoutesState,
          'vlans': <dynamic>[],
          'backup': standbyState['backup'],
          'health': null,
        });
      }
      if (request.uri.path == '/v1/standby' && request.method == 'GET') {
        return json(standbyState);
      }
      if (request.uri.path == '/v1/wan-web') {
        if (request.method == 'GET') return json(wanWebState);
        final data = jsonDecode(body) as Map<String, dynamic>;
        wanWebState = {'enabled': data['enabled'] == true, 'address': null};
        return json(wanWebState);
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
          'uptime': 12345,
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
    try {
      final routerId = state.selectedRouter?.id;
      if (routerId != null) await cache.waitForPendingWrites(routerId);
    } catch (_) {}
    try {
      await directory.delete(recursive: true);
    } on FileSystemException {
      // Optional unawaited snapshot writes may have already removed it.
    }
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
    expect(data['rulesCount'], 2);
    expect(data['notificationCount'], 3);
    expect(data['deviceCount'], 1);
    expect(data['flowProvider'], OpenwallaFlowProvider.netify);
    expect(
      (data['flowSummary'] as OpenwallaFlowSummary).provider,
      OpenwallaFlowProvider.netify,
    );
    expect((data['flowSummary'] as OpenwallaFlowSummary).count, 1);
    expect(data['netifyFlowCount'], 1);
    expect(data['quarantinedMacs'], contains('20:6D:31:31:56:D4'));
    expect(data['pingSamples'], hasLength(48));
    final sysInfo = data['sysInfo'] as Map;
    expect(sysInfo['cpuUsagePercent'], 19);
    expect(sysInfo['load'], [0.4, 0.3, 0.2]);
    expect(sysInfo['memoryTotal'], 1000000000);
    expect(sysInfo['memoryFree'], 620000000);
    expect((sysInfo['memory'] as Map)['total'], 1000000000);
    expect((sysInfo['memory'] as Map)['free'], 620000000);
    expect(sysInfo['uptime'], 12345);
    final metrics = SystemResourceMetrics.fromRouterData(
      Map<String, dynamic>.from(sysInfo),
    );
    expect(metrics.cpuUsagePercent, closeTo(19, 0.01));
    expect(metrics.memoryUsagePercent, closeTo(38, 0.01));
    expect(metrics.load1m, closeTo(0.4, 0.001));
    expect(metrics.uptimeSeconds, 12345);
    final interfaceRows = (data['interfaceDump'] as Map)['interface'] as List;
    expect(interfaceRows, hasLength(3));
    final vlanRow = interfaceRows
        .whereType<Map>()
        .firstWhere((row) => row['interface'] == 'fwv20');
    expect(vlanRow['firewalla_type'], 'lan');
    expect(data['ethernetPorts'], [
      {'name': 'lan0', 'label': 'LAN (lan0)', 'up': true},
      {'name': 'wan0', 'label': 'WAN (wan0)', 'up': true},
    ]);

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

    await state.saveClientStaticIpReservation(
      pixel,
      staticIpEnabled: true,
      staticIpAddress: '192.168.1.50',
    );
    expect(addressingState['reservations'], [
      {'lan': 'lan0', 'mac': '12:0B:E6:DE:42:35', 'ip': '192.168.1.50'},
    ]);
    clients = await state.fetchClientsForSelectedRouter();
    expect(
      clients
          .firstWhere((c) => c.macAddress == '12:0B:E6:DE:42:35')
          .staticIpAddress,
      '192.168.1.50',
    );

    await state.saveClientStaticIpReservation(
      clients.firstWhere((c) => c.macAddress == '12:0B:E6:DE:42:35'),
      staticIpEnabled: true,
      staticIpAddress: '192.168.1.51',
    );
    expect(addressingRequests.length, 3);
    expect(addressingRequests[1]['item'], isNull);
    expect(addressingRequests.last['item'], {
      'lan': 'lan0',
      'mac': '12:0B:E6:DE:42:35',
      'ip': '192.168.1.51',
    });
    expect(addressingState['reservations'], [
      {'lan': 'lan0', 'mac': '12:0B:E6:DE:42:35', 'ip': '192.168.1.51'},
    ]);

    await state.saveClientStaticIpReservation(
      clients.firstWhere((c) => c.macAddress == '12:0B:E6:DE:42:35'),
      staticIpEnabled: false,
      staticIpAddress: '',
    );
    expect(addressingState['reservations'], isEmpty);
    clients = await state.fetchClientsForSelectedRouter();
    expect(
      clients
          .firstWhere((c) => c.macAddress == '12:0B:E6:DE:42:35')
          .staticIpAddress,
      isNull,
    );

    await expectLater(
      state.saveClientStaticIpReservation(
        pixel,
        staticIpEnabled: true,
        staticIpAddress: 'not-an-ip',
      ),
      throwsA(isA<ArgumentError>()),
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

  test('Firewalla quarantine pending, approve, revoke and release', () async {
    autoPending = ['02:00:00:00:00:55'];
    savedNames = {'02:00:00:00:00:55': 'Lobby Camera'};
    await login();

    var snapshot = await state.fetchQuarantineSnapshot();
    expect(snapshot.pendingDevices, hasLength(1));
    final pending = snapshot.pendingDevices.single;
    expect(pending.macAddress, '02:00:00:00:00:55');
    expect(pending.displayName, 'Lobby Camera');

    await state.approveQuarantinedDevice(pending);
    expect(autoPending, isEmpty);
    expect(autoApproved, contains('02:00:00:00:00:55'));
    snapshot = await state.fetchQuarantineSnapshot();
    expect(snapshot.pendingDevices, isEmpty);
    expect(
      snapshot.approvedDevices.any(
        (client) =>
            client.macAddress == '02:00:00:00:00:55' &&
            client.displayName == 'Lobby Camera',
      ),
      isTrue,
    );

    final approved = snapshot.approvedDevices.firstWhere(
      (client) => client.macAddress == '02:00:00:00:00:55',
    );
    await state.revokeQuarantinedDevice(approved);
    expect(autoApproved, isNot(contains('02:00:00:00:00:55')));
    expect(autoPending, contains('02:00:00:00:00:55'));

    final client = Client(
      ipAddress: '192.168.1.244',
      macAddress: 'A8:8F:D9:54:3A:2E',
      hostname: 'Bens-Air',
    );
    await state.setClientInternetBlocked(client, true);
    expect(blocked, contains('A8:8F:D9:54:3A:2E'));
    await state.setFirewallaDeviceQuarantined(client, true);
    expect(quarantined, contains('A8:8F:D9:54:3A:2E'));
    snapshot = await state.fetchQuarantineSnapshot();
    expect(
      snapshot.devices.any((item) => item.macAddress == 'A8:8F:D9:54:3A:2E'),
      isTrue,
    );

    await state.releaseQuarantinedDevice(client);
    expect(quarantined, isNot(contains('A8:8F:D9:54:3A:2E')));
    expect(
      blocked,
      contains('A8:8F:D9:54:3A:2E'),
      reason: 'quarantine release preserves an independent internet block',
    );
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

  test('Firewalla firewall rules map and toggle/delete through policy API', () async {
    await login();

    var rules = await state.fetchFirewallRules();
    expect(rules, hasLength(2));
    final first = rules.firstWhere((rule) => rule.section == '1');
    expect(first.name, startsWith('openwalla_'));
    expect(first.isOpenwallaRule, isTrue);
    expect(first.sourceIp, 'A8:8F:D9:54:3A:2E');
    expect(first.destination, 'ads.example.com');
    expect(first.action, 'DROP');
    expect(first.enabled, isTrue);
    expect(rules.firstWhere((rule) => rule.section == '2').enabled, isFalse);

    await state.setFirewallRuleEnabled(first, false);
    expect(ruleRequests.last['revision'], 0);
    expect(ruleRequests.last['uid'], '1');
    expect((ruleRequests.last['value'] as Map)['disabled'], isTrue);
    rules = await state.fetchFirewallRules();
    expect(rules.firstWhere((rule) => rule.section == '1').enabled, isFalse);

    await state.deleteFirewallRule(first);
    expect(ruleRequests.last['value'], isNull);
    rules = await state.fetchFirewallRules();
    expect(rules.map((rule) => rule.section), isNot(contains('1')));
    expect(await state.fetchFirewallRuleCount(), 1);
    expect(await state.fetchPortForwards(), isEmpty);

    await expectLater(
      state.addPortForward(
        name: 'Test',
        sourceZone: 'wan',
        externalPort: '8080',
        protocol: 'tcp',
        destinationZone: 'lan',
        destinationIp: '192.168.1.10',
        internalPort: '80',
      ),
      throwsA(isA<StateError>()),
    );
  });

  test('Firewalla Smart Queue maps to policy QoS', () async {
    await login();

    final interfaces = await state.fetchSqmWanInterfaces();
    expect(interfaces.map((item) => item.name), ['wan0']);

    var queues = await state.fetchSqmQueues();
    expect(queues, hasLength(1));
    expect(queues.single.enabled, isFalse);
    expect(queues.single.interfaceName, 'wan0');
    expect(queues.single.downloadKbps, 0);

    await state.saveSqmQueue(
      const OpenwrtSqmQueue(
        section: 'firewalla_qos',
        enabled: true,
        interfaceName: 'wan0',
        downloadKbps: 50000,
        uploadKbps: 10000,
        qdisc: 'cake',
        script: 'piece_of_cake.qos',
        debugLogging: false,
        verbosity: '5',
      ),
    );
    expect(qosRequests.last['enabled'], isTrue);
    expect(qosRequests.last['download'], 50);
    expect(qosRequests.last['upload'], 10);
    expect(qosRequests.last['rules'], isEmpty);
    expect(qosRequests.last.containsKey('mode'), isFalse);

    expect(await state.fetchFirewallaQosMode(), 'default');
    await state.saveFirewallaQosMode('speed');
    expect(await state.fetchFirewallaQosMode(), 'speed');
    expect(qosRequests, hasLength(1));

    queues = await state.fetchSqmQueues();
    expect(queues.single.enabled, isTrue);
    expect(queues.single.downloadKbps, 50000);
    expect(queues.single.uploadKbps, 10000);

    await expectLater(
      state.saveSqmQueue(
        const OpenwrtSqmQueue(
          section: 'firewalla_qos',
          enabled: true,
          interfaceName: 'wan0',
          downloadKbps: 0,
          uploadKbps: 0,
          qdisc: 'cake',
          script: 'piece_of_cake.qos',
          debugLogging: false,
          verbosity: '5',
        ),
      ),
      throwsA(isA<StateError>()),
    );
  });

  test('Firewalla device schedules map to host schedule endpoint', () async {
    await login();

    var list = await state.fetchDeviceSchedules();
    expect(list, hasLength(1));
    expect(list.single.name, 'Pixel-9a');
    expect(list.single.startTime, '21:00');
    expect(list.single.endTime, '07:00');
    expect(list.single.enabled, isTrue);
    expect(list.single.macAddresses, ['12:0B:E6:DE:42:35']);

    await state.saveDeviceSchedule(
      const OpenwallaDeviceSchedule(
        id: 0,
        name: 'Homework',
        startTime: '22:00',
        endTime: '06:00',
        enabled: true,
        macAddresses: ['A8:8F:D9:54:3A:2E', '20:6D:31:31:56:D4'],
      ),
    );
    expect(scheduleRequests, hasLength(2));
    final payload = scheduleRequests.first['schedule'] as Map;
    expect(payload['zone'], 'UTC');
    final window = (payload['windows'] as List).single as Map;
    expect(window['mode'], 'bedtime');
    expect(window['days'], [0, 1, 2, 3, 4, 5, 6]);
    expect(window['start'], '22:00');
    expect(window['end'], '06:00');

    list = await state.fetchDeviceSchedules();
    expect(list, hasLength(3));
    expect(
      list.map((entry) => entry.macAddresses.single),
      contains('20:6D:31:31:56:D4'),
    );

    await state.deleteDeviceSchedule(list.last);
    expect(scheduleRequests.last['schedule'], isNull);
    list = await state.fetchDeviceSchedules();
    expect(list, hasLength(2));

    await expectLater(
      state.pauseDeviceSchedule(list.first, const Duration(minutes: 30)),
      throwsA(isA<StateError>()),
    );
    await expectLater(
      state.resumeDeviceSchedule(list.first),
      throwsA(isA<StateError>()),
    );
  });

  test('Firewalla parental profiles map to groups API', () async {
    await login();

    expect(await state.hasParentalControlsSupport(), isTrue);
    var profiles = await state.fetchParentalProfiles();
    expect(profiles, hasLength(1));
    var kids = profiles!.single;
    expect(kids.id, '1');
    expect(kids.name, 'Kids');
    expect(kids.macAddresses, ['A8:8F:D9:54:3A:2E']);
    expect(kids.isPaused, isFalse);
    expect(kids.schedule?.activeDays, {
      ScheduleDay.monday,
      ScheduleDay.tuesday,
      ScheduleDay.wednesday,
      ScheduleDay.thursday,
      ScheduleDay.friday,
    });
    expect(kids.schedule?.blockHour, 21);
    expect(kids.schedule?.resumeHour, 7);

    final saved = await state.saveParentalProfile(
      profile: const ParentalProfile(
        id: 'new-profile',
        name: 'Teens',
        icon: 'group',
        color: '#2563EB',
        macAddresses: ['20:6D:31:31:56:D4'],
        schedule: TimeSchedule(
          activeDays: {ScheduleDay.saturday, ScheduleDay.sunday},
          blockHour: 22,
          blockMinute: 0,
          resumeHour: 8,
          resumeMinute: 0,
        ),
      ),
    );
    expect(saved, isTrue);
    expect(groupRequests.last['uid'], isNull);
    final value = groupRequests.last['value'] as Map;
    expect(value['name'], 'Teens');
    expect(value['members'], ['20:6D:31:31:56:D4']);
    expect(value['blocked'], isFalse);
    final window = ((value['schedule'] as Map)['windows'] as List).single as Map;
    expect(window['start'], '22:00');
    expect(window['end'], '08:00');
    expect((window['days'] as List).toSet(), {0, 6});

    profiles = await state.fetchParentalProfiles();
    expect(profiles!.map((profile) => profile.name), contains('Teens'));

    expect(await state.setParentalProfilePause('1', paused: true), isTrue);
    expect(groupRequests.last['uid'], '1');
    expect((groupRequests.last['value'] as Map)['blocked'], isTrue);
    expect((groupRequests.last['value'] as Map)['name'], 'Kids');
    profiles = await state.fetchParentalProfiles();
    kids = profiles!.firstWhere((profile) => profile.id == '1');
    expect(kids.isPaused, isTrue);

    expect(await state.deleteParentalProfile(profileId: '1'), isTrue);
    expect(groupRequests.last['value'], isNull);
    profiles = await state.fetchParentalProfiles();
    expect(profiles!.map((profile) => profile.id), isNot(contains('1')));

    expect(
      await state.applyParentalProfileDns(
        profileId: '1',
        macAddresses: const [],
        dnsServers: null,
      ),
      isTrue,
    );
    expect(await state.fetchParentalActivity(), isEmpty);
    expect(await state.clearParentalActivity(), isTrue);
  });

  test('Firewalla local DNS records map to /v1/localDns', () async {
    await login();

    var entries = await state.fetchDnsHostEntries();
    final localEntries = entries
        .where((entry) => entry.section.startsWith('firewalla:'))
        .toList();
    expect(localEntries, hasLength(1));
    expect(localEntries.single.section, 'firewalla:0');
    expect(localEntries.single.hostname, 'printer.home.arpa');
    expect(localEntries.single.ipAddress, '192.168.1.10');
    final blockedEntries = entries
        .where((entry) => entry.section.startsWith('firewalla-block:'))
        .toList();
    expect(blockedEntries.single.section, 'firewalla-block:ads.example.com');
    expect(blockedEntries.single.ipAddress, '127.0.0.1');

    await state.saveDnsHostEntry(
      const OpenwrtDnsHostEntry(
        section: '',
        hostname: 'nas.home.arpa',
        ipAddress: '192.168.1.20',
      ),
    );
    expect(dnsRequests.last['index'], isNull);
    expect(dnsRequests.last['item'], {
      'name': 'nas.home.arpa',
      'ip': '192.168.1.20',
    });
    entries = await state.fetchDnsHostEntries();
    expect(
      entries
          .where((entry) => entry.section.startsWith('firewalla:'))
          .map((entry) => entry.hostname),
      ['printer.home.arpa', 'nas.home.arpa'],
    );

    await state.saveDnsHostEntry(
      const OpenwrtDnsHostEntry(
        section: 'firewalla:0',
        hostname: 'printer2.home.arpa',
        ipAddress: '192.168.1.11',
      ),
    );
    expect(dnsRequests[dnsRequests.length - 2]['item'], isNull);
    expect(dnsRequests.last['item'], {
      'name': 'printer2.home.arpa',
      'ip': '192.168.1.11',
    });
    entries = await state.fetchDnsHostEntries();
    expect(
      entries
          .where((entry) => entry.section.startsWith('firewalla:'))
          .map((entry) => entry.hostname),
      ['nas.home.arpa', 'printer2.home.arpa'],
    );

    final firstLocal = entries.firstWhere(
      (entry) => entry.section.startsWith('firewalla:'),
    );
    await state.deleteDnsHostEntry(firstLocal.section);
    entries = await state.fetchDnsHostEntries();
    final remainingLocal = entries
        .where((entry) => entry.section.startsWith('firewalla:'))
        .toList();
    expect(remainingLocal, hasLength(1));
    expect(remainingLocal.single.hostname, 'printer2.home.arpa');
  });

  test('Firewalla DNS blocked-domain list maps to /v1/adblock block actions', () async {
    await login();
    var entries = await state.fetchDnsHostEntries();
    expect(
      entries.any((entry) => entry.section == 'firewalla-block:ads.example.com'),
      isTrue,
    );

    await state.saveDnsHostEntry(
      const OpenwrtDnsHostEntry(
        section: '',
        hostname: 'tracker.test',
        ipAddress: '127.0.0.1',
      ),
    );
    expect(adblockRequests.last['action'], 'add');
    expect(adblockRequests.last['list'], 'block');
    expect(adblockRequests.last['domain'], 'tracker.test');
    entries = await state.fetchDnsHostEntries();
    expect(
      entries.any((entry) => entry.section == 'firewalla-block:tracker.test'),
      isTrue,
    );

    await state.deleteDnsHostEntry('firewalla-block:tracker.test');
    expect(adblockRequests.last['action'], 'remove');
    expect(adblockRequests.last['domain'], 'tracker.test');
    entries = await state.fetchDnsHostEntries();
    expect(
      entries.any((entry) => entry.section == 'firewalla-block:tracker.test'),
      isFalse,
    );
  });

  test('Firewalla services and firewall overview map to diagnostics/snapshot', () async {
    await login();

    final services = await state.fetchOpenwallaServices();
    expect(services, hasLength(1));
    expect(services.single.name, 'firewalla-main');
    expect(services.single.label, 'Firewalla Main');
    expect(services.single.category, 'Firewalla');
    expect(services.single.installed, isTrue);
    expect(services.single.running, isTrue);
    expect(services.single.statusText, 'active · restarts: 0');

    await expectLater(
      state.setOpenwallaServiceEnabled('firewalla-main', false),
      throwsA(isA<StateError>()),
    );
    await expectLater(
      state.runOpenwallaServiceAction('firewalla-main', action: 'restart'),
      throwsA(isA<StateError>()),
    );

    final overview = await state.fetchFirewallOverview();
    expect(overview.zones.map((zone) => zone.name), ['lan', 'wan']);
    expect(overview.zones.first.networks, contains('lan0'));
    expect(overview.zones.last.networks, contains('wan0'));
    expect(overview.zones.last.masquerading, isTrue);

    await expectLater(
      state.updateFirewallZone(
        zone: overview.zones.first,
        networks: const ['lan0'],
        input: 'ACCEPT',
        output: 'ACCEPT',
        forward: 'ACCEPT',
        masquerading: false,
        mtuFix: false,
      ),
      throwsA(isA<StateError>()),
    );

    expect(await state.fetchTopCpuProcesses(), isEmpty);
    expect(await state.fetchTopMemoryProcesses(), isEmpty);
  });

  test('Firewalla AdBlock settings, reports and exclusions', () async {
    await login();

    expect(
      (await state.getOpenwrtFeatureStatus(OpenwrtFeature.adblock)).installed,
      isTrue,
    );
    expect(
      (await state.getOpenwrtFeatureStatus(OpenwrtFeature.tor)).installed,
      isFalse,
    );

    var settings = await state.fetchAdblockSettings();
    expect(settings.installed, isTrue);
    expect(settings.enabled, isTrue);
    expect(settings.safeSearch, isFalse);
    expect(settings.reportEnabled, isTrue);
    expect(settings.selectedFeeds, ['sub-1']);
    expect(settings.serviceStatus, 'running');

    await state.saveAdblockSettings(
      settings.copyWith(enabled: false, safeSearch: true),
    );
    expect(adblockRequests.any((r) => r['action'] == 'default' && r['value'] == 'off'), isTrue);
    expect(
      adblockRequests.any(
        (r) =>
            r['action'] == 'safeSearch' &&
            r['mac'] == 'default' &&
            r['value'] == 'on',
      ),
      isTrue,
    );
    settings = await state.fetchAdblockSettings();
    expect(settings.enabled, isFalse);
    expect(settings.safeSearch, isTrue);

    final report = await state.fetchAdblockReport(limit: 10);
    expect(report, isNotNull);
    expect(report!.total, 42);
    expect(report.blocked, 1);
    expect(report.allowed, 2);
    expect(report.requests, hasLength(3));
    expect(report.requests.any((row) => row.domain == 'doubleclick.net' && row.isBlocked), isTrue);
    expect(report.requests.first.mac, 'A8:8F:D9:54:3A:2E');
    expect(report.hours, isNotEmpty);

    final filtered = await state.fetchAdblockReport(search: 'example', limit: 10);
    expect(filtered!.requests, hasLength(2));
    expect(filtered.total, 42);

    await state.setAdblockReportBackend('tcpdump');
    await expectLater(
      state.setAdblockReportBackend('dnsmasq'),
      throwsA(isA<StateError>()),
    );

    var exclusions = await state.fetchAdblockExclusions();
    expect(exclusions.supported, isTrue);
    expect(exclusions.enabled, isTrue);
    expect(exclusions.macs, ['20:6d:31:31:56:d4']);
    expect(exclusions.ipv4, '1.1.1.1');

    await state.saveAdblockExclusions(
      macs: {'a8:8f:d9:54:3a:2e'},
      ipv4: '1.1.1.1',
      ipv6: '2606:4700:4700::1111',
    );
    expect(
      adblockRequests.any(
        (r) =>
            r['action'] == 'device' &&
            r['mac'] == 'A8:8F:D9:54:3A:2E' &&
            r['value'] == 'off',
      ),
      isTrue,
    );
    expect(
      adblockRequests.any(
        (r) =>
            r['action'] == 'device' &&
            r['mac'] == '20:6D:31:31:56:D4' &&
            r['value'] == 'inherit',
      ),
      isTrue,
    );
    exclusions = await state.fetchAdblockExclusions();
    expect(exclusions.macs, ['a8:8f:d9:54:3a:2e']);

    await expectLater(
      state.saveAdblockExclusions(
        macs: {'invalid'},
        ipv4: '1.1.1.1',
        ipv6: '',
      ),
      throwsA(isA<ArgumentError>()),
    );
  });

  test('Firewalla AdBlock modes, settings, lists and subscriptions', () async {
    await login();

    var stateNow = await state.fetchFirewallaAdblockState();
    expect(stateNow.mode, 'normal');
    expect(stateNow.active, isTrue);
    expect(stateNow.live, isTrue);
    expect(stateNow.native, isTrue);
    expect(stateNow.capturing, isTrue);
    expect(stateNow.blockedRules, 123);
    expect(stateNow.defaultFilter, isTrue);
    expect(stateNow.protect, isTrue);
    expect(stateNow.encrypted, isFalse);
    expect(stateNow.devices['20:6D:31:31:56:D4'], 'off');
    expect(stateNow.subscriptions.single.name, 'AdGuard');
    expect(stateNow.stats.day, 42);
    expect(stateNow.stats.week, 100);
    expect(stateNow.stats.top.single.domain, 'ads.example.com');
    expect(stateNow.stats.devices.single.hits, 3);
    expect(stateNow.stats.recent.single.domain, 'ads.example.com');

    stateNow = await state.setFirewallaAdblockMode('local');
    expect(adblockRequests.last['action'], 'local');
    expect(stateNow.mode, 'local');
    stateNow = await state.setFirewallaAdblockMode('off');
    expect(adblockRequests.last['action'], 'disable');
    expect(stateNow.mode, 'off');

    stateNow = await state.setFirewallaAdblockOption('protect', false);
    expect(
      adblockRequests.any(
        (request) =>
            request['action'] == 'protect' && request['value'] == 'off',
      ),
      isTrue,
    );
    expect(stateNow.protect, isFalse);
    stateNow = await state.setFirewallaAdblockOption('encrypted', true);
    expect(stateNow.encrypted, isTrue);

    stateNow = await state.setFirewallaAdblockDeviceOverride(
      'A8:8F:D9:54:3A:2E',
      'on',
    );
    expect(stateNow.devices['A8:8F:D9:54:3A:2E'], 'on');

    final page = await state.fetchFirewallaAdblockList(
      'block',
      search: 'ads',
      page: 0,
    );
    expect(page.entries, ['ads.example.com']);
    expect(page.remote, isFalse);
    await state.addFirewallaAdblockDomain('block', 'tracker.test');
    expect(adblockBlockList, contains('tracker.test'));
    await state.removeFirewallaAdblockDomain('block', 'tracker.test');
    expect(adblockBlockList, isNot(contains('tracker.test')));
    await state.decideFirewallaAdblockDomain('allow', 'allowed.test');
    expect(adblockAllowList, contains('allowed.test'));

    stateNow = await state.subscribeFirewallaAdblock(
      'New List',
      'https://example.org/new.txt',
    );
    expect(stateNow.subscriptions, hasLength(2));
    stateNow = await state.firewallaAdblockSubscriptionAction(
      'pause',
      'sub-2',
    );
    expect(stateNow.subscriptions.last.enabled, isFalse);
    stateNow = await state.firewallaAdblockSubscriptionAction(
      'resume',
      'sub-2',
    );
    expect(stateNow.subscriptions.last.enabled, isTrue);
    stateNow = await state.firewallaAdblockSubscriptionAction(
      'unsubscribe',
      'sub-2',
    );
    expect(stateNow.subscriptions, hasLength(1));
    await state.updateFirewallaAdblockLists();
    expect(adblockRequests.last['action'], 'update');

    stateNow = await state.resetFirewallaAdblockStats();
    expect(adblockRequests.last['action'], 'reset');
    expect(stateNow.stats.day, 0);
  });

  test('Firewalla WireGuard server settings and peer profiles', () async {
    await login();

    expect(
      (await state.getOpenwrtFeatureStatus(OpenwrtFeature.wireguard)).installed,
      isTrue,
    );

    var settings = await state.fetchWireGuardServerSettings();
    expect(settings.installed, isTrue);
    expect(settings.configured, isFalse);
    expect(settings.enabled, isFalse);
    expect(settings.interfaceName, 'fwgs0');
    expect(settings.listenPort, 51820);
    expect(settings.vpnAddress, '10.189.0.1/24');
    expect(settings.publicKey, isEmpty);
    expect(settings.endpoint, isEmpty);
    expect(settings.running, isFalse);
    expect(settings.lanNetwork, '192.168.1.0/24');
    expect(settings.dns, '192.168.1.1');
    expect(await state.fetchFirewallaWanIpv4(), '192.0.2.10');

    await state.saveWireGuardServerSettings(
      const WireGuardServerSettings(
        installed: true,
        configured: false,
        enabled: true,
        interfaceName: 'fwgs0',
        listenPort: 51821,
        vpnAddress: '10.200.0.1/24',
        internalIpAddress: '',
        publicKey: '',
        endpoint: 'vpn.example.com',
      ),
    );
    expect(wgServer['endpoint'], 'vpn.example.com');
    settings = await state.fetchWireGuardServerSettings();
    expect(settings.configured, isTrue);
    expect(settings.enabled, isFalse, reason: 'needs a peer before enabling');
    expect(settings.listenPort, 51821);
    expect(settings.vpnAddress, '10.200.0.1/24');
    expect(settings.endpoint, 'vpn.example.com');
    expect(settings.publicKey, isNotEmpty);
    final serverPublicKey = settings.publicKey;

    await state.createWireGuardServerProfile(
      interfaceName: 'fwgs0',
      name: 'Phone',
      address: '10.200.0.2/32',
      endpoint: 'vpn.example.com',
      dns: '10.200.0.1',
      allowedIps: '0.0.0.0/0',
    );
    expect(wgServer['peers'], hasLength(1));
    final peer = (wgServer['peers'] as List).single as Map;
    expect(peer['name'], 'Phone');
    expect(peer['ip'], '10.200.0.2');
    expect(peer['internet'], isTrue);
    expect(peer['publicKey'], isNot(serverPublicKey));

    final profiles = await state.fetchWireGuardServerProfiles();
    expect(profiles, hasLength(1));
    final profile = profiles.single;
    expect(profile.section, 'firewalla:0');
    expect(profile.name, 'Phone');
    expect(profile.address, '10.200.0.2/32');
    expect(profile.endpoint, 'vpn.example.com');
    expect(profile.dns, '10.200.0.1');
    expect(profile.privateKey, isNotEmpty);
    expect(profile.publicKey, peer['publicKey']);
    expect(profile.serverPublicKey, serverPublicKey);
    expect(profile.internet, isTrue);
    expect(profile.accessLabel, 'LAN + internet');
    expect(profile.allowedIps, '0.0.0.0/0');
    expect(profile.lastHandshake, 1700000000);
    expect(profile.rxBytes, 2048);
    expect(profile.txBytes, 4096);
    expect(profile.config, contains('PrivateKey = ${profile.privateKey}'));
    expect(profile.config, contains('PublicKey = $serverPublicKey'));
    expect(profile.config, contains('Endpoint = vpn.example.com:51821'));

    await state.saveWireGuardServerSettings(
      WireGuardServerSettings(
        installed: settings.installed,
        configured: settings.configured,
        enabled: true,
        interfaceName: settings.interfaceName,
        listenPort: settings.listenPort,
        vpnAddress: settings.vpnAddress,
        internalIpAddress: settings.internalIpAddress,
        publicKey: settings.publicKey,
        endpoint: settings.endpoint,
      ),
    );
    settings = await state.fetchWireGuardServerSettings();
    expect(settings.enabled, isTrue);

    final profileStorageKey =
        'firewalla_wg_profile:${serverPublicKey}_${peer['publicKey']}';
    expect(await state.secureRead(profileStorageKey), isNotNull);
    await state.deleteWireGuardServerProfile('firewalla:0');
    expect(wgServer['peers'], isEmpty);
    expect(wgServer['enabled'], isFalse);
    expect(await state.fetchWireGuardServerProfiles(), isEmpty);
    expect(await state.secureRead(profileStorageKey), isNull);
  });

  test('Firewalla WireGuard client settings map to public API fields', () async {
    await login();
    const peerKey = 'CAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAg=';

    var settings = await state.fetchWireGuardClientSettings();
    expect(settings.installed, isTrue);
    expect(settings.configured, isFalse);
    expect(settings.enabled, isFalse);
    expect(settings.interfaceName, 'fwgc0');

    await state.saveWireGuardClientSettings(
      const WireGuardClientSettings(
        installed: true,
        configured: true,
        enabled: true,
        interfaceName: 'fwgc0',
        address: '10.64.0.2/32',
        dns: '10.64.0.1',
        privateKey: 'local-display-key',
        peerPublicKey: peerKey,
        presharedKey: '',
        endpointHost: 'vpn.example.com',
        endpointPort: 51821,
        allowedIps: '0.0.0.0/0, ::/0',
        persistentKeepalive: 25,
        routeAllowedIps: true,
      ),
    );
    expect(wgClient['address'], '10.64.0.2');
    expect(wgClient['endpoint'], 'vpn.example.com');
    expect(wgClient['port'], 51821);
    expect(wgClient['publicKey'], peerKey);
    expect(wgClient['allowedIPs'], ['0.0.0.0/0', '::/0']);
    expect(wgClient['keepalive'], 25);
    expect(wgClient['enabled'], isTrue);

    settings = await state.fetchWireGuardClientSettings();
    expect(settings.configured, isTrue);
    expect(settings.enabled, isTrue);
    expect(settings.address, '10.64.0.2/32');
    expect(settings.peerPublicKey, peerKey);
    expect(settings.endpointHost, 'vpn.example.com');
    expect(settings.endpointPort, 51821);
    expect(settings.allowedIps, '0.0.0.0/0, ::/0');
    expect(settings.persistentKeepalive, 25);
    expect(settings.privateKey, 'local-display-key');
    expect(
      settings.clientPublicKey,
      'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc=',
    );
    expect(settings.running, isTrue);
    expect(settings.recent, isTrue);
    expect(settings.lastHandshake, 1700000100);
    expect(settings.rxBytes, 1234);
    expect(settings.txBytes, 5678);

    // Saving while enabled disconnects, edits, then reconnects.
    await state.saveWireGuardClientSettings(
      WireGuardClientSettings(
        installed: settings.installed,
        configured: settings.configured,
        enabled: true,
        interfaceName: settings.interfaceName,
        address: settings.address,
        dns: settings.dns,
        privateKey: settings.privateKey,
        peerPublicKey: settings.peerPublicKey,
        presharedKey: '',
        endpointHost: 'vpn2.example.com',
        endpointPort: 51822,
        allowedIps: settings.allowedIps,
        persistentKeepalive: 30,
        routeAllowedIps: true,
      ),
    );
    settings = await state.fetchWireGuardClientSettings();
    expect(settings.enabled, isTrue);
    expect(settings.endpointHost, 'vpn2.example.com');
    expect(settings.endpointPort, 51822);
    expect(settings.persistentKeepalive, 30);
  });

  test('Firewalla VPN client key, name and routing settings', () async {
    await login();

    expect(await state.fetchFirewallaWgClientName(), 'WireGuard Connection');
    await state.saveFirewallaWgClientName('Provider VPN');
    expect(await state.fetchFirewallaWgClientName(), 'Provider VPN');

    expect(await state.generateWireGuardClientKey(), isNotEmpty);
    await state.setWireGuardClientEnabled(false);

    var routing = await state.fetchFirewallaVpnRouting();
    expect(routing.defaultVpn, isTrue);
    expect(routing.strictVPN, isFalse);
    expect(routing.rules, isEmpty);

    await state.saveFirewallaVpnRouting(
      const VpnRoutingSettings(
        revision: 0,
        defaultVpn: false,
        strictVPN: true,
        rules: [
          VpnRoutingRule(scope: '12:0B:E6:DE:42:35', state: true),
          VpnRoutingRule(scope: 'tag:1', state: null),
        ],
      ),
    );
    expect(vpnRouteRequests.last['defaultVpn'], isFalse);
    expect(vpnRouteRequests.last['strictVPN'], isTrue);
    expect(vpnRouteRequests.last['rules'], hasLength(2));
    routing = await state.fetchFirewallaVpnRouting();
    expect(routing.revision, 1);
    expect(routing.defaultVpn, isFalse);
    expect(routing.strictVPN, isTrue);
    expect(routing.rules, hasLength(2));
    expect(routing.rules.first.scope, '12:0B:E6:DE:42:35');
    expect(routing.rules.first.state, isTrue);
    expect(routing.rules.last.state, isNull);

    final targets = await state.fetchFirewallaVpnRoutingTargets();
    expect(
      targets.any(
        (target) =>
            target.scope == '12:0B:E6:DE:42:35' &&
            target.label == 'Pixel-9a',
      ),
      isTrue,
    );
    expect(
      targets.any(
        (target) => target.scope == 'tag:1' && target.label.contains('Kids'),
      ),
      isTrue,
    );
  });

  test('Firewalla geo-blocking catalog, scopes and rule edits', () async {
    await login();

    var geo = await state.fetchFirewallaGeoBlocking();
    expect(geo.revision, 0);
    expect(geo.countries['CN'], 'China');
    expect(geo.regions['asia'], 'Asia');
    expect(geo.scopes.first.id, 'firewall');
    expect(
      geo.scopes.any(
        (scope) => scope.id == 'tag:1' && scope.label.contains('Kids'),
      ),
      isTrue,
    );
    expect(
      geo.scopes.any(
        (scope) =>
            scope.id == 'A8:8F:D9:54:3A:2E' &&
            scope.label.contains('Bens-Air'),
      ),
      isTrue,
    );

    await state.saveFirewallaGeoBlocking(
      scope: 'firewall',
      type: 'country',
      enabled: true,
      targets: ['US', 'CN'],
    );
    expect(ruleRequests.last['revision'], 0);
    expect(ruleRequests.last['scope'], 'firewall');
    expect(ruleRequests.last['geography'], 'country');
    expect(ruleRequests.last['targets'], ['US', 'CN']);
    geo = await state.fetchFirewallaGeoBlocking();
    final countryRules = geo.items
        .where(
          (rule) => rule.scope == 'firewall' && rule.type == 'country',
        )
        .toList();
    expect(countryRules, hasLength(2));
    expect(countryRules.every((rule) => !rule.disabled), isTrue);

    await state.saveFirewallaGeoBlocking(
      scope: 'firewall',
      type: 'country',
      enabled: false,
      targets: const [],
    );
    expect(ruleRequests.last['operation'], 'disable');
    expect((ruleRequests.last['uids'] as List), hasLength(2));
    geo = await state.fetchFirewallaGeoBlocking();
    expect(
      geo.items
          .where(
            (rule) => rule.scope == 'firewall' && rule.type == 'country',
          )
          .every((rule) => rule.disabled),
      isTrue,
    );

    await state.saveFirewallaGeoBlocking(
      scope: 'tag:1',
      type: 'region',
      enabled: true,
      targets: ['asia'],
    );
    expect(ruleRequests.last['scope'], 'tag:1');
    expect(ruleRequests.last['geography'], 'region');
    expect(ruleRequests.last['targets'], ['asia']);
    geo = await state.fetchFirewallaGeoBlocking();
    expect(
      geo.items.any(
        (rule) =>
            rule.scope == 'tag:1' &&
            rule.type == 'region' &&
            rule.target == 'asia' &&
            !rule.disabled,
      ),
      isTrue,
    );
  });

  test('Firewalla network overview, VLANs and routing data', () async {
    await login();

    final data = state.dashboardData!;
    final interfaces = (data['interfaceDump'] as Map)['interface'] as List;
    final lan = interfaces.whereType<Map>().firstWhere(
      (iface) => iface['interface'] == 'lan0',
    );
    expect(lan['proto'], 'static');
    expect(lan['up'], isTrue);
    expect(lan['ipv4-address'], [
      {'address': '192.168.1.1', 'mask': 24},
    ]);
    expect((lan['stats'] as Map)['rx_bytes'], 1200000000);
    expect(
      ((data['networkDevices'] as Map)['wan0'] as Map)['stats'],
      {'rx_bytes': 350000000, 'tx_bytes': 950000000},
    );

    final topology = await state.fetchVlanTopology();
    expect(topology.vlans, hasLength(1));
    final vlan = topology.vlans.single;
    expect(vlan.id, '20');
    expect(vlan.device, 'IoT');
    expect(vlan.interfaces, ['fwv20']);
    expect(vlan.local, isTrue);
    expect(vlan.kind, VlanKind.taggedDevice);

    expect(await state.fetchStaticRoutes(), isEmpty);
    await state.addStaticRoute(
      interfaceName: 'lan0',
      routeType: 'unicast',
      target: '10.0.0.0/8',
      gateway: '192.168.1.2',
    );
    expect(addressingRequests.last['kind'], 'routes');
    expect(addressingRequests.last['item'], {
      'lan': 'lan0',
      'dst': '10.0.0.0/8',
      'via': '192.168.1.2',
    });
    var staticRoutes = await state.fetchStaticRoutes();
    expect(staticRoutes, hasLength(1));
    expect(staticRoutes.single.section, 'firewalla:0');
    expect(staticRoutes.single.interfaceName, 'Main LAN');
    expect(staticRoutes.single.routeType, 'Active');
    expect(staticRoutes.single.target, '10.0.0.0/8');
    expect(staticRoutes.single.gateway, '192.168.1.2');
    await state.deleteStaticRoute(staticRoutes.single);
    expect(addressingRequests.last['item'], isNull);
    expect(await state.fetchStaticRoutes(), isEmpty);

    expect(await state.hasPbrSupport(), isTrue);
    var policies = await state.fetchPbrPolicies();
    expect(policies, hasLength(1));
    expect(policies.single.section, '12:0B:E6:DE:42:35');
    expect(policies.single.name, 'Pixel-9a');
    expect(policies.single.destination, 'Preferred WAN');
    expect(policies.single.interfaceName, 'Backup');

    final targets = await state.fetchFirewallaWanPolicyTargets();
    expect(targets.backup, 'wan1');
    expect(
      targets.targets.any(
        (target) =>
            target.scope == '12:0B:E6:DE:42:35' &&
            target.label == 'Pixel-9a',
      ),
      isTrue,
    );
    expect(
      targets.targets.any(
        (target) =>
            target.scope == 'tag:1' && target.label.contains('Kids'),
      ),
      isTrue,
    );
    expect(
      targets.targets.any(
        (target) =>
            target.scope == 'vlan:20' && target.label.contains('IoT'),
      ),
      isTrue,
    );

    await state.addPbrPolicy(
      name: 'Pixel-9a',
      destination: '12:0B:E6:DE:42:35',
      interfaceName: 'primary',
    );
    expect(policyRouteRequests.last['rules'], [
      {'scope': '12:0B:E6:DE:42:35', 'wan': 'primary'},
    ]);
    policies = await state.fetchPbrPolicies();
    expect(policies.single.interfaceName, 'Primary');

    await expectLater(
      state.setPbrPolicyEnabled(policies.single.section, false),
      throwsA(isA<StateError>()),
    );

    await state.deletePbrPolicy(policies.single.section);
    expect(policyRouteRequests.last['rules'], isEmpty);
    expect(await state.fetchPbrPolicies(), isEmpty);
  });

  test('Firewalla standby maps to Multi-WAN screen', () async {
    await login();
    expect(
      (await state.getOpenwrtFeatureStatus(OpenwrtFeature.mwan3)).installed,
      isTrue,
    );

    final snapshot = await state.fetchMwan3Snapshot();
    expect(snapshot.running, isTrue);
    expect(snapshot.interfaces.map((item) => item.name), ['wan0', 'wan1']);
    expect(snapshot.policies, hasLength(1));
    expect(snapshot.policies.single.members, ['wan0', 'wan1']);
    expect(snapshot.liveStatus, contains('Primary: wan0'));
    expect(snapshot.liveStatus, contains('Backup: wan1'));

    await state.restartMwan3();
    expect(snapshot.interfaces.first.options['family'], 'ipv4');
  });

  test('Firewalla caches dashboard and devices for offline viewing', () async {
    await login();
    final routerId = state.selectedRouter!.id;
    await cache.waitForPendingWrites(routerId);
    await Future<void>.delayed(const Duration(milliseconds: 50));
    expect(state.hasOfflineSnapshot, isTrue);
    expect(state.snapshotSavedAt, isNotNull);

    await state.logout();
    expect(state.dashboardData, isNull);
    expect(state.offlineViewing, isFalse);

    expect(await state.openOfflineSnapshot(), isTrue);
    expect(state.offlineViewing, isTrue);
    expect(state.routerConnectionLost, isFalse);
    expect(state.clients, hasLength(4));
    expect(state.dashboardData!['rulesCount'], 2);
    expect(state.dashboardData!['notificationCount'], 3);
    expect(state.dashboardData!['quarantinedMacs'], isNotEmpty);
    expect(state.dashboardData!['interfaceDump'], isNotNull);
  });

  test('Firewalla expired session preserves data and reconnects', () async {
    await login();
    expect(state.isFirewallaSelected, isTrue);

    // Invalidate the server-side session cookie to simulate expiry.
    activeCookie = '';
    await state.fetchDashboardData();
    expect(state.routerConnectionLost, isTrue);
    expect(state.showingSavedData, isTrue);
    expect(state.dashboardData, isNotNull);
    expect(state.isFirewallaSelected, isFalse);

    await state.retryDashboardConnection();
    expect(state.isFirewallaSelected, isTrue);
    expect(state.routerConnectionLost, isFalse);
    expect(state.offlineViewing, isFalse);
    expect(state.showingSavedData, isFalse);
    expect(state.dashboardData!['rulesCount'], 2);
    expect(await state.fetchClientsForSelectedRouter(), hasLength(4));
  });

  test('Firewalla flows map to Netify pages, filters and names', () async {
    await login();
    const pixelMac = '12:0B:E6:DE:42:35';

    expect(await state.hasNetifySupport(), isTrue);
    expect(await state.isNetifyFlowEnabled(), isTrue);
    expect(await state.detectFlowProvider(), OpenwallaFlowProvider.netify);

    final summary = await state.fetchOpenwallaFlowSummary(
      deviceMac: pixelMac,
      hoursBack: 24,
    );
    expect(summary.provider, OpenwallaFlowProvider.netify);
    expect(summary.count, 105);

    final names = await state.fetchDeviceNameMaps();
    expect(names.$1[pixelMac], 'Pixel-9a');
    expect(names.$2['192.168.1.188'], 'Pixel-9a');

    final flows = await state.fetchNetifyFlows(
      deviceMac: pixelMac,
      limit: 105,
      offset: 0,
    );
    expect(flows, hasLength(105));
    expect(flows.first.deviceMac, pixelMac);
    expect(flows.first.localIp, '192.168.1.188');
    expect(flows.first.localPort, '40000');
    expect(flows.first.destination, 'example.com');
    expect(flows.first.application, 'Web');
    expect(flows.first.protocol, 'HTTPS');
    expect(flows.first.destinationIp, '203.0.113.10');
    expect(flows.first.destinationPort, '443');
    expect(flows.first.downloadedBytes, 1000);
    expect(flows.first.uploadedBytes, 100);
    expect(flows.first.totalBytes, 1100);
    expect(flows.first.interfaceName, 'wan0');
    expect(flowRequests, contains('$pixelMac:0'));
    expect(flowRequests, contains('$pixelMac:1'));

    final nextPage = await state.fetchNetifyFlows(
      deviceMac: pixelMac,
      limit: 105,
      offset: 100,
    );
    expect(nextPage, hasLength(5));

    final https = await state.fetchNetifyFlows(
      deviceMac: pixelMac,
      limit: 10,
      protocolFilter: 'HTTPS',
      searchQuery: 'example.com',
    );
    expect(https, hasLength(10));
    expect(
      https.every(
        (flow) =>
            flow.destination.contains('example.com') &&
            flow.destinationPort == '443',
      ),
      isTrue,
    );
    final afterFilteredOffset = await state.fetchNetifyFlows(
      deviceMac: pixelMac,
      limit: 10,
      offset: 10,
      protocolFilter: 'HTTPS',
      searchQuery: 'example.com',
    );
    expect(
      afterFilteredOffset.first.timestamp.isBefore(https.last.timestamp),
      isTrue,
    );

    final all = await state.fetchNetifyFlows(limit: 20);
    expect(all, isNotEmpty);
    expect(all.any((flow) => flow.destination == 'tv.example.net'), isTrue);
    expect(flowRequests, contains('SELF:0'));
  });

  test('Firewalla flow block actions create custom firewall rules', () async {
    await login();
    const pixelMac = '12:0B:E6:DE:42:35';

    await state.blockNetifyFlowDestinationIp(
      destinationIp: '203.0.113.9',
      sourceIp: '192.168.1.188',
      wholeNetwork: false,
    );
    expect(ruleRequests.last['uid'], isNull);
    expect(ruleRequests.last['value'], {
      'scope': pixelMac,
      'action': 'block',
      'type': 'ip',
      'target': '203.0.113.9',
      'protocol': 'any',
      'port': '',
      'disabled': false,
    });

    await state.blockNetifyFlowDomain(
      domain: 'sub.ads.example.com',
      rootDomain: true,
      sourceIp: '192.168.1.188',
    );
    expect((ruleRequests.last['value'] as Map)['scope'], pixelMac);
    expect((ruleRequests.last['value'] as Map)['type'], 'domain');
    expect(
      (ruleRequests.last['value'] as Map)['target'],
      'example.com',
    );

    final rules = await state.fetchFirewallRules();
    expect(rules.any((rule) => rule.destination == '203.0.113.9'), isTrue);
    expect(rules.any((rule) => rule.destination == 'example.com'), isTrue);
  });

  test('Firewalla usage settings, traffic samples and top usage', () async {
    await login();

    expect(await state.hasStatisticsSupport(), isTrue);
    final names = await state.fetchVnstatInterfaceNames();
    expect(names.first, 'wan0');
    expect(names, containsAll(['wan0', 'lan0']));

    var settings = await state.fetchMonthlyUsageSettings();
    expect(settings.monthStartDay, 1);
    await state.saveMonthlyUsageSettings(
      const MonthlyUsageSettings(
        monthStartDay: 5,
        interfaceName: 'wan0',
        monthlyLimitGb: 250,
        chartUnit: UsageChartUnit.mb,
      ),
    );
    settings = await state.fetchMonthlyUsageSettings();
    expect(settings.monthStartDay, 5);
    expect(settings.interfaceName, 'wan0');
    expect(settings.monthlyLimitGb, 250);
    expect(settings.chartUnit, UsageChartUnit.mb);

    final samples = await state.fetchVnstatUsageSamples(
      period: 'daily',
      interfaceName: 'wan0',
      limit: 62,
    );
    expect(samples, hasLength(3));
    expect(samples.first.timestamp.isBefore(samples.last.timestamp), isTrue);
    expect(
      samples.map((sample) => sample.downloadBytes).toList(),
      [1000, 2000, 3000],
    );
    expect(
      samples.map((sample) => sample.uploadBytes).toList(),
      [100, 200, 300],
    );
    expect(trafficRequests, contains('720:interface:wan0'));

    final hourly = await state.fetchVnstatUsageSamples(
      period: 'hourly',
      interfaceName: 'wan0',
      limit: 24,
    );
    expect(hourly, hasLength(3));
    expect(trafficRequests, contains('24:interface:wan0'));

    final topDevices = await state.fetchNlbwTopDevices(limit: 5);
    expect(topDevices, isNotEmpty);
    expect(topDevices.first.label, 'Bens-Air');
    expect(topDevices.first.downloadBytes, 239380000);
    expect(topDevices.first.uploadBytes, 56110000);

    final protocols = await state.fetchNlbwProtocolUsage(limit: 5);
    expect(protocols.map((row) => row.protocol), ['Video', 'Web Browsing']);
    expect(protocols.first.downloadBytes, 9000);
    expect(protocols.first.uploadBytes, 100);
  });

  test('Firewalla welcome, flow settings and flow usage mapping', () async {
    await login();

    expect(await state.shouldShowWelcomeSetup(), isFalse);

    var flowSettings = await state.fetchFlowStatsSettings();
    expect(flowSettings.enabled, isTrue);
    expect(flowSettings.pollSeconds, 5);
    expect(flowSettings.retentionHours, 24);
    expect(flowSettings.collectorMode, NetifyCollectorMode.local);

    await state.saveFlowStatsSettings(
      const FlowStatsSettings(
        enabled: false,
        pollSeconds: 8,
        retentionHours: 72,
      ),
    );
    flowSettings = await state.fetchFlowStatsSettings();
    expect(flowSettings.enabled, isFalse);
    expect(flowSettings.pollSeconds, 8);
    expect(flowSettings.retentionHours, 72);

    final usage = await state.fetchFlowStatsUsage();
    expect(usage.downloadedBytes, 323790000);
    expect(usage.uploadedBytes, 57570000);
    expect(usage.devices, hasLength(2));
    expect(usage.devices.first.device, 'A8:8F:D9:54:3A:2E');
    expect(usage.devices.first.downloadedBytes, 239380000);
    expect(usage.devices.first.uploadedBytes, 56110000);
  });

  test('Firewalla live device traffic counters use snapshot totals', () async {
    await login();
    final counters = await state.fetchLiveDeviceTrafficCounters();
    expect(counters, hasLength(4));
    final pixel = counters.firstWhere(
      (counter) => counter.mac == '12:0B:E6:DE:42:35',
    );
    expect(pixel.ip, '192.168.1.188');
    expect(pixel.downloadBytes, 84410000);
    expect(pixel.uploadBytes, 1460000);
    final bensAir = counters.firstWhere(
      (counter) => counter.mac == 'A8:8F:D9:54:3A:2E',
    );
    expect(bensAir.downloadBytes, 239380000);
    expect(bensAir.uploadBytes, 56110000);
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
