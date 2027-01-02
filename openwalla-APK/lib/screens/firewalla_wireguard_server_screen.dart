import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/screens/firewalla_wireguard_client_screen.dart';
import 'package:openwalla/state/app_state.dart';
import 'package:openwalla/widgets/luci_app_bar.dart';
import 'package:openwalla/widgets/luci_toast.dart';
import 'package:url_launcher/url_launcher_string.dart';

class FirewallaVpnServerScreen extends ConsumerStatefulWidget {
  const FirewallaVpnServerScreen({super.key});

  @override
  ConsumerState<FirewallaVpnServerScreen> createState() =>
      _FirewallaVpnServerScreenState();
}

class _FirewallaVpnServerScreenState
    extends ConsumerState<FirewallaVpnServerScreen> {
  WireGuardServerSettings? _settings;
  List<WireGuardServerProfile> _profiles = const [];
  bool _isLoading = true;
  bool _isSaving = false;
  bool _hasStartedLoad = false;
  String? _error;

  Future<void> _load() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final appState = ref.read(appStateProvider);
      final settings = await appState.fetchWireGuardServerSettings();
      final profiles = await appState.fetchWireGuardServerProfiles(
        interfaceName: settings.interfaceName,
      );
      if (!mounted) return;
      setState(() {
        _settings = settings;
        _profiles = profiles;
        _isLoading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load VPN Server settings.';
        _isLoading = false;
      });
    }
  }

  WireGuardServerSettings _copySettings(
    WireGuardServerSettings settings, {
    bool? enabled,
    String? endpoint,
    int? listenPort,
    bool? running,
  }) {
    return WireGuardServerSettings(
      installed: settings.installed,
      configured: settings.configured,
      enabled: enabled ?? settings.enabled,
      interfaceName: settings.interfaceName,
      listenPort: listenPort ?? settings.listenPort,
      vpnAddress: settings.vpnAddress,
      internalIpAddress: settings.internalIpAddress,
      publicKey: settings.publicKey,
      endpoint: endpoint ?? settings.endpoint,
      running: running ?? settings.running,
      lanNetwork: settings.lanNetwork,
      dns: settings.dns,
    );
  }

  Future<void> _toggleServer(bool value) async {
    final settings = _settings;
    if (settings == null || _isSaving) return;
    if (value) {
      if (!settings.configured) {
        context.showToastWarning(
          'Set up WireGuard before enabling the server',
          subtitle: 'Configure server setup first.',
        );
        await _openSetup();
        return;
      }
      if (_profiles.isEmpty) {
        context.showToastWarning(
          'Add a client before enabling WireGuard',
          subtitle: 'WireGuard needs at least one client.',
        );
        return;
      }
    }
    setState(() => _isSaving = true);
    try {
      await ref
          .read(appStateProvider)
          .saveWireGuardServerSettings(
            _copySettings(settings, enabled: value),
          );
      if (!mounted) return;
      context.showToastSuccess(
        value ? 'WireGuard server enabled' : 'WireGuard server disabled',
      );
      await _load();
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not update WireGuard server',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
      await _load();
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  Future<void> _openSetup() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => const FirewallaWireGuardSetupScreen(),
      ),
    );
    if (mounted) await _load();
  }

  Future<void> _openClient() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => const FirewallaVpnClientScreen(),
      ),
    );
    if (mounted) await _load();
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: const LuciAppBar(title: 'VPN Server', showBack: true),
      body: SafeArea(
        top: false,
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
            children: [
              Text(
                'Host a WireGuard VPN on this router so your devices can connect securely from anywhere.',
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: colors.onSurfaceVariant,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 16),
              if (!_hasStartedLoad)
                _AutoStart(
                  onStart: () {
                    _hasStartedLoad = true;
                    _load();
                  },
                ),
              if (_isLoading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 48),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (_error != null)
                _ServerMessageCard(
                  message: _error!,
                  onRetry: _load,
                )
              else if (_settings != null) ...[
                _buildWireGuardCard(_settings!),
                const SizedBox(height: 12),
                _SurfaceCard(
                  child: ListTile(
                    key: const ValueKey('fw-vpn-client-open'),
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 4,
                    ),
                    leading: Icon(
                      Icons.vpn_lock_rounded,
                      color: colors.primary,
                    ),
                    title: const Text('VPN Client'),
                    subtitle: const Text(
                      'Connect this router to external WireGuard servers',
                    ),
                    trailing: const Icon(Icons.chevron_right_rounded),
                    onTap: _openClient,
                  ),
                ),
              ] else
                const SizedBox.shrink(),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildWireGuardCard(WireGuardServerSettings settings) {
    final colors = Theme.of(context).colorScheme;
    final status = !settings.configured
        ? 'Not set up'
        : settings.enabled
        ? (settings.running
              ? 'Running · UDP ${settings.listenPort}'
              : 'Enabled · not running')
        : 'Off';
    return _SurfaceCard(
      child: Column(
        children: [
          SwitchListTile.adaptive(
            key: const ValueKey('fw-wg-server-toggle'),
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 8,
            ),
            secondary: Icon(Icons.shield_outlined, color: colors.primary),
            title: const Text('WireGuard'),
            subtitle: Text(status),
            value: settings.enabled,
            onChanged: _isSaving ? null : _toggleServer,
          ),
          Divider(
            height: 1,
            color: colors.outlineVariant.withValues(alpha: 0.42),
          ),
          ListTile(
            key: const ValueKey('fw-wg-server-setup'),
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 6,
            ),
            leading: Icon(Icons.settings_ethernet_rounded, color: colors.primary),
            title: const Text('Setup'),
            subtitle: Text(
              settings.configured
                  ? (settings.endpoint.isEmpty
                        ? 'Public endpoint not set'
                        : settings.endpoint)
                  : 'DDNS and UDP port',
            ),
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  '${_profiles.length} Client(s)',
                  style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: colors.onSurfaceVariant,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(width: 4),
                const Icon(Icons.chevron_right_rounded),
              ],
            ),
            onTap: _openSetup,
          ),
        ],
      ),
    );
  }
}

