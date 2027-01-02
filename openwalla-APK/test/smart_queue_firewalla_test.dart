import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/models/router.dart' as model;
import 'package:openwalla/screens/smart_queue_screen.dart';
import 'package:openwalla/services/sqm_wan_interfaces.dart';
import 'package:openwalla/state/app_state.dart';

class _FirewallaSqmState extends ChangeNotifier implements AppState {
  _FirewallaSqmState({
    bool enabled = false,
    int downloadKbps = 50000,
    int uploadKbps = 10000,
  }) : queue = OpenwrtSqmQueue(
         section: 'firewalla_qos',
         enabled: enabled,
         interfaceName: 'wan0',
         downloadKbps: downloadKbps,
         uploadKbps: uploadKbps,
         qdisc: 'cake',
         script: 'piece_of_cake.qos',
         debugLogging: false,
         verbosity: '5',
       );

  OpenwrtSqmQueue queue;
  OpenwrtSqmQueue? saved;
  String mode = 'default';
  int saves = 0;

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
  Future<List<OpenwrtSqmQueue>> fetchSqmQueues({
    BuildContext? context,
  }) async => [queue];

  @override
  Future<List<SqmWanInterface>> fetchSqmWanInterfaces({
    BuildContext? context,
  }) async => const [SqmWanInterface(name: 'wan0', device: 'wan0')];

  @override
  Future<String> fetchFirewallaQosMode() async => mode;

  @override
  Future<void> saveFirewallaQosMode(String next) async {
    mode = next == 'speed' ? 'speed' : 'default';
    notifyListeners();
  }

  @override
  Future<void> saveSqmQueue(OpenwrtSqmQueue next) async {
    saves++;
    saved = next;
    queue = next;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  Future<void> mount(WidgetTester tester, _FirewallaSqmState state) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [appStateProvider.overrideWith((ref) => state)],
        child: const MaterialApp(home: SmartQueueScreen()),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('Firewalla Smart Queue uses clean mode and line speed cards', (
    tester,
  ) async {
    final state = _FirewallaSqmState();
    await mount(tester, state);

    expect(find.text('Smart Queue'), findsNWidgets(2));
    expect(find.text('Mode'), findsOneWidget);
    expect(find.text('Default'), findsOneWidget);
    expect(find.text('Line Speed'), findsOneWidget);
    expect(find.text('Download (Mbps)'), findsOneWidget);
    expect(find.text('Upload (Mbps)'), findsOneWidget);
    expect(find.text('Save & Apply'), findsOneWidget);
    expect(find.text('Network Interface'), findsNothing);
    expect(find.text('Queueing Discipline'), findsNothing);
    expect(find.text('Queue Setup Script'), findsNothing);

    final downloadField = tester.widget<TextField>(
      find.descendant(
        of: find.byKey(const ValueKey('firewalla-smart-queue-download')),
        matching: find.byType(TextField),
      ),
    );
    final uploadField = tester.widget<TextField>(
      find.descendant(
        of: find.byKey(const ValueKey('firewalla-smart-queue-upload')),
        matching: find.byType(TextField),
      ),
    );
    expect(downloadField.controller?.text, '50');
    expect(uploadField.controller?.text, '10');
  });

  testWidgets('Firewalla mode sheet saves Default and Speed labels', (
    tester,
  ) async {
    final state = _FirewallaSqmState();
    await mount(tester, state);

    await tester.tap(
      find.byKey(const ValueKey('firewalla-smart-queue-mode')),
    );
    await tester.pumpAndSettle();
    expect(find.text('Queue Mode'), findsOneWidget);
    expect(find.text('Default'), findsWidgets);
    expect(find.text('Speed'), findsOneWidget);
    await tester.tap(find.text('Speed'));
    await tester.pumpAndSettle();

    expect(state.mode, 'speed');
    expect(find.text('Speed'), findsOneWidget);
  });

  testWidgets('Firewalla toggle and line speed save through policy QoS', (
    tester,
  ) async {
    final state = _FirewallaSqmState();
    await mount(tester, state);

    await tester.tap(
      find.byKey(const ValueKey('firewalla-smart-queue-enabled')),
    );
    await tester.pumpAndSettle();
    expect(state.saves, 1);
    expect(state.saved?.enabled, isTrue);

    await tester.enterText(
      find.descendant(
        of: find.byKey(const ValueKey('firewalla-smart-queue-download')),
        matching: find.byType(TextField),
      ),
      '80.5',
    );
    await tester.pump();
    await tester.tap(find.text('Save & Apply'));
    await tester.pumpAndSettle();
    expect(state.saved?.downloadKbps, 80500);
    expect(state.saved?.uploadKbps, 10000);
    expect(state.saved?.enabled, isTrue);
  });

  testWidgets('Firewalla Smart Queue and mode sheet fit narrow large text', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 900);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await mount(tester, _FirewallaSqmState());
    await tester.ensureVisible(find.text('Save & Apply'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);

    await tester.ensureVisible(
      find.byKey(const ValueKey('firewalla-smart-queue-mode')),
    );
    await tester.tap(
      find.byKey(const ValueKey('firewalla-smart-queue-mode')),
    );
    await tester.pumpAndSettle();
    expect(find.text('Queue Mode'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Firewalla rejects enabling without valid line speeds', (
    tester,
  ) async {
    final state = _FirewallaSqmState(downloadKbps: 0, uploadKbps: 0);
    await mount(tester, state);

    await tester.tap(
      find.byKey(const ValueKey('firewalla-smart-queue-enabled')),
    );
    await tester.pumpAndSettle();
    expect(state.saves, 0);
    expect(find.text('Enabled'), findsNothing);
  });
}
