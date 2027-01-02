import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/models/client.dart';
import 'package:openwalla/models/router.dart' as model;
import 'package:openwalla/screens/quarantine_screen.dart';
import 'package:openwalla/state/app_state.dart';

class _FakeQuarantineState extends ChangeNotifier implements AppState {
  bool enabled = true;
  bool discoveryError = false;
  List<Client> pending = [];
  List<Client> approved = [];
  List<Client> quarantined = [];
  List<Client> candidateClients = [];
  bool? savedEnabled;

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
  Future<OpenwallaQuarantineSnapshot> fetchQuarantineSnapshot({
    BuildContext? context,
  }) async => OpenwallaQuarantineSnapshot(
    enabled: enabled,
    running: enabled,
    intervalSeconds: 15,
    devices: List.of(quarantined),
    pendingDevices: List.of(pending),
    approvedDevices: List.of(approved),
    discoveryError: discoveryError,
  );

  @override
  Future<({bool enabled, bool running, int intervalSeconds})>
  saveQuarantineSettings({
    required bool enabled,
    required int intervalSeconds,
    BuildContext? context,
  }) async {
    savedEnabled = enabled;
    this.enabled = enabled;
    notifyListeners();
    return (enabled: enabled, running: enabled, intervalSeconds: 15);
  }

  @override
  Future<void> approveQuarantinedDevice(Client client) async {
    pending.removeWhere((item) => item.macAddress == client.macAddress);
    approved.add(client);
    notifyListeners();
  }

  @override
  Future<void> revokeQuarantinedDevice(Client client) async {
    approved.removeWhere((item) => item.macAddress == client.macAddress);
    pending.add(client);
    notifyListeners();
  }

  @override
  Future<void> setFirewallaDeviceQuarantined(
    Client client,
    bool value,
  ) async {
    quarantined.removeWhere((item) => item.macAddress == client.macAddress);
    if (value) quarantined.add(client);
    notifyListeners();
  }

  @override
  Future<void> releaseQuarantinedDevice(
    Client client, {
    BuildContext? context,
  }) async {
    quarantined.removeWhere((item) => item.macAddress == client.macAddress);
    notifyListeners();
  }

  @override
  Future<List<Client>> fetchClientsForSelectedRouter() async =>
      List.of(candidateClients);

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Client _client(String mac, String name, {String ip = '192.168.1.50'}) => Client(
  ipAddress: ip,
  macAddress: mac,
  hostname: name,
);

Future<void> pumpAction(WidgetTester tester) async {
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 100));
  await tester.pump(const Duration(milliseconds: 500));
}

void main() {
  Future<void> mount(WidgetTester tester, _FakeQuarantineState state) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [appStateProvider.overrideWith((ref) => state)],
        child: const MaterialApp(home: QuarantineScreen()),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('Firewalla quarantine shows pending approval and approves client', (
    tester,
  ) async {
    final pending = _client('02:00:00:00:00:55', 'Lobby Camera');
    final state = _FakeQuarantineState()
      ..pending = [pending]
      ..approved = [_client('02:00:00:00:00:56', 'Office PC')]
      ..quarantined = [_client('02:00:00:00:00:57', 'Guest Phone')];

    await mount(tester, state);
    expect(find.text('Automatic Quarantine'), findsOneWidget);
    expect(find.text('Pending (1)'), findsOneWidget);
    expect(find.text('Approved (1)'), findsOneWidget);
    expect(find.text('Quarantined (1)'), findsOneWidget);
    expect(find.text('Lobby Camera'), findsOneWidget);
    expect(find.text('Approve'), findsOneWidget);

    await tester.tap(find.text('Approve'));
    await pumpAction(tester);
    expect(state.pending, isEmpty);
    expect(state.approved.any((c) => c.macAddress == pending.macAddress), isTrue);
    expect(find.text('No devices are pending approval.'), findsOneWidget);
  });

  testWidgets('Firewalla approved tab revokes device back to pending', (
    tester,
  ) async {
    final approved = _client('02:00:00:00:00:56', 'Office PC');
    final state = _FakeQuarantineState()..approved = [approved];
    await mount(tester, state);

    await tester.tap(find.text('Approved (1)'));
    await pumpAction(tester);
    expect(find.text('Office PC'), findsOneWidget);
    await tester.tap(find.text('Revoke'));
    await tester.pumpAndSettle();
    expect(find.text('Revoke approval?'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Revoke'));
    await pumpAction(tester);
    expect(state.approved, isEmpty);
    expect(state.pending.single.macAddress, approved.macAddress);
  });

  testWidgets('Firewalla quarantined tab releases and manually quarantines', (
    tester,
  ) async {
    final quarantined = _client('02:00:00:00:00:57', 'Guest Phone');
    final normal = _client('02:00:00:00:00:58', 'Tablet');
    final state = _FakeQuarantineState()
      ..quarantined = [quarantined]
      ..candidateClients = [normal];
    await mount(tester, state);

    await tester.tap(find.text('Quarantined (1)'));
    await pumpAction(tester);
    expect(find.text('Guest Phone'), findsOneWidget);
    await tester.tap(find.text('Release'));
    await tester.pumpAndSettle();
    expect(find.text('Release device?'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Release'));
    await pumpAction(tester);
    expect(state.quarantined, isEmpty);

    await tester.tap(find.byKey(const ValueKey('fw-quarantine-add-device')));
    await pumpAction(tester);
    expect(find.text('Quarantine a Device'), findsOneWidget);
    await tester.tap(find.text('Tablet'));
    await pumpAction(tester);
    expect(state.quarantined.single.macAddress, normal.macAddress);
    expect(find.text('Tablet'), findsWidgets);
  });

  testWidgets('Firewalla automatic quarantine confirms before toggling', (
    tester,
  ) async {
    final state = _FakeQuarantineState()..enabled = true;
    await mount(tester, state);

    await tester.tap(find.byKey(const ValueKey('fw-quarantine-auto-switch')));
    await tester.pumpAndSettle();
    expect(find.text('Disable Automatic Quarantine?'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Disable'));
    await pumpAction(tester);
    expect(state.savedEnabled, isFalse);
    expect(state.enabled, isFalse);
  });

  testWidgets('Firewalla quarantine shows discovery error and fits narrow text', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 900);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    final state = _FakeQuarantineState()
      ..discoveryError = true
      ..pending = [_client('02:00:00:00:00:55', 'Lobby Camera')];
    await mount(tester, state);
    expect(
      find.textContaining('New device discovery failed'),
      findsOneWidget,
    );
    expect(tester.takeException(), isNull);
  });
}
