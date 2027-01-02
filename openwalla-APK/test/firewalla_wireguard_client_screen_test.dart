import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/models/router.dart' as model;
import 'package:openwalla/screens/firewalla_wireguard_client_screen.dart';
import 'package:openwalla/state/app_state.dart';

const _validPeerKey = 'CAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAg=';
const _validClientKey = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

class _FakeClientState extends ChangeNotifier implements AppState {
  _FakeClientState({
    WireGuardClientSettings? settings,
    VpnRoutingSettings? routing,
  }) : settings =
           settings ??
           const WireGuardClientSettings(
             installed: true,
             configured: true,
             enabled: false,
             interfaceName: 'fwgc0',
             address: '10.64.0.2/32',
             dns: '192.168.1.1',
             privateKey: '',
             peerPublicKey: _validPeerKey,
             presharedKey: '',
             endpointHost: 'vpn.example.com',
             endpointPort: 51820,
             allowedIps: '0.0.0.0/0',
             persistentKeepalive: 25,
             routeAllowedIps: true,
             clientPublicKey: _validClientKey,
           ),
       routing = routing ?? VpnRoutingSettings.defaults;

  WireGuardClientSettings settings;
  VpnRoutingSettings routing;
  String name = 'Surf-Shark';
  WireGuardClientSettings? saved;
  bool? enabledCall;
  int keyGenerations = 0;
  int routingSaves = 0;
  List<({String scope, String label})> targets = const [
    (scope: 'A8:8F:D9:54:3A:2E', label: 'Phone'),
    (scope: 'tag:1', label: 'Group · Kids'),
  ];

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
  Future<WireGuardClientSettings> fetchWireGuardClientSettings({
    BuildContext? context,
  }) async => settings;

  @override
  Future<String> fetchFirewallaWgClientName() async => name;

  @override
  Future<void> saveFirewallaWgClientName(String next) async {
    name = next.trim().isEmpty ? 'WireGuard Connection' : next.trim();
    notifyListeners();
  }

  @override
  Future<String> generateWireGuardClientKey() async {
    keyGenerations++;
    settings = WireGuardClientSettings(
      installed: settings.installed,
      configured: settings.configured,
      enabled: settings.enabled,
      interfaceName: settings.interfaceName,
      address: settings.address,
      dns: settings.dns,
      privateKey: settings.privateKey,
      peerPublicKey: settings.peerPublicKey,
      presharedKey: settings.presharedKey,
      endpointHost: settings.endpointHost,
      endpointPort: settings.endpointPort,
      allowedIps: settings.allowedIps,
      persistentKeepalive: settings.persistentKeepalive,
      routeAllowedIps: settings.routeAllowedIps,
      clientPublicKey: _validClientKey,
      running: settings.running,
      recent: settings.recent,
      lastHandshake: settings.lastHandshake,
      rxBytes: settings.rxBytes,
      txBytes: settings.txBytes,
    );
    notifyListeners();
    return _validClientKey;
  }

  @override
  Future<void> saveWireGuardClientSettings(
    WireGuardClientSettings next, {
    BuildContext? context,
  }) async {
    saved = next;
    settings = WireGuardClientSettings(
      installed: true,
      configured: true,
      enabled: false,
      interfaceName: next.interfaceName,
      address: next.address,
      dns: next.dns,
      privateKey: next.privateKey,
      peerPublicKey: next.peerPublicKey,
      presharedKey: next.presharedKey,
      endpointHost: next.endpointHost,
      endpointPort: next.endpointPort,
      allowedIps: next.allowedIps,
      persistentKeepalive: next.persistentKeepalive,
      routeAllowedIps: next.routeAllowedIps,
      clientPublicKey: next.clientPublicKey.isEmpty
          ? _validClientKey
          : next.clientPublicKey,
      running: false,
      recent: false,
    );
    notifyListeners();
  }

  @override
  Future<void> setWireGuardClientEnabled(bool enabled) async {
    enabledCall = enabled;
    settings = WireGuardClientSettings(
      installed: settings.installed,
      configured: settings.configured,
      enabled: enabled,
      interfaceName: settings.interfaceName,
      address: settings.address,
      dns: settings.dns,
      privateKey: settings.privateKey,
      peerPublicKey: settings.peerPublicKey,
      presharedKey: settings.presharedKey,
      endpointHost: settings.endpointHost,
      endpointPort: settings.endpointPort,
      allowedIps: settings.allowedIps,
      persistentKeepalive: settings.persistentKeepalive,
      routeAllowedIps: settings.routeAllowedIps,
      clientPublicKey: settings.clientPublicKey,
      running: enabled,
      recent: enabled,
      lastHandshake: enabled ? 1700000000 : 0,
      rxBytes: enabled ? 2048 : 0,
      txBytes: enabled ? 4096 : 0,
    );
    notifyListeners();
  }

