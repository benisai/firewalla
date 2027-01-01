import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:openwalla/config/app_config.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/models/firewalla_router.dart';
import 'package:openwalla/theme/openwalla_theme.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _addressController = TextEditingController();
  final _keyController = TextEditingController();
  final _nameController = TextEditingController();
  bool _obscureKey = true;
  bool _advanced = false;

  @override
  void initState() {
    super.initState();
    final state = ref.read(firewallaStateProvider);
    final router = state.selectedRouter;
    if (router != null) {
      _addressController.text = router.address;
      _keyController.text = router.adminKey;
      _nameController.text = router.name;
    }
  }

  @override
  void dispose() {
    _addressController.dispose();
    _keyController.dispose();
    _nameController.dispose();
    super.dispose();
  }

  Future<void> _connect({FirewallaRouter? saved}) async {
    final state = ref.read(firewallaStateProvider);
    if (saved != null) {
      await state.reconnectSavedRouter(saved.id, context: context);
      return;
    }
    if (!_formKey.currentState!.validate()) return;
    final ok = await state.connect(
      address: _addressController.text,
      adminKey: _keyController.text,
      name: _nameController.text,
      context: context,
    );
    if (!ok && mounted && state.error != null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(state.error!)),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(firewallaStateProvider);
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final saved = state.routers;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 430),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Image.asset(
                    'assets/branding/openwalla-mark.png',
                    width: 84,
                    height: 84,
                    filterQuality: FilterQuality.high,
                  ),
                  const SizedBox(height: 18),
                  Text(
                    AppConfig.appName,
                    textAlign: TextAlign.center,
                    style: theme.textTheme.headlineMedium?.copyWith(
                      fontWeight: FontWeight.w800,
                      color: colors.onSurface,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Connect to your Firewalla standalone router',
                    textAlign: TextAlign.center,
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                  const SizedBox(height: 24),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(18),
                      child: Form(
                        key: _formKey,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            TextFormField(
                              controller: _addressController,
                              keyboardType: TextInputType.url,
                              textInputAction: TextInputAction.next,
                              decoration: const InputDecoration(
                                labelText: 'Router address',
                                hintText: '192.168.1.1 or https://host:8838',
                                prefixIcon: Icon(Icons.router_outlined),
                                border: OutlineInputBorder(),
                              ),
                              validator: (value) {
                                if (value == null || value.trim().isEmpty) {
                                  return 'Enter the router address';
                                }
                                return null;
                              },
                            ),
                            const SizedBox(height: 14),
                            TextFormField(
                              controller: _keyController,
                              obscureText: _obscureKey,
                              textInputAction: TextInputAction.done,
                              onFieldSubmitted: (_) => _connect(),
                              decoration: InputDecoration(
                                labelText: 'Administrator key',
                                prefixIcon: const Icon(Icons.key_outlined),
                                border: const OutlineInputBorder(),
                                suffixIcon: IconButton(
                                  tooltip: _obscureKey ? 'Show key' : 'Hide key',
                                  onPressed: () => setState(
                                    () => _obscureKey = !_obscureKey,
                                  ),
                                  icon: Icon(
                                    _obscureKey
                                        ? Icons.visibility_outlined
                                        : Icons.visibility_off_outlined,
                                  ),
                                ),
                              ),
                              validator: (value) {
                                if (value == null || value.trim().isEmpty) {
                                  return 'Enter the administrator key';
                                }
                                return null;
                              },
                            ),
                            const SizedBox(height: 8),
                            TextButton.icon(
                              onPressed: () =>
                                  setState(() => _advanced = !_advanced),
                              icon: Icon(
                                _advanced
                                    ? Icons.expand_less
                                    : Icons.expand_more,
                              ),
                              label: const Text('Optional router name'),
                              style: TextButton.styleFrom(
                                alignment: Alignment.centerLeft,
                              ),
                            ),
                            if (_advanced)
                              TextFormField(
                                controller: _nameController,
                                decoration: const InputDecoration(
                                  labelText: 'Router name',
                                  hintText: 'Home firewall',
                                  prefixIcon: Icon(Icons.label_outline),
                                  border: OutlineInputBorder(),
                                ),
                              ),
                            const SizedBox(height: 16),
                            FilledButton.icon(
                              onPressed: state.busy ? null : () => _connect(),
                              icon: state.busy
                                  ? const SizedBox(
                                      width: 18,
                                      height: 18,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    )
                                  : const Icon(Icons.login),
                              label: Text(
                                state.busy ? 'Connecting…' : 'Connect',
                              ),
                              style: FilledButton.styleFrom(
                                minimumSize: const Size.fromHeight(48),
                              ),
                            ),
                            if (state.error != null) ...[
                              const SizedBox(height: 12),
                              Text(
                                state.error!,
                                key: const Key('loginError'),
                                textAlign: TextAlign.center,
                                style: TextStyle(
                                  color: OpenwallaTheme.bad,
                                  fontSize: 13,
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                  ),
                  if (saved.isNotEmpty) ...[
                    const SizedBox(height: 22),
                    Text(
                      'Saved routers',
                      style: theme.textTheme.titleSmall?.copyWith(
                        color: colors.onSurfaceVariant,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 8),
                    for (final router in saved)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Card(
                          child: ListTile(
                            leading: const Icon(Icons.router_outlined),
                            title: Text(router.name),
                            subtitle: Text(
                              '${router.useHttps ? 'https' : 'http'}://${router.address}',
                            ),
                            trailing: const Icon(Icons.chevron_right),
                            onTap: state.busy
                                ? null
                                : () => _connect(saved: router),
                          ),
                        ),
                      ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
