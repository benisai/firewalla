import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/models/router.dart' as model;
import 'package:openwalla/screens/routes_screen.dart';
import 'package:openwalla/state/app_state.dart';

class _FakeAppState extends ChangeNotifier implements AppState {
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
  Future<List<OpenwrtStaticRoute>> fetchStaticRoutes({
    BuildContext? context,
  }) async => const [];

  @override
  Future<bool> hasPbrSupport({BuildContext? context}) async => true;

  @override
  Future<List<OpenwrtPbrPolicy>> fetchPbrPolicies({
    BuildContext? context,
  }) async => const [];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  testWidgets('Firewalla routing hides the PBR tab and shows routing sections', (
    tester,
  ) async {
    final state = _FakeAppState();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [appStateProvider.overrideWith((ref) => state)],
        child: const MaterialApp(home: RoutesScreen()),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));

    expect(find.text('PBR'), findsNothing);
    expect(find.text('Static'), findsNothing);
    expect(find.text('Static Routes'), findsOneWidget);
    expect(find.text('Policy-based Routing'), findsOneWidget);
    expect(find.text('Add route'), findsOneWidget);
    expect(find.text('Add preference'), findsOneWidget);
    expect(find.text('No static routes found.'), findsOneWidget);
    expect(find.text('No WAN preferences found.'), findsOneWidget);
  });
}
