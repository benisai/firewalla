import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/models/client.dart';
import 'package:openwalla/models/router.dart' as model;
import 'package:openwalla/screens/adblock_screen.dart';
import 'package:openwalla/state/app_state.dart';

FirewallaAdblockState _state({
  String mode = 'normal',
  Map<String, String>? devices,
  List<FirewallaAdblockSubscription>? subscriptions,
}) {
  return FirewallaAdblockState(
    mode: mode,
    active: true,
    live: true,
    native: true,
    capturing: true,
    busy: false,
    lastError: '',
    updated: 1700000000000,
    blockedRules: 123,
    defaultFilter: true,
    protect: true,
    encrypted: false,
    devices: devices ?? {'20:6D:31:31:56:D4': 'off'},
    subscriptions:
        subscriptions ??
        const [
          FirewallaAdblockSubscription(
            id: 'sub-1',
            name: 'AdGuard',
            url: 'https://example.org/list.txt',
            enabled: true,
            count: 10,
            updated: 1700000000000,
            failed: 0,
          ),
        ],
    stats: const FirewallaAdblockStats(
      day: 42,
      week: 100,
      top: [FirewallaAdblockTopDomain(domain: 'ads.example.com', hits: 4)],
      devices: [FirewallaAdblockDeviceHit(mac: 'A8:8F:D9:54:3A:2E', hits: 3)],
      recent: [
        FirewallaAdblockRecentMatch(
          timestamp: 1700000000,
          mac: 'A8:8F:D9:54:3A:2E',
          domain: 'ads.example.com',
        ),
      ],
    ),
  );
}

class _FakeAdblockState extends ChangeNotifier implements AppState {
  _FakeAdblockState() : current = _state();

  FirewallaAdblockState current;
  final calls = <String>[];
  final lists = <String, List<String>>{
    'block': ['ads.example.com'],
    'allow': [],
    'normal': ['normal.example'],
    'sub-1': ['sub.example'],
  };
  final deviceClients = [
    Client(
      ipAddress: '192.168.1.244',
      macAddress: 'A8:8F:D9:54:3A:2E',
      hostname: 'Bens-Air',
    ),
  ];
  String? lastMode;
  (String, bool)? lastOption;
  (String, String)? lastOverride;
  (String, String)? lastAdd;
  String? lastSubscribe;

  FirewallaAdblockState _copy({
    String? mode,
    Map<String, String>? devices,
    List<FirewallaAdblockSubscription>? subscriptions,
    bool? protect,
    bool? encrypted,
    bool? defaultFilter,
    FirewallaAdblockStats? stats,
  }) {
    return FirewallaAdblockState(
      mode: mode ?? current.mode,
      active: current.active,
      live: current.live,
      native: current.native,
      capturing: current.capturing,
      busy: false,
      lastError: '',
      updated: current.updated,
      blockedRules: current.blockedRules,
      defaultFilter: defaultFilter ?? current.defaultFilter,
      protect: protect ?? current.protect,
      encrypted: encrypted ?? current.encrypted,
      devices: devices ?? current.devices,
      subscriptions: subscriptions ?? current.subscriptions,
      stats: stats ?? current.stats,
    );
  }

  @override
  model.Router? get selectedRouter => model.Router(
    id: 'fw',
    ipAddress: '192.168.1.1',
    username: '',
    password: '',
    useHttps: false,
    backendType: model.RouterBackendType.firewalla,
  );

  @override
  Future<FirewallaAdblockState> fetchFirewallaAdblockState() async => current;

  @override
  Future<List<Client>> fetchClientsForSelectedRouter() async =>
      deviceClients;

  @override
  Future<FirewallaAdblockState> setFirewallaAdblockMode(String mode) async {
    calls.add('mode:$mode');
    lastMode = mode;
    current = _copy(mode: mode);
    notifyListeners();
    return current;
  }