class FirewallaWireGuardSetupScreen extends ConsumerStatefulWidget {
  const FirewallaWireGuardSetupScreen({super.key});

  @override
  ConsumerState<FirewallaWireGuardSetupScreen> createState() =>
      _FirewallaWireGuardSetupScreenState();
}

class _FirewallaWireGuardSetupScreenState
    extends ConsumerState<FirewallaWireGuardSetupScreen> {
  WireGuardServerSettings? _settings;
  List<WireGuardServerProfile> _profiles = const [];
  String _wanIpv4 = '';
  bool _isLoading = true;
  bool _isSaving = false;
  bool _hasStartedLoad = false;
  String? _error;

  Future<void> _load() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final appState = ref.read(appStateProvider);
      final settings = await appState.fetchWireGuardServerSettings();
      final results = await Future.wait<Object>([
        appState.fetchWireGuardServerProfiles(
          interfaceName: settings.interfaceName,
        ),
        appState.fetchFirewallaWanIpv4(),
      ]);
      if (!mounted) return;
      setState(() {
        _settings = settings;
        _profiles = results[0] as List<WireGuardServerProfile>;
        _wanIpv4 = results[1] as String;
        _isLoading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load WireGuard setup.';
        _isLoading = false;
      });
    }
  }

  WireGuardServerSettings _copySettings(
    WireGuardServerSettings settings, {
    bool? enabled,
    String? endpoint,
    int? listenPort,
    bool? running,
  }) {
    return WireGuardServerSettings(
      installed: settings.installed,
      configured: settings.configured,
      enabled: enabled ?? settings.enabled,
      interfaceName: settings.interfaceName,
      listenPort: listenPort ?? settings.listenPort,
      vpnAddress: settings.vpnAddress,
      internalIpAddress: settings.internalIpAddress,
      publicKey: settings.publicKey,
      endpoint: endpoint ?? settings.endpoint,
      running: running ?? settings.running,
      lanNetwork: settings.lanNetwork,
      dns: settings.dns,
    );
  }

  Future<void> _saveServerSetup({String? endpoint, int? listenPort}) async {
    final settings = _settings;
    if (settings == null || _isSaving) return;
    final nextPort = listenPort ?? settings.listenPort;
    if (nextPort < 1024 || nextPort > 65535) {
      context.showToastWarning('Enter a UDP port between 1024 and 65535.');
      return;
    }
    final nextEndpoint = (endpoint ?? settings.endpoint).trim();
    setState(() => _isSaving = true);
    try {
      await ref
          .read(appStateProvider)
          .saveWireGuardServerSettings(
            _copySettings(
              settings,
              listenPort: nextPort,
              endpoint: nextEndpoint,
            ),
          );
      if (!mounted) return;
      context.showToastSuccess(
        settings.configured
            ? 'Server setup saved'
            : 'WireGuard server set up',
      );
      await _load();
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not save server setup',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
      await _load();
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  bool _validEndpoint(String value) {
    if (value.isEmpty) return true;
    if (value.length > 253 || value.contains(' ') || value.contains('/')) {
      return false;
    }
    final parts = value.split('.');
    if (parts.length == 4 &&
        parts.every((part) {
          final number = int.tryParse(part);
          return number != null && number >= 0 && number <= 255;
        })) {
      return true;
    }
    return RegExp(r'^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$')
        .hasMatch(value);
  }

  Future<void> _editEndpoint() async {
    final settings = _settings;
    if (settings == null || _isSaving) return;
    final result = await showDialog<String>(
      context: context,
      builder: (dialogContext) => _EditValueDialog(
        title: 'DDNS / Public Endpoint',
        description:
            'Enter the public hostname or IPv4 address clients use to reach this server.',
        initialValue: settings.endpoint,
        label: 'Hostname or IPv4',
        hint: 'vpn.example.com',
        icon: Icons.public_rounded,
        note:
            'Automatic Firewalla DDNS is not available in local mode. Use a hostname or WAN IPv4 you control.',
        validate: (value) => _validEndpoint(value)
            ? null
            : 'Enter a valid hostname or IPv4 address',
      ),
    );
    if (result == null || !mounted) return;
    await _saveServerSetup(endpoint: result);
  }

  Future<void> _editPort() async {
    final settings = _settings;
    if (settings == null || _isSaving) return;
    final result = await showDialog<String>(
      context: context,
      builder: (dialogContext) => _EditValueDialog(
        title: 'UDP Port',
        description:
            'Choose the UDP port clients use to reach WireGuard. Forward it on your upstream router if needed.',
        initialValue: settings.listenPort.toString(),
        label: 'Port',
        hint: '51820',
        icon: Icons.settings_ethernet_rounded,
        keyboardType: TextInputType.number,
        note: settings.enabled
            ? 'Changing the port reconnects connected clients.'
            : null,
        validate: (value) {
          final port = int.tryParse(value);
          if (port == null || port < 1024 || port > 65535) {
            return 'Enter a UDP port between 1024 and 65535';
          }
          return null;
        },
      ),
    );
    if (result == null || !mounted) return;
    final port = int.tryParse(result);
    if (port == null) return;
    await _saveServerSetup(listenPort: port);
  }

  String _suggestTunnelIp() {
    final settings = _settings;
    final serverIp = (settings?.vpnAddress ?? '').split('/').first;
    final parts = serverIp.split('.');
    final prefix = parts.length == 4
        ? parts.take(3).join('.')
        : '10.189.0';
    final used = _profiles
        .map((profile) => profile.address.split('/').first.trim())
        .toSet();
    for (var host = 2; host < 255; host++) {
      final candidate = '$prefix.$host';
      if (!used.contains(candidate)) return candidate;
    }
    return '$prefix.2';
  }

  Future<void> _addClient() async {
    final settings = _settings;
    if (settings == null || _isSaving) return;
    if (!settings.configured) {
      context.showToastWarning(
        'Set up the server before adding a client',
        subtitle: 'Finish Server Setup first.',
      );
      return;
    }
    final result = await showDialog<_NewFirewallaClient>(
      context: context,
      builder: (context) => _AddFirewallaClientDialog(
        suggestedIp: _suggestTunnelIp(),
        endpointMissing: settings.endpoint.trim().isEmpty,
      ),
    );
    if (result == null || !mounted) return;
    final endpoint = settings.endpoint.trim().isNotEmpty
        ? settings.endpoint.trim()
        : _wanIpv4.trim();
    final dns = settings.dns.trim().isNotEmpty
        ? settings.dns.trim()
        : settings.vpnAddress.split('/').first;
    final allowedIps = result.internet
        ? '0.0.0.0/0'
        : (settings.lanNetwork.trim().isNotEmpty
              ? settings.lanNetwork.trim()
              : '192.168.0.0/16');
    setState(() => _isSaving = true);
    try {
      await ref
          .read(appStateProvider)
          .createWireGuardServerProfile(
            interfaceName: settings.interfaceName,
            name: result.name,
            address: '${result.ip}/32',
            endpoint: endpoint,
            dns: dns,
            allowedIps: allowedIps,
            context: context,
          );
      if (!mounted) return;
      context.showToastSuccess('Client added', subtitle: result.name);
      await _load();
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not add client',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  Future<void> _downloadProfile(WireGuardServerProfile profile) async {
    try {
      final safeName = profile.name.replaceAll(
        RegExp(r'[^A-Za-z0-9_-]+'),
        '-',
      );
      final path = await FilePicker.platform.saveFile(
        dialogTitle: 'Save WireGuard client config',
        fileName: '$safeName.conf',
        type: FileType.custom,
        allowedExtensions: const ['conf'],
        bytes: utf8.encode(profile.config),
      );
      if (mounted && path != null) {
        context.showToastSuccess('WireGuard config saved');
      }
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Unable to save WireGuard config',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
    }
  }

  Future<void> _revokeClient(WireGuardServerProfile profile) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Revoke client?'),
        content: Text(
          'Remove ${profile.name}? This client will no longer be able to connect.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('Revoke'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _isSaving = true);
    try {
      await ref
          .read(appStateProvider)
          .deleteWireGuardServerProfile(profile.section);
      if (!mounted) return;
      context.showToastSuccess('Client revoked', subtitle: profile.name);
      await _load();
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not revoke client',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  Future<void> _showClientDetails(WireGuardServerProfile profile) async {
    final action = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => _ClientDetailsSheet(profile: profile),
    );
    if (action == null || !mounted) return;
    if (action == 'download') {
      await _downloadProfile(profile);
    } else if (action == 'copy') {
      await Clipboard.setData(ClipboardData(text: profile.config));
      if (mounted) context.showToastSuccess('WireGuard config copied');
    } else if (action == 'revoke') {
      await _revokeClient(profile);
    }
  }

  Future<void> _openInstallGuide() async {
    try {
      final opened = await launchUrlString(
        'https://www.wireguard.com/install/',
        mode: LaunchMode.externalApplication,
      );
      if (!opened && mounted) {
        context.showToastError('Could not open the WireGuard install page');
      }
    } catch (_) {
      if (mounted) {
        context.showToastError('Could not open the WireGuard install page');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final settings = _settings;
    return Scaffold(
      appBar: const LuciAppBar(title: 'WireGuard Setup', showBack: true),
      body: SafeArea(
        top: false,
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
            children: [
              if (!_hasStartedLoad)
                _AutoStart(
                  onStart: () {
                    _hasStartedLoad = true;
                    _load();
                  },
                ),
              if (_isLoading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 48),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (_error != null)
                _ServerMessageCard(message: _error!, onRetry: _load)
              else if (settings != null) ...[
                const _SetupSectionLabel('1. Server Setup'),
                const SizedBox(height: 8),
                _SurfaceCard(
                  child: Column(
                    children: [
                      _SetupRow(
                        key: const ValueKey('fw-wg-setup-endpoint'),
                        label: 'DDNS / Public Endpoint',
                        value: settings.endpoint.trim().isEmpty
                            ? 'Not set'
                            : settings.endpoint.trim(),
                        muted: settings.endpoint.trim().isEmpty,
                        onTap: _isSaving ? null : _editEndpoint,
                      ),
                      const _SetupDivider(),
                      _SetupRow(
                        key: const ValueKey('fw-wg-setup-ip'),
                        label: 'IPv4 Address',
                        value: _wanIpv4.isEmpty ? 'Unavailable' : _wanIpv4,
                        muted: _wanIpv4.isEmpty,
                      ),
                      const _SetupDivider(),
                      _SetupRow(
                        key: const ValueKey('fw-wg-setup-port'),
                        label: 'Port',
                        value: 'UDP ${settings.listenPort}',
                        onTap: _isSaving ? null : _editPort,
                      ),
                      const _SetupDivider(),
                      _SetupRow(
                        key: const ValueKey('fw-wg-setup-status'),
                        label: 'Setup',
                        value: settings.configured ? 'Complete' : 'Not set up',
                        muted: !settings.configured,
                        valueColor: settings.configured ? colors.primary : null,
                        trailing: settings.configured
                            ? Icon(
                                Icons.check_circle_rounded,
                                color: colors.primary,
                                size: 22,
                              )
                            : null,
                        onTap: settings.configured || _isSaving
                            ? null
                            : _saveServerSetup,
                      ),
                    ],
                  ),
                ),
                if (settings.enabled && !settings.running) ...[
                  const SizedBox(height: 10),
                  _InlineNote(
                    message:
                        'WireGuard is enabled but not running. Refresh or check the router network service.',
                    isError: true,
                  ),
                ],
                const SizedBox(height: 22),
                const _SetupSectionLabel('2. App Installation'),
                const SizedBox(height: 8),
                _SurfaceCard(
                  child: ListTile(
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 4,
                    ),
                    leading: Icon(
                      Icons.phone_android_rounded,
                      color: colors.primary,
                    ),
                    title: const Text('WireGuard App'),
                    subtitle: const Text(
                      'Install the official app on each client device.',
                    ),
                    trailing: const Icon(Icons.open_in_new_rounded, size: 20),
                    onTap: _openInstallGuide,
                  ),
                ),
                const SizedBox(height: 22),
                Row(
                  children: [
                    const Expanded(
                      child: _SetupSectionLabel('3. Client Setup'),
                    ),
                    if (_isSaving)
                      const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                if (_profiles.isEmpty)
                  _SurfaceCard(
                    child: ListTile(
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 4,
                      ),
                      leading: Icon(
                        Icons.devices_outlined,
                        color: colors.onSurfaceVariant,
                      ),
                      title: const Text('No clients yet'),
                      subtitle: const Text(
                        'Add a client to create a WireGuard configuration.',
                      ),
                    ),
                  )
                else
                  _SurfaceCard(
                    child: Column(
                      children: [
                        for (var index = 0; index < _profiles.length; index++)
                          ...[
                            if (index > 0) const _SetupDivider(),
                            _ClientRow(
                              key: ValueKey(
                                'fw-wg-client-${_profiles[index].section}',
                              ),
                              profile: _profiles[index],
                              onTap: _isSaving
                                  ? null
                                  : () => _showClientDetails(_profiles[index]),
                            ),
                          ],
                      ],
                    ),
                  ),
                const SizedBox(height: 12),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.tonalIcon(
                    key: const ValueKey('fw-wg-add-client'),
                    onPressed: _isSaving ? null : _addClient,
                    icon: const Icon(Icons.person_add_alt_1_rounded),
                    label: const Text('Add a Client'),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _AutoStart extends StatelessWidget {
  final VoidCallback onStart;

  const _AutoStart({required this.onStart});

  @override
  Widget build(BuildContext context) {
    WidgetsBinding.instance.addPostFrameCallback((_) => onStart());
    return const SizedBox.shrink();
  }
}

class _SurfaceCard extends StatelessWidget {
  final Widget child;

  const _SurfaceCard({required this.child});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Material(
      color: colors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(8),
        side: BorderSide(color: colors.outlineVariant.withValues(alpha: 0.42)),
      ),
      clipBehavior: Clip.antiAlias,
      child: ListTileTheme(
        data: ListTileTheme.of(context).copyWith(
          titleTextStyle: Theme.of(context).textTheme.titleMedium?.copyWith(
            color: colors.onSurface,
            fontWeight: FontWeight.w900,
          ),
          subtitleTextStyle: Theme.of(
            context,
          ).textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
        ),
        child: child,
      ),
    );
  }
}

class _SetupSectionLabel extends StatelessWidget {
  final String text;

  const _SetupSectionLabel(this.text);

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Text(
      text,
      style: Theme.of(context).textTheme.labelLarge?.copyWith(
        color: colors.onSurfaceVariant,
        fontWeight: FontWeight.w900,
        letterSpacing: 0.4,
      ),
    );
  }
}

class _SetupDivider extends StatelessWidget {
  const _SetupDivider();

  @override
  Widget build(BuildContext context) {
    return Divider(
      height: 1,
      color: Theme.of(
        context,
      ).colorScheme.outlineVariant.withValues(alpha: 0.42),
    );
  }
}

class _SetupRow extends StatelessWidget {
  final String label;
  final String value;
  final bool muted;
  final Color? valueColor;
  final Widget? trailing;
  final VoidCallback? onTap;

  const _SetupRow({
    super.key,
    required this.label,
    required this.value,
    this.muted = false,
    this.valueColor,
    this.trailing,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final valueStyle = Theme.of(context).textTheme.bodyMedium?.copyWith(
      color: valueColor ?? (muted ? colors.onSurfaceVariant : colors.onSurface),
      fontWeight: FontWeight.w800,
    );
    return ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
      title: Text(
        label,
        style: Theme.of(
          context,
        ).textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w900),
      ),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 190),
            child: Text(
              value,
              textAlign: TextAlign.right,
              overflow: TextOverflow.ellipsis,
              style: valueStyle,
            ),
          ),
          if (trailing != null) ...[const SizedBox(width: 6), trailing!],
          if (onTap != null) ...[
            const SizedBox(width: 2),
            const Icon(Icons.chevron_right_rounded),
          ],
        ],
      ),
      onTap: onTap,
    );
  }
}

class _ClientRow extends StatelessWidget {
  final WireGuardServerProfile profile;
  final VoidCallback? onTap;

  const _ClientRow({super.key, required this.profile, this.onTap});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final ip = profile.address.split('/').first;
    return ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
      leading: Icon(Icons.vpn_key_outlined, color: colors.primary),
      title: Text(profile.name),
      subtitle: Text('$ip · ${profile.accessLabel}'),
      trailing: const Icon(Icons.chevron_right_rounded),
      onTap: onTap,
    );
  }
}

class _ClientDetailsSheet extends StatelessWidget {
  final WireGuardServerProfile profile;

  const _ClientDetailsSheet({required this.profile});

  String _formatBytes(int bytes) {
    if (bytes < 1024) return '$bytes B';
    if (bytes < 1024 * 1024) {
      return '${(bytes / 1024).toStringAsFixed(1)} KB';
    }
    if (bytes < 1024 * 1024 * 1024) {
      return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
    }
    return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(1)} GB';
  }

  String _handshakeLabel() {
    if (profile.lastHandshake <= 0) return 'No handshake yet';
    final time = DateTime.fromMillisecondsSinceEpoch(
      profile.lastHandshake * 1000,
    );
    final date = time.toLocal();
    String two(int value) => value.toString().padLeft(2, '0');
    return '${date.year}-${two(date.month)}-${two(date.day)} ${two(date.hour)}:${two(date.minute)}';
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final canUseConfig = profile.hasClientPrivateKey;
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(Icons.vpn_key_rounded, color: colors.primary),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    profile.name,
                    style: Theme.of(context).textTheme.titleLarge?.copyWith(
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            _DetailRow(label: 'Tunnel IP', value: profile.address),
            _DetailRow(label: 'Access', value: profile.accessLabel),
            _DetailRow(label: 'Last handshake', value: _handshakeLabel()),
            _DetailRow(
              label: 'Traffic',
              value:
                  '${_formatBytes(profile.rxBytes)} received · ${_formatBytes(profile.txBytes)} sent',
            ),
            if (!canUseConfig) ...[
              const SizedBox(height: 12),
              _InlineNote(
                message:
                    'This client was created on another device. Its private key is not stored on this phone.',
              ),
            ],
            const SizedBox(height: 16),
            FilledButton.icon(
              key: const ValueKey('fw-wg-client-download'),
              onPressed: canUseConfig
                  ? () => Navigator.of(context).pop('download')
                  : null,
              icon: const Icon(Icons.download_rounded),
              label: const Text('Download Config'),
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              key: const ValueKey('fw-wg-client-copy'),
              onPressed: canUseConfig
                  ? () => Navigator.of(context).pop('copy')
                  : null,
              icon: const Icon(Icons.copy_rounded),
              label: const Text('Copy Config'),
            ),
            const SizedBox(height: 8),
            TextButton.icon(
              key: const ValueKey('fw-wg-client-revoke'),
              onPressed: () => Navigator.of(context).pop('revoke'),
              style: TextButton.styleFrom(foregroundColor: colors.error),
              icon: const Icon(Icons.delete_outline_rounded),
              label: const Text('Revoke Client'),
            ),
          ],
        ),
      ),
    );
  }
}

