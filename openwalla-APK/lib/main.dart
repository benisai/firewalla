import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:openwalla/screens/login_screen.dart';
import 'package:openwalla/screens/main_screen.dart';
import 'package:openwalla/screens/splash_screen.dart';
import 'package:openwalla/state/firewalla_state.dart';
import 'package:openwalla/theme/openwalla_theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(ProviderScope(child: const FirewallaApp()));
}

final firewallaStateProvider = ChangeNotifierProvider<FirewallaState>(
  (ref) => FirewallaState.instance,
);

class FirewallaApp extends ConsumerStatefulWidget {
  const FirewallaApp({super.key});

  @override
  ConsumerState<FirewallaApp> createState() => _FirewallaAppState();
}

class _FirewallaAppState extends ConsumerState<FirewallaApp> {
  @override
  void initState() {
    super.initState();
    Future.microtask(() => ref.read(firewallaStateProvider).initialize());
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(firewallaStateProvider);
    return MaterialApp(
      title: 'Openwalla',
      debugShowCheckedModeBanner: false,
      theme: OpenwallaTheme.build(
        Brightness.light,
        OpenwallaThemeAccent.blue,
      ),
      darkTheme: OpenwallaTheme.build(
        Brightness.dark,
        OpenwallaThemeAccent.blue,
      ),
      themeMode: ThemeMode.dark,
      home: state.initializing
          ? const SplashScreen()
          : state.isAuthenticated
          ? const MainScreen()
          : const LoginScreen(),
    );
  }
}
