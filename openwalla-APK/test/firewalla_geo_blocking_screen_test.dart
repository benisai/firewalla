import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/models/router.dart' as model;
import 'package:openwalla/screens/geo_blocking_screen.dart';
import 'package:openwalla/state/app_state.dart';

class _FakeGeoState extends ChangeNotifier implements AppState {
  _FakeGeoState({List<GeoBlockingRule>? items})
    : items =
          items ??
          const [
            GeoBlockingRule(
              uid: '1',
              scope: 'firewall',
              type: 'country',
              target: 'CN',
              disabled: false,
            ),
          ];

  List<GeoBlockingRule> items;
  int revision = 0;
  Map<String, Object?>? saved;
  final countries = const {'CN': 'China', 'US': 'United States'};
  final regions = const {'asia': 'Asia', 'europe': 'Europe'};
  final scopes = const [
    GeoBlockingScope(id: 'firewall', label: 'Firewall · All devices'),
    GeoBlockingScope(id: 'tag:1', label: 'Group · Kids', memberCount: 1),
    GeoBlockingScope(id: 'A8:8F:D9:54:3A:2E', label: 'Bens-Air · A8:8F:D9:54:3A:2E'),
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
  Future<GeoBlockingState> fetchFirewallaGeoBlocking() async => GeoBlockingState(
    revision: revision,
    items: List.of(items),
    countries: countries,
    regions: regions,
    scopes: scopes,
  );

  @override
  Future<void> saveFirewallaGeoBlocking({
    required String scope,
    required String type,
    required bool enabled,
    required List<String> targets,
  }) async {
    saved = {
      'revision': revision,
      'scope': scope,
      'type': type,
      'enabled': enabled,
      'targets': targets,
    };
    revision++;
    final next = <GeoBlockingRule>[];
    if (enabled) {
      final remaining = targets.toSet();
      for (final item in items) {
        if (item.scope != scope || item.type != type) {
          next.add(item);
          continue;
        }
        if (remaining.remove(item.target)) {
          next.add(
            GeoBlockingRule(
              uid: item.uid,
              scope: item.scope,
              type: item.type,
              target: item.target,
              disabled: false,
            ),
          );
        }
      }
      var host = next.length + 1;
      for (final target in remaining) {
        next.add(
          GeoBlockingRule(
            uid: '${host++}',
            scope: scope,
            type: type,
            target: target,
            disabled: false,
          ),
        );
      }
    } else {
      for (final item in items) {
        if (item.scope == scope && item.type == type) {
          next.add(
            GeoBlockingRule(
              uid: item.uid,
              scope: item.scope,
              type: item.type,
              target: item.target,
              disabled: true,
            ),
          );
        } else {
          next.add(item);
        }
      }
    }
    items = next;
    notifyListeners();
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
  Future<void> mount(WidgetTester tester, _FakeGeoState state) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [appStateProvider.overrideWith((ref) => state)],
        child: const MaterialApp(home: GeoBlockingScreen()),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('Firewalla geo-blocking bypasses feature gate and shows rules', (
    tester,
  ) async {
    final state = _FakeGeoState();
    await mount(tester, state);
    expect(find.text('Geo-Blocking is not installed'), findsNothing);
    expect(find.text('Protection enabled'), findsOneWidget);
    expect(find.text('China (CN)'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.textContaining('1 of 1 country rules enabled'),
      200,
    );
    expect(
      find.textContaining('1 of 1 country rules enabled'),
      findsOneWidget,
    );
    expect(find.text('GeoIP data and rule priority'), findsOneWidget);
  });

  testWidgets('Firewalla geo-blocking selects targets and applies list', (
    tester,
  ) async {
    final state = _FakeGeoState();
    await mount(tester, state);

    await tester.tap(find.byKey(const ValueKey('fw-geo-select')));
    await tester.pumpAndSettle();
    expect(find.text('Blocked Countries'), findsWidgets);
    await tester.tap(find.text('United States'));
    await tester.pump();
    await tester.tap(find.textContaining('Done'));
    await tester.pumpAndSettle();
    expect(find.text('United States (US)'), findsOneWidget);

    await tester.ensureVisible(
      find.byKey(const ValueKey('fw-geo-apply')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('fw-geo-apply')));
    await tester.pumpAndSettle();
    expect(find.text('Update geographic blocks?'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Apply'));
    await pumpAction(tester);
    expect(state.saved?['scope'], 'firewall');
    expect(state.saved?['type'], 'country');
    expect(state.saved?['enabled'], isTrue);
    expect(state.saved?['targets'], ['CN', 'US']);
    expect(find.text('United States (US)'), findsOneWidget);
  });

  testWidgets('Firewalla geo-blocking pauses and switches region type', (
    tester,
  ) async {
    final state = _FakeGeoState();
    await mount(tester, state);

    await tester.tap(find.byKey(const ValueKey('fw-geo-enabled')));
    await tester.pump();
    expect(find.text('Pause protection · Pending'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('fw-geo-apply')));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Apply'));
    await pumpAction(tester);
    expect(state.saved?['enabled'], isFalse);
    expect(state.items.single.disabled, isTrue);

    await tester.tap(find.text('Region'));
    await tester.pumpAndSettle();
    expect(find.text('Protection off'), findsOneWidget);
    expect(find.byKey(const ValueKey('fw-geo-select')), findsNothing);
  });

  testWidgets('Firewalla geo-blocking switches scope and fits narrow text', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 900);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    final state = _FakeGeoState();
    await mount(tester, state);
    expect(tester.takeException(), isNull);

    await tester.tap(find.byKey(const ValueKey('fw-geo-scope')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Group · Kids').last);
    await tester.pumpAndSettle();
    expect(find.text('Protection off'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