class _DetailRow extends StatelessWidget {
  final String label;
  final String value;

  const _DetailRow({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 112,
            child: Text(
              label,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: colors.onSurfaceVariant,
                fontWeight: FontWeight.w800,
              ),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: colors.onSurface,
                fontWeight: FontWeight.w800,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _EditValueDialog extends StatefulWidget {
  final String title;
  final String description;
  final String initialValue;
  final String label;
  final String hint;
  final IconData icon;
  final String? note;
  final TextInputType? keyboardType;
  final String? Function(String value) validate;

  const _EditValueDialog({
    required this.title,
    required this.description,
    required this.initialValue,
    required this.label,
    required this.hint,
    required this.icon,
    required this.validate,
    this.note,
    this.keyboardType,
  });

  @override
  State<_EditValueDialog> createState() => _EditValueDialogState();
}

class _EditValueDialogState extends State<_EditValueDialog> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.initialValue);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() {
    final value = _controller.text.trim();
    final error = widget.validate(value);
    if (error != null) {
      context.showToastWarning(error);
      return;
    }
    Navigator.of(context).pop(value);
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return AlertDialog(
      title: Text(widget.title),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(widget.description),
          const SizedBox(height: 12),
          TextField(
            controller: _controller,
            autofocus: true,
            autocorrect: false,
            enableSuggestions: false,
            keyboardType: widget.keyboardType,
            decoration: InputDecoration(
              labelText: widget.label,
              hintText: widget.hint,
              prefixIcon: Icon(widget.icon),
              border: const OutlineInputBorder(),
            ),
            onSubmitted: (_) => _submit(),
          ),
          if (widget.note != null) ...[
            const SizedBox(height: 10),
            Text(
              widget.note!,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: colors.onSurfaceVariant,
              ),
            ),
          ],
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(onPressed: _submit, child: const Text('Save')),
      ],
    );
  }
}

