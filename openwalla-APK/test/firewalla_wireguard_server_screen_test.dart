import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/models/router.dart' as model;
import 'package:openwalla/screens/firewalla_wireguard_server_screen.dart';
import 'package:openwalla/state/app_state.dart';

class _FakeWireGuardServerState extends ChangeNotifier implements AppState {
  _FakeWireGuardServerState({
    WireGuardServerSettings? settings,
    List<WireGuardServerProfile>? profiles,
  }) : settings =
           settings ??
           const WireGuardServerSettings(
             installed: true,
             configured: true,
             enabled: false,
             interfaceName: 'fwgs0',
             listenPort: 51820,
             vpnAddress: '10.189.0.1/24',
             internalIpAddress: '',
             publicKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
             endpoint: 'vpn.example.com',
             running: false,
             lanNetwork: '192.168.1.0/24',
             dns: '192.168.1.1',
           ),
       profiles = profiles ?? [];

  WireGuardServerSettings settings;
  List<WireGuardServerProfile> profiles;
  WireGuardServerSettings? saved;
  String wanIpv4 = '192.0.2.10';
  Map<String, Object?>? createdClient;
  String? deletedSection;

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
  Future<WireGuardServerSettings> fetchWireGuardServerSettings({
    BuildContext? context,
  }) async => settings;

  @override
  Future<List<WireGuardServerProfile>> fetchWireGuardServerProfiles({
    String interfaceName = 'wg0',
  }) async => profiles;

  @override
  Future<String> fetchFirewallaWanIpv4() async => wanIpv4;

  @override
  Future<void> saveWireGuardServerSettings(
    WireGuardServerSettings next, {
    BuildContext? context,
  }) async {
    saved = next;
    settings = WireGuardServerSettings(
      installed: next.installed,
      configured: true,
      enabled: next.enabled,
      interfaceName: next.interfaceName,
      listenPort: next.listenPort,
      vpnAddress: next.vpnAddress,
      internalIpAddress: next.internalIpAddress,
      publicKey: next.publicKey.isEmpty
          ? 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='
          : next.publicKey,
      endpoint: next.endpoint,
      running: next.enabled,
      lanNetwork: next.lanNetwork,
      dns: next.dns,
    );
    notifyListeners();
  }

  @override
  Future<void> createWireGuardServerProfile({
    required String interfaceName,
    required String name,
    required String address,
    required String endpoint,
    required String dns,
    required String allowedIps,
    BuildContext? context,
  }) async {
    createdClient = {
      'interfaceName': interfaceName,
      'name': name,
      'address': address,
      'endpoint': endpoint,
      'dns': dns,
      'allowedIps': allowedIps,
    };
    profiles = [
      ...profiles,
      WireGuardServerProfile(
        section: 'firewalla:${profiles.length}',
        name: name,
        address: address,
        endpoint: endpoint,
        dns: dns,
        allowedIps: allowedIps,
        privateKey: 'client-private-key',
        publicKey: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=',
        presharedKey: '',
        serverPublicKey: settings.publicKey,
        listenPort: settings.listenPort,
        internet: allowedIps.contains('0.0.0.0/0'),
      ),
    ];
    notifyListeners();
  }