  @override
  Future<VpnRoutingSettings> fetchFirewallaVpnRouting() async => routing;

  @override
  Future<List<({String scope, String label})>>
  fetchFirewallaVpnRoutingTargets() async => targets;

  @override
  Future<void> saveFirewallaVpnRouting(VpnRoutingSettings next) async {
    routingSaves++;
    routing = VpnRoutingSettings(
      revision: next.revision + 1,
      defaultVpn: next.defaultVpn,
      strictVPN: next.strictVPN,
      rules: next.rules,
    );
    notifyListeners();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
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

  testWidgets('VPN Client overview shows connection, apply-to and create sheet', (
    tester,
  ) async {
    final state = _FakeClientState();
    await mount(tester, const FirewallaVpnClientScreen(), state);

    expect(find.text('Create VPN Connection'), findsOneWidget);
    expect(find.text('Surf-Shark'), findsOneWidget);
    expect(find.text('WireGuard'), findsOneWidget);
    expect(find.text('Off'), findsOneWidget);
    expect(find.text('Apply To'), findsOneWidget);
    expect(find.text('All devices'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('fw-wg-client-create')));
    await tester.pumpAndSettle();
    expect(find.text('Choose a type below'), findsOneWidget);
    expect(find.text('Site to Site VPN'), findsOneWidget);
    expect(find.text('Remote Access VPN'), findsOneWidget);
    expect(find.text('3rd-Party VPN'), findsOneWidget);
    await tester.tap(find.text('3rd-Party VPN'));
    await tester.pumpAndSettle();
    expect(find.text('Replace current connection?'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Continue'));
    await tester.pumpAndSettle();
    expect(find.text('Create 3rd-party VPN'), findsOneWidget);
    expect(find.text('VPN PROTOCOL'), findsOneWidget);
    expect(find.text('WireGuard'), findsOneWidget);
    expect(find.text('Import Profile'), findsOneWidget);
    expect(find.text('Scan QR Code'), findsOneWidget);
    expect(find.text('Create from scratch'), findsOneWidget);
  });

  testWidgets('Create from scratch parses provider config and warns about key', (
    tester,
  ) async {
    final state = _FakeClientState(
      settings: const WireGuardClientSettings(
        installed: true,
        configured: false,
        enabled: false,
        interfaceName: 'fwgc0',
        address: '',
        dns: '',
        privateKey: '',
        peerPublicKey: '',
        presharedKey: '',
        endpointHost: '',
        endpointPort: 51820,
        allowedIps: '0.0.0.0/0',
        persistentKeepalive: 20,
        routeAllowedIps: true,
      ),
    );
    await mount(tester, const FirewallaCreateFromScratchScreen(), state);

    await tester.enterText(
      find.byKey(const ValueKey('fw-wg-client-profile-name')),
      'My VPN',
    );
    await tester.enterText(
      find.byKey(const ValueKey('fw-wg-client-config-text')),
      '''
[Interface]
PrivateKey = private-provider-key
Address = 10.77.0.2/32
DNS = 10.77.0.1

[Peer]
PublicKey = $_validPeerKey
Endpoint = wg.example.com:51821
AllowedIPs = 0.0.0.0/0, ::/0
PersistentKeepalive = 30
''',
    );
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('fw-wg-client-create-submit')));
    await tester.pumpAndSettle();
    expect(find.text('Provider private key needed'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Continue'));
    await tester.pumpAndSettle();
    expect(find.text('WireGuard Client'), findsOneWidget);
    expect(
      find.textContaining('public settings were prefilled'),
      findsOneWidget,
    );
    final address = tester.widget<TextField>(
      find.byKey(const ValueKey('fw-wg-client-address-field')),
    );
    final endpoint = tester.widget<TextField>(
      find.byKey(const ValueKey('fw-wg-client-endpoint-field')),
    );
    final port = tester.widget<TextField>(
      find.byKey(const ValueKey('fw-wg-client-port-field')),
    );
    final allowed = tester.widget<TextField>(
      find.byKey(const ValueKey('fw-wg-client-allowed-ips-field')),
    );
    expect(address.controller?.text, '10.77.0.2');
    expect(endpoint.controller?.text, 'wg.example.com');
    expect(port.controller?.text, '51821');
    expect(allowed.controller?.text, '0.0.0.0/0');

    await tester.ensureVisible(find.byKey(const ValueKey('fw-wg-client-save')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('fw-wg-client-save')));
    await tester.pumpAndSettle();
    expect(state.saved?.address, '10.77.0.2');
    expect(state.saved?.endpointHost, 'wg.example.com');
    expect(state.saved?.endpointPort, 51821);
    expect(state.saved?.allowedIps, '0.0.0.0/0');
    expect(state.saved?.persistentKeepalive, 30);
    expect(state.name, 'My VPN');
  });

  testWidgets('Client detail generates key, saves and connects', (tester) async {
    tester.view.physicalSize = const Size(800, 1400);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    final state = _FakeClientState(
      settings: const WireGuardClientSettings(
        installed: true,
        configured: false,
        enabled: false,
        interfaceName: 'fwgc0',
        address: '',
        dns: '',
        privateKey: '',
        peerPublicKey: '',
        presharedKey: '',
        endpointHost: '',
        endpointPort: 51820,
        allowedIps: '0.0.0.0/0',
        persistentKeepalive: 20,
        routeAllowedIps: true,
      ),
    );
    await mount(
      tester,
      const FirewallaWireGuardClientDetailScreen(initialName: 'Home VPN'),
      state,
    );

    expect(find.text('Client Public Key'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('fw-wg-client-generate-key')));
    await tester.pumpAndSettle();
    expect(state.keyGenerations, 1);
    expect(find.text(_validClientKey), findsOneWidget);

    await tester.enterText(
      find.byKey(const ValueKey('fw-wg-client-address-field')),
      '10.64.0.2',
    );
    await tester.enterText(
      find.byKey(const ValueKey('fw-wg-client-endpoint-field')),
      'vpn.example.com',
    );
    await tester.enterText(
      find.byKey(const ValueKey('fw-wg-client-peer-key-field')),
      _validPeerKey,
    );
    await tester.ensureVisible(find.byKey(const ValueKey('fw-wg-client-connect')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('fw-wg-client-connect')));
    await tester.pumpAndSettle();
    expect(state.saved?.address, '10.64.0.2');
    expect(state.saved?.peerPublicKey, _validPeerKey);
    expect(state.enabledCall, isTrue);
    expect(state.settings.enabled, isTrue);
    expect(find.text('Connected'), findsOneWidget);
    expect(find.byKey(const ValueKey('fw-wg-client-disconnect')), findsOneWidget);
  });

  testWidgets('Apply To edits default, kill switch and device rules', (
    tester,
  ) async {
    final state = _FakeClientState();
    await mount(tester, const FirewallaVpnApplyToScreen(), state);

    await tester.tap(find.byKey(const ValueKey('fw-vpn-routing-default')));
    await tester.pumpAndSettle();
    expect(state.routing.defaultVpn, isFalse);

    await tester.tap(
      find.byKey(const ValueKey('fw-vpn-routing-kill-switch')),
    );
    await tester.pumpAndSettle();
    expect(state.routing.strictVPN, isTrue);

    await tester.ensureVisible(
      find.byKey(const ValueKey('fw-vpn-routing-add-rule')),
    );
    await tester.tap(find.byKey(const ValueKey('fw-vpn-routing-add-rule')));
    await tester.pumpAndSettle();
    expect(find.text('Add Routing Rule'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('fw-vpn-rule-save')));
    await tester.pumpAndSettle();
    expect(state.routing.rules, hasLength(1));
    expect(state.routing.rules.single.scope, 'A8:8F:D9:54:3A:2E');
    expect(find.text('Phone'), findsOneWidget);
    expect(find.text('Active VPN'), findsWidgets);

    await tester.tap(find.byTooltip('Remove rule'));
    await tester.pumpAndSettle();
    expect(state.routing.rules, isEmpty);
  });

  testWidgets('VPN Client screens fit narrow large text', (tester) async {
    tester.view.physicalSize = const Size(320, 900);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await mount(
      tester,
      const FirewallaVpnClientScreen(),
      _FakeClientState(),
    );
    expect(tester.takeException(), isNull);
    await tester.tap(find.byKey(const ValueKey('fw-wg-client-create')));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });
}