class _NewFirewallaClient {
  final String name;
  final String ip;
  final bool internet;

  const _NewFirewallaClient({
    required this.name,
    required this.ip,
    required this.internet,
  });
}

class _AddFirewallaClientDialog extends StatefulWidget {
  final String suggestedIp;
  final bool endpointMissing;

  const _AddFirewallaClientDialog({
    required this.suggestedIp,
    required this.endpointMissing,
  });

  @override
  State<_AddFirewallaClientDialog> createState() =>
      _AddFirewallaClientDialogState();
}

class _AddFirewallaClientDialogState extends State<_AddFirewallaClientDialog> {
  late final TextEditingController _name;
  late final TextEditingController _ip;
  bool _internet = true;

  @override
  void initState() {
    super.initState();
    _name = TextEditingController();
    _ip = TextEditingController(text: widget.suggestedIp);
  }

  @override
  void dispose() {
    _name.dispose();
    _ip.dispose();
    super.dispose();
  }

  bool _validIpv4(String value) {
    final parts = value.split('.');
    if (parts.length != 4) return false;
    return parts.every((part) {
      final number = int.tryParse(part);
      return number != null && number >= 0 && number <= 255;
    });
  }

  void _submit() {
    final name = _name.text.trim();
    final ip = _ip.text.trim();
    if (name.isEmpty) {
      context.showToastWarning('Enter a client name');
      return;
    }
    if (!_validIpv4(ip)) {
      context.showToastWarning('Enter a valid tunnel IPv4 address');
      return;
    }
    Navigator.of(context).pop(
      _NewFirewallaClient(name: name, ip: ip, internet: _internet),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return AlertDialog(
      title: const Text('Add a Client'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              controller: _name,
              autofocus: true,
              decoration: const InputDecoration(
                labelText: 'Client Name',
                hintText: 'Phone',
                prefixIcon: Icon(Icons.devices_other_rounded),
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _ip,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'Tunnel IP',
                prefixIcon: Icon(Icons.tag_rounded),
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 8),
            SwitchListTile.adaptive(
              contentPadding: EdgeInsets.zero,
              title: const Text('Allow Internet Access'),
              subtitle: Text(
                _internet
                    ? 'Client can also reach the internet through the VPN.'
                    : 'Client can reach this router’s main LAN only.',
              ),
              value: _internet,
              onChanged: (value) => setState(() => _internet = value),
            ),
            if (widget.endpointMissing) ...[
              const SizedBox(height: 6),
              Text(
                'No public endpoint is set yet. Configure DDNS / Public Endpoint in Server Setup so the client config has a reachable address.',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: colors.error,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton.icon(
          onPressed: _submit,
          icon: const Icon(Icons.add_rounded),
          label: const Text('Add Client'),
        ),
      ],
    );
  }
}

class _InlineNote extends StatelessWidget {
  final String message;
  final bool isError;

  const _InlineNote({required this.message, this.isError = false});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final background = isError
        ? colors.errorContainer.withValues(alpha: 0.34)
        : colors.surfaceContainerHighest.withValues(alpha: 0.35);
    final foreground = isError
        ? colors.onErrorContainer
        : colors.onSurfaceVariant;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        message,
        style: Theme.of(context).textTheme.bodySmall?.copyWith(
          color: foreground,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class _ServerMessageCard extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _ServerMessageCard({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return _SurfaceCard(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Row(
              children: [
                Icon(Icons.error_outline_rounded, color: colors.error),
                const SizedBox(width: 10),
                Expanded(child: Text(message)),
              ],
            ),
            const SizedBox(height: 12),
            OutlinedButton.icon(
              onPressed: onRetry,
              icon: const Icon(Icons.refresh_rounded),
              label: const Text('Retry'),
            ),
          ],
        ),
      ),
    );
  }
}
