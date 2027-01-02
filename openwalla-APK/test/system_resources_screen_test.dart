import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/models/dashboard_preferences.dart';
import 'package:openwalla/screens/system_resources_screen.dart';
import 'package:openwalla/state/app_state.dart';

class _FakeAppState extends ChangeNotifier implements AppState {
  @override
  Map<String, dynamic>? get dashboardData => {
    'sysInfo': <String, dynamic>{
      'cpuUsagePercent': 19,
      'cpuCoreCount': 4,
      'load': [0.4, 0.3, 0.2],
      'memoryTotal': 1000000000,
      'memoryFree': 620000000,
      'memory': {
        'total': 1000000000,
        'free': 620000000,
        'buffered': 0,
        'cached': 0,
      },
      'uptime': 12345,
    },
    'boardInfo': <String, dynamic>{},
  };

  @override
  DashboardPreferences get dashboardPreferences => DashboardPreferences();

  @override
  Future<void> fetchDashboardData({bool allowAuthRetry = true}) async {}

  @override
  Future<SystemStorageDetails> fetchSystemStorageDetails({
    BuildContext? context,
  }) async => SystemStorageDetails.empty;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  testWidgets('System Resources page shows Firewalla CPU, memory and load', (
    tester,
  ) async {
    final state = _FakeAppState();
    await tester.pumpWidget(
      ProviderScope(
        overrides: [appStateProvider.overrideWith((ref) => state)],
        child: const MaterialApp(home: SystemResourcesScreen()),
      ),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));

    expect(find.text('19%'), findsOneWidget);
    expect(find.text('38%'), findsOneWidget);
    expect(find.text('19.0%'), findsOneWidget);
    expect(find.text('0.40'), findsWidgets);

    await tester.scrollUntilVisible(
      find.text('15 Minutes'),
      300,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pump();
    expect(find.text('0.30'), findsOneWidget);
    expect(find.text('0.20'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.text('3h 25m'),
      300,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pump();
    expect(find.text('3h 25m'), findsOneWidget);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump(const Duration(seconds: 1));
  });
}