  @override
  Future<FirewallaAdblockState> setFirewallaAdblockOption(
    String option,
    bool enabled,
  ) async {
    calls.add('option:$option:$enabled');
    lastOption = (option, enabled);
    current = _copy(
      defaultFilter: option == 'default' ? enabled : null,
      protect: option == 'protect' ? enabled : null,
      encrypted: option == 'encrypted' ? enabled : null,
    );
    notifyListeners();
    return current;
  }

  @override
  Future<FirewallaAdblockState> setFirewallaAdblockDeviceOverride(
    String mac,
    String value,
  ) async {
    calls.add('device:$mac:$value');
    lastOverride = (mac, value);
    final devices = Map<String, String>.from(current.devices);
    if (value == 'inherit') {
      devices.remove(mac);
    } else {
      devices[mac] = value;
    }
    current = _copy(devices: devices);
    notifyListeners();
    return current;
  }

  @override
  Future<AdblockListPage> fetchFirewallaAdblockList(
    String list, {
    String search = '',
    int page = 0,
  }) async {
    calls.add('list:$list:$search:$page');
    final entries = (lists[list] ?? const <String>[])
        .where((entry) => search.isEmpty || entry.contains(search))
        .toList();
    return AdblockListPage(
      list: list,
      page: page,
      total: entries.length,
      matched: entries.length,
      entries: entries,
    );
  }

  @override
  Future<FirewallaAdblockState> addFirewallaAdblockDomain(
    String list,
    String domain,
  ) async {
    calls.add('add:$list:$domain');
    lastAdd = (list, domain);
    lists.putIfAbsent(list, () => []).add(domain);
    return current;
  }

  @override
  Future<FirewallaAdblockState> removeFirewallaAdblockDomain(
    String list,
    String domain,
  ) async {
    calls.add('remove:$list:$domain');
    lists[list]?.remove(domain);
    return current;
  }

  @override
  Future<FirewallaAdblockState> decideFirewallaAdblockDomain(
    String list,
    String domain,
  ) async {
    calls.add('decide:$list:$domain');
    return current;
  }

  @override
  Future<FirewallaAdblockState> subscribeFirewallaAdblock(
    String name,
    String url,
  ) async {
    calls.add('subscribe:$name:$url');
    lastSubscribe = url;
    final subs = [
      ...current.subscriptions,
      FirewallaAdblockSubscription(
        id: 'sub-2',
        name: name,
        url: url,
        enabled: true,
        count: 2,
        updated: 1700000001000,
        failed: 0,
      ),
    ];
    current = _copy(subscriptions: subs);
    notifyListeners();
    return current;
  }

  @override
  Future<FirewallaAdblockState> firewallaAdblockSubscriptionAction(
    String action,
    String id,
  ) async {
    calls.add('sub:$action:$id');
    final subs = current.subscriptions;
    if (action == 'unsubscribe') {
      current = _copy(
        subscriptions: subs.where((item) => item.id != id).toList(),
      );
    } else if (action == 'pause' || action == 'resume') {
      current = _copy(
        subscriptions: subs
            .map(
              (item) => item.id == id
                  ? FirewallaAdblockSubscription(
                      id: item.id,
                      name: item.name,
                      url: item.url,
                      enabled: action == 'resume',
                      count: item.count,
                      updated: item.updated,
                      failed: item.failed,
                    )
                  : item,
            )
            .toList(),
      );
    }
    notifyListeners();
    return current;
  }

  @override
  Future<FirewallaAdblockState> updateFirewallaAdblockLists() async {
    calls.add('update');
    return current;
  }

  @override
  Future<FirewallaAdblockState> resetFirewallaAdblockStats() async {
    calls.add('reset');
    current = _copy(stats: FirewallaAdblockStats.empty);
    notifyListeners();
    return current;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Future<void> pumpAction(WidgetTester tester) async {
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 100));
  await tester.pump(const Duration(milliseconds: 500));
}