  @override
  Future<void> deleteWireGuardServerProfile(
    String section, {
    BuildContext? context,
  }) async {
    deletedSection = section;
    profiles = profiles.where((item) => item.section != section).toList();
    notifyListeners();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

WireGuardServerProfile _profile({int index = 0, int lastHandshake = 0}) {
  return WireGuardServerProfile(
    section: 'firewalla:$index',
    name: index == 0 ? 'Phone' : 'Laptop',
    address: '10.189.0.${index + 2}/32',
    endpoint: 'vpn.example.com',
    dns: '192.168.1.1',
    allowedIps: '0.0.0.0/0',
    privateKey: 'client-private-key',
    publicKey: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=',
    presharedKey: '',
    serverPublicKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    listenPort: 51820,
    internet: true,
    lastHandshake: lastHandshake,
    rxBytes: 2048,
    txBytes: 4096,
  );
}

void main() {
  Future<void> mount(WidgetTester tester, Widget home, dynamic state) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [appStateProvider.overrideWith((ref) => state)],
        child: MaterialApp(home: home),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('Firewalla VPN Server opens WireGuard setup and shows setup data', (
    tester,
  ) async {
    final state = _FakeWireGuardServerState(profiles: [_profile()]);
    await mount(tester, const FirewallaVpnServerScreen(), state);

    expect(find.text('WireGuard'), findsOneWidget);
    expect(find.text('Off'), findsOneWidget);
    expect(find.text('Setup'), findsOneWidget);
    expect(find.text('1 Client(s)'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('fw-wg-server-setup')));
    await tester.pumpAndSettle();
    expect(find.text('WireGuard Setup'), findsOneWidget);
    expect(find.text('1. Server Setup'), findsOneWidget);
    expect(find.text('DDNS / Public Endpoint'), findsOneWidget);
    expect(find.text('vpn.example.com'), findsOneWidget);
    expect(find.text('IPv4 Address'), findsOneWidget);
    expect(find.text('192.0.2.10'), findsOneWidget);
    expect(find.text('Port'), findsOneWidget);
    expect(find.text('UDP 51820'), findsOneWidget);
    expect(find.text('Complete'), findsOneWidget);
    expect(find.text('2. App Installation'), findsOneWidget);
    expect(find.text('WireGuard App'), findsOneWidget);
    expect(find.text('3. Client Setup'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Add a Client'), 200);
    expect(find.text('Phone'), findsOneWidget);
    expect(find.text('Add a Client'), findsOneWidget);
    expect(find.text('Firewall zone'), findsNothing);
    expect(find.text('Queueing Discipline'), findsNothing);
  });

  testWidgets('Firewalla server toggle saves enabled state', (tester) async {
    final state = _FakeWireGuardServerState(profiles: [_profile()]);
    await mount(tester, const FirewallaVpnServerScreen(), state);

    await tester.tap(find.byKey(const ValueKey('fw-wg-server-toggle')));
    await tester.pumpAndSettle();
    expect(state.saved?.enabled, isTrue);
    expect(state.saved?.endpoint, 'vpn.example.com');
    expect(state.saved?.listenPort, 51820);
  });

  testWidgets('Firewalla server toggle requires a client before enabling', (
    tester,
  ) async {
    final state = _FakeWireGuardServerState();
    await mount(tester, const FirewallaVpnServerScreen(), state);

    await tester.tap(find.byKey(const ValueKey('fw-wg-server-toggle')));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 300));
    expect(state.saved, isNull);
    expect(find.textContaining('Add a client before enabling'), findsOneWidget);
  });

  testWidgets('Firewalla setup edits public endpoint and UDP port', (
    tester,
  ) async {
    final state = _FakeWireGuardServerState();
    await mount(tester, const FirewallaWireGuardSetupScreen(), state);

    await tester.tap(find.byKey(const ValueKey('fw-wg-setup-endpoint')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'vpn2.example.com');
    await tester.tap(find.widgetWithText(FilledButton, 'Save'));
    await tester.pumpAndSettle();
    expect(state.saved?.endpoint, 'vpn2.example.com');

    await tester.tap(find.byKey(const ValueKey('fw-wg-setup-port')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '51821');
    await tester.tap(find.widgetWithText(FilledButton, 'Save'));
    await tester.pumpAndSettle();
    expect(state.saved?.listenPort, 51821);
    expect(state.saved?.endpoint, 'vpn2.example.com');
    expect(find.text('UDP 51821'), findsOneWidget);
  });

  testWidgets('Firewalla Add a Client creates internet-enabled client config', (
    tester,
  ) async {
    final state = _FakeWireGuardServerState();
    await mount(tester, const FirewallaWireGuardSetupScreen(), state);

    await tester.scrollUntilVisible(
      find.byKey(const ValueKey('fw-wg-add-client')),
      200,
    );
    await tester.tap(find.byKey(const ValueKey('fw-wg-add-client')));
    await tester.pumpAndSettle();
    expect(find.text('Add a Client'), findsWidgets);
    await tester.enterText(find.byType(TextField).first, 'Tablet');
    await tester.tap(find.widgetWithText(FilledButton, 'Add Client'));
    await tester.pumpAndSettle();

    expect(state.createdClient?['name'], 'Tablet');
    expect(state.createdClient?['address'], '10.189.0.2/32');
    expect(state.createdClient?['endpoint'], 'vpn.example.com');
    expect(state.createdClient?['dns'], '192.168.1.1');
    expect(state.createdClient?['allowedIps'], '0.0.0.0/0');
    expect(find.text('Tablet'), findsOneWidget);
  });

  testWidgets('Firewalla client details show stats and revoke', (tester) async {
    final state = _FakeWireGuardServerState(
      profiles: [_profile(lastHandshake: 1700000000)],
    );
    await mount(tester, const FirewallaWireGuardSetupScreen(), state);

    await tester.scrollUntilVisible(
      find.byKey(const ValueKey('fw-wg-client-firewalla:0')),
      200,
    );
    await tester.tap(find.byKey(const ValueKey('fw-wg-client-firewalla:0')));
    await tester.pumpAndSettle();
    expect(find.text('Tunnel IP'), findsOneWidget);
    expect(find.text('Last handshake'), findsOneWidget);
    expect(find.text('2.0 KB received · 4.0 KB sent'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('fw-wg-client-revoke')));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Revoke'));
    await tester.pumpAndSettle();
    expect(state.deletedSection, 'firewalla:0');
    expect(find.text('No clients yet'), findsOneWidget);
  });

  testWidgets('Firewalla WireGuard setup fits narrow large text', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 900);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await mount(
      tester,
      const FirewallaWireGuardSetupScreen(),
      _FakeWireGuardServerState(profiles: [_profile()]),
    );
    await tester.scrollUntilVisible(find.text('Add a Client'), 200);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });
}