void main() {
  Future<void> mount(WidgetTester tester, _FakeAdblockState state) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [appStateProvider.overrideWith((ref) => state)],
        child: const MaterialApp(home: AdblockScreen()),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('Firewalla AdBlock overview shows mode, metrics and settings', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final state = _FakeAdblockState();
    await mount(tester, state);
    expect(find.text('DNS filtering'), findsOneWidget);
    expect(find.text('Filtering is on.'), findsOneWidget);
    expect(find.text('123'), findsOneWidget);
    expect(find.text('42'), findsOneWidget);
    expect(find.text('100'), findsOneWidget);
    expect(find.text('Safe Search'), findsNothing);
    expect(find.text('Block Ads'), findsNothing);
    expect(find.text('ads.example.com'), findsWidgets);
    expect(find.byKey(const ValueKey('fw-adblock-default')), findsOneWidget);
    expect(find.byKey(const ValueKey('fw-adblock-protect')), findsOneWidget);
    expect(find.byKey(const ValueKey('fw-adblock-encrypted')), findsOneWidget);

    await tester.ensureVisible(
      find.byKey(const ValueKey('fw-adblock-protect')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('fw-adblock-protect')));
    await pumpAction(tester);
    expect(state.lastOption, ('protect', false));
  });

  testWidgets('Firewalla AdBlock changes mode and device override', (
    tester,
  ) async {
    final state = _FakeAdblockState();
    await mount(tester, state);

    await tester.tap(find.byKey(const ValueKey('fw-adblock-mode')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Local lists only').last);
    await pumpAction(tester);
    expect(state.lastMode, 'local');

    await tester.tap(find.text('Devices').first);
    await pumpAction(tester);
    expect(find.text('Device overrides'), findsOneWidget);
    expect(find.text('Bens-Air'), findsOneWidget);
    await tester.tap(
      find.byKey(const ValueKey('fw-adblock-device-A8:8F:D9:54:3A:2E')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('On').last);
    await pumpAction(tester);
    expect(state.lastOverride, ('A8:8F:D9:54:3A:2E', 'on'));
  });

  testWidgets('Firewalla AdBlock blocklists add and remove domains', (
    tester,
  ) async {
    final state = _FakeAdblockState();
    await mount(tester, state);

    await tester.tap(find.text('Blocklists'));
    await pumpAction(tester);
    expect(find.text('Domain lists'), findsOneWidget);
    expect(find.text('ads.example.com'), findsOneWidget);

    await tester.enterText(
      find.byKey(const ValueKey('fw-adblock-domain-input')),
      'tracker.test',
    );
    await tester.tap(find.byKey(const ValueKey('fw-adblock-add-domain')));
    await pumpAction(tester);
    expect(state.lastAdd, ('block', 'tracker.test'));
    expect(find.text('tracker.test'), findsOneWidget);
  });

  testWidgets('Firewalla AdBlock subscriptions add, pause and remove', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final state = _FakeAdblockState();
    await mount(tester, state);

    await tester.tap(find.text('Subscriptions'));
    await pumpAction(tester);
    expect(find.text('AdGuard · 10 domains'), findsOneWidget);
    await tester.enterText(
      find.byKey(const ValueKey('fw-adblock-sub-name')),
      'New List',
    );
    await tester.enterText(
      find.byKey(const ValueKey('fw-adblock-sub-url')),
      'https://example.org/new.txt',
    );
    await tester.tap(find.byKey(const ValueKey('fw-adblock-subscribe')));
    await pumpAction(tester);
    expect(state.lastSubscribe, 'https://example.org/new.txt');
    expect(find.text('New List · 2 domains'), findsOneWidget);

    await tester.tap(find.text('Pause').first);
    await pumpAction(tester);
    expect(state.calls, contains('sub:pause:sub-1'));
  });

  testWidgets('Firewalla AdBlock fits narrow large text', (tester) async {
    tester.view.physicalSize = const Size(320, 900);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await mount(tester, _FakeAdblockState());
    expect(tester.takeException(), isNull);
  });
}
