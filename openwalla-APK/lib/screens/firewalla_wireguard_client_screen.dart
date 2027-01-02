import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/state/app_state.dart';
import 'package:openwalla/widgets/luci_app_bar.dart';
import 'package:openwalla/widgets/luci_toast.dart';

class FirewallaVpnClientScreen extends ConsumerStatefulWidget {
  const FirewallaVpnClientScreen({super.key});

  @override
  ConsumerState<FirewallaVpnClientScreen> createState() =>
      _FirewallaVpnClientScreenState();
}

class _FirewallaVpnClientScreenState
    extends ConsumerState<FirewallaVpnClientScreen> {
  WireGuardClientSettings? _settings;
  String _clientName = 'WireGuard Connection';
  VpnRoutingSettings _routing = VpnRoutingSettings.defaults;
  bool _isLoading = true;
  bool _hasStartedLoad = false;
  String? _error;

  Future<void> _load() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final appState = ref.read(appStateProvider);
      final settings = await appState.fetchWireGuardClientSettings();
      final name = await appState.fetchFirewallaWgClientName();
      final routing = await appState.fetchFirewallaVpnRouting();
      if (!mounted) return;
      setState(() {
        _settings = settings;
        _clientName = name;
        _routing = routing;
        _isLoading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load VPN Client settings.';
        _isLoading = false;
      });
    }
  }

  String _statusLabel(WireGuardClientSettings settings) {
    if (settings.enabled) {
      if (!settings.running) return 'Error';
      if (settings.recent) return 'Connected';
      return 'No recent handshake';
    }
    return settings.configured ? 'Off' : 'Not configured';
  }

  Color _statusColor(
    BuildContext context,
    WireGuardClientSettings settings,
  ) {
    final colors = Theme.of(context).colorScheme;
    if (!settings.enabled) return colors.onSurfaceVariant;
    if (!settings.running) return colors.error;
    if (settings.recent) return const Color(0xFF20CF70);
    return const Color(0xFFEAB308);
  }

  String _applyToSummary() {
    if (_routing.rules.isEmpty) {
      return _routing.defaultVpn ? 'All devices' : 'No devices';
    }
    final count = _routing.rules.length;
    return '$count Rule${count == 1 ? '' : 's'}';
  }

  Future<void> _createConnection() async {
    final type = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => const _CreateVpnTypeSheet(),
    );
    if (type == null || !mounted) return;
    if (type == 'site') {
      await showDialog<void>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('Site to Site VPN'),
          content: const Text(
            'Site-to-site WireGuard setup is not available in this build yet. Use 3rd-Party VPN or Remote Access VPN to connect this router to a WireGuard server.',
          ),
          actions: [
            FilledButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('OK'),
            ),
          ],
        ),
      );
      return;
    }
    if (_settings?.configured == true) {
      final proceed = await showDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('Replace current connection?'),
          content: const Text(
            'The local Firewalla API supports one WireGuard client connection. Creating a new connection will replace the current settings.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(dialogContext).pop(true),
              child: const Text('Continue'),
            ),
          ],
        ),
      );
      if (proceed != true || !mounted) return;
    }
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => const FirewallaCreateThirdPartyVpnScreen(),
      ),
    );
    if (mounted) await _load();
  }

  Future<void> _openConnection() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => FirewallaWireGuardClientDetailScreen(
          initialName: _clientName,
          isNew: _settings?.configured != true,
        ),
      ),
    );
    if (mounted) await _load();
  }

  Future<void> _openApplyTo() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => const FirewallaVpnApplyToScreen(),
      ),
    );
    if (mounted) await _load();
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final settings = _settings;
    return Scaffold(
      appBar: const LuciAppBar(title: 'VPN Client', showBack: true),
      body: SafeArea(
        top: false,
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
            children: [
              Text(
                'Connect this router to other WireGuard VPN servers and choose which devices use the tunnel.',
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
              _ClientSurfaceCard(
                child: ListTile(
                  key: const ValueKey('fw-wg-client-create'),
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 4,
                  ),
                  leading: Icon(Icons.add_circle_outline_rounded, color: colors.primary),
                  title: Text(
                    'Create VPN Connection',
                    style: TextStyle(
                      color: colors.primary,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  onTap: _createConnection,
                ),
              ),
              const SizedBox(height: 12),
              if (_isLoading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 48),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (_error != null)
                _ClientMessageCard(message: _error!, onRetry: _load)
              else if (settings != null && settings.configured)
                _buildConnectionCard(settings)
              else
                _ClientSurfaceCard(
                  child: ListTile(
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 4,
                    ),
                    leading: Icon(
                      Icons.vpn_lock_outlined,
                      color: colors.onSurfaceVariant,
                    ),
                    title: const Text('No VPN connections yet'),
                    subtitle: const Text(
                      'Create a WireGuard connection to an external or self-hosted server.',
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildConnectionCard(WireGuardClientSettings settings) {
    final colors = Theme.of(context).colorScheme;
    final status = _statusLabel(settings);
    final statusColor = _statusColor(context, settings);
    final titleStyle = Theme.of(context).textTheme.titleMedium?.copyWith(
      color: colors.onSurface,
      fontWeight: FontWeight.w900,
    );
    final subtitleStyle = Theme.of(context).textTheme.bodySmall?.copyWith(
      color: colors.onSurfaceVariant,
    );
    return _ClientSurfaceCard(
      child: Column(
        children: [
          InkWell(
            key: const ValueKey('fw-wg-client-connection'),
            onTap: _openConnection,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              child: Row(
                children: [
                  Icon(Icons.vpn_key_outlined, color: colors.primary),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(_clientName, style: titleStyle),
                        const SizedBox(height: 2),
                        Text('WireGuard', style: subtitleStyle),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  Flexible(
                    child: Text(
                      status,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.right,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: statusColor,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  const SizedBox(width: 2),
                  const Icon(Icons.chevron_right_rounded),
                ],
              ),
            ),
          ),
          const _ClientDivider(),
          InkWell(
            key: const ValueKey('fw-wg-client-apply-to'),
            onTap: _openApplyTo,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              child: Row(
                children: [
                  Expanded(child: Text('Apply To', style: titleStyle)),
                  const SizedBox(width: 8),
                  Flexible(
                    child: Text(
                      _applyToSummary(),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      textAlign: TextAlign.right,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: colors.onSurfaceVariant,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  const SizedBox(width: 2),
                  const Icon(Icons.chevron_right_rounded),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class FirewallaCreateThirdPartyVpnScreen extends ConsumerStatefulWidget {
  const FirewallaCreateThirdPartyVpnScreen({super.key});

  @override
  ConsumerState<FirewallaCreateThirdPartyVpnScreen> createState() =>
      _FirewallaCreateThirdPartyVpnScreenState();
}

class _FirewallaCreateThirdPartyVpnScreenState
    extends ConsumerState<FirewallaCreateThirdPartyVpnScreen> {
  bool _busy = false;

  Future<void> _importProfile() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final result = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: const ['conf', 'txt'],
        withData: true,
      );
      final file = result?.files.single;
      final bytes = file?.bytes;
      if (bytes == null) return;
      final text = utf8.decode(bytes, allowMalformed: true);
      final parsed = FirewallaWgConfig.parse(text);
      if (parsed == null) {
        if (mounted) {
          context.showToastError(
            'This does not look like a WireGuard client configuration',
          );
        }
        return;
      }
      final baseName = (file?.name ?? 'WireGuard Connection')
          .replaceFirst(RegExp(r'\.(conf|txt)$', caseSensitive: false), '')
          .trim();
      if (!mounted) return;
      final proceed = await _confirmPrivateKeySkip(
        parsed.hasPrivateKey,
        context,
      );
      if (proceed != true || !mounted) return;
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => FirewallaWireGuardClientDetailScreen(
            initialName: baseName.isEmpty ? 'WireGuard Connection' : baseName,
            prefill: parsed,
            isNew: true,
            privateKeySkipped: parsed.hasPrivateKey,
          ),
        ),
      );
      if (mounted) Navigator.of(context).pop();
    } catch (error) {
      if (mounted) {
        context.showToastError(
          'Unable to read WireGuard profile',
          subtitle: error.toString().replaceFirst('Bad state: ', ''),
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _scanQr() async {
    await showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Scan QR Code'),
        content: const Text(
          'QR scanning is not available in this build yet. Use Import Profile or Create from scratch.',
        ),
        actions: [
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('OK'),
          ),
        ],
      ),
    );
  }

  Future<void> _createFromScratch() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => const FirewallaCreateFromScratchScreen(),
      ),
    );
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: const LuciAppBar(title: 'Create 3rd-party VPN', showBack: true),
      body: SafeArea(
        top: false,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
          children: [
            const _ClientSectionLabel('VPN Protocol'),
            const SizedBox(height: 8),
            _ClientSurfaceCard(
              child: ListTile(
                contentPadding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 4,
                ),
                title: const Text('WireGuard'),
                subtitle: const Text(
                  'Only WireGuard is supported in this build.',
                ),
                trailing: Icon(Icons.check_rounded, color: colors.primary),
              ),
            ),
            const SizedBox(height: 22),
            const _ClientSectionLabel('Configuration'),
            const SizedBox(height: 8),
            _ClientSurfaceCard(
              child: Column(
                children: [
                  ListTile(
                    key: const ValueKey('fw-wg-client-import-profile'),
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 2,
                    ),
                    leading: Icon(Icons.folder_open_rounded, color: colors.primary),
                    title: Text(
                      'Import Profile',
                      style: TextStyle(
                        color: colors.primary,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    enabled: !_busy,
                    onTap: _busy ? null : _importProfile,
                  ),
                  const _ClientDivider(),
                  ListTile(
                    key: const ValueKey('fw-wg-client-scan-qr'),
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 2,
                    ),
                    leading: Icon(
                      Icons.qr_code_scanner_rounded,
                      color: colors.primary,
                    ),
                    title: Text(
                      'Scan QR Code',
                      style: TextStyle(
                        color: colors.primary,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    onTap: _scanQr,
                  ),
                  const _ClientDivider(),
                  ListTile(
                    key: const ValueKey('fw-wg-client-scratch'),
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 2,
                    ),
                    leading: Icon(
                      Icons.description_outlined,
                      color: colors.primary,
                    ),
                    title: Text(
                      'Create from scratch',
                      style: TextStyle(
                        color: colors.primary,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    onTap: _createFromScratch,
                  ),
                ],
              ),
            ),
            if (_busy) ...[
              const SizedBox(height: 16),
              const Center(child: CircularProgressIndicator()),
            ],
          ],
        ),
      ),
    );
  }
}

class FirewallaCreateFromScratchScreen extends StatefulWidget {
  const FirewallaCreateFromScratchScreen({super.key});

  @override
  State<FirewallaCreateFromScratchScreen> createState() =>
      _FirewallaCreateFromScratchScreenState();
}

class _FirewallaCreateFromScratchScreenState
    extends State<FirewallaCreateFromScratchScreen> {
  final _nameController = TextEditingController();
  final _configController = TextEditingController();

  @override
  void dispose() {
    _nameController.dispose();
    _configController.dispose();
    super.dispose();
  }

  Future<void> _create() async {
    final name = _nameController.text.trim();
    if (name.isEmpty) {
      context.showToastWarning('Enter a profile name');
      return;
    }
    final text = _configController.text.trim();
    FirewallaWgConfig? parsed;
    if (text.isNotEmpty) {
      parsed = FirewallaWgConfig.parse(text);
      if (parsed == null) {
        context.showToastError(
          'This does not look like a WireGuard client configuration',
        );
        return;
      }
      final proceed = await _confirmPrivateKeySkip(parsed.hasPrivateKey, context);
      if (proceed != true || !mounted) return;
    }
    if (!mounted) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => FirewallaWireGuardClientDetailScreen(
          initialName: name,
          prefill: parsed,
          isNew: true,
          privateKeySkipped: parsed?.hasPrivateKey == true,
        ),
      ),
    );
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: const LuciAppBar(title: 'Create from scratch', showBack: true),
      body: SafeArea(
        top: false,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
          children: [
            const _ClientSectionLabel('Name'),
            const SizedBox(height: 8),
            TextField(
              key: const ValueKey('fw-wg-client-profile-name'),
              controller: _nameController,
              textCapitalization: TextCapitalization.words,
              decoration: const InputDecoration(
                hintText: 'Profile Name',
                border: OutlineInputBorder(),
              ),
              onChanged: (_) => setState(() {}),
            ),
            const SizedBox(height: 20),
            const _ClientSectionLabel('Configuration'),
            const SizedBox(height: 8),
            TextField(
              key: const ValueKey('fw-wg-client-config-text'),
              controller: _configController,
              minLines: 10,
              maxLines: 20,
              autocorrect: false,
              enableSuggestions: false,
              decoration: const InputDecoration(
                hintText:
                    'Paste a WireGuard configuration, or leave blank to enter settings manually.',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 20),
            FilledButton(
              key: const ValueKey('fw-wg-client-create-submit'),
              onPressed: _nameController.text.trim().isEmpty ? null : _create,
              child: const Text('Create'),
            ),
          ],
        ),
      ),
    );
  }
}

class FirewallaWireGuardClientDetailScreen extends ConsumerStatefulWidget {
  final String? initialName;
  final FirewallaWgConfig? prefill;
  final bool isNew;
  final bool privateKeySkipped;

  const FirewallaWireGuardClientDetailScreen({
    super.key,
    this.initialName,
    this.prefill,
    this.isNew = false,
    this.privateKeySkipped = false,
  });

  @override
  ConsumerState<FirewallaWireGuardClientDetailScreen> createState() =>
      _FirewallaWireGuardClientDetailScreenState();
}

class _FirewallaWireGuardClientDetailScreenState
    extends ConsumerState<FirewallaWireGuardClientDetailScreen> {
  WireGuardClientSettings? _settings;
  bool _isLoading = true;
  bool _isSaving = false;
  bool _hasStartedLoad = false;
  bool _loadedOnce = false;
  bool _prefillApplied = false;
  String? _error;

  final _nameController = TextEditingController();
  final _addressController = TextEditingController();
  final _endpointController = TextEditingController();
  final _portController = TextEditingController(text: '51820');
  final _keepaliveController = TextEditingController(text: '20');
  final _peerKeyController = TextEditingController();
  final _allowedIpsController = TextEditingController(text: '0.0.0.0/0');

  @override
  void dispose() {
    _nameController.dispose();
    _addressController.dispose();
    _endpointController.dispose();
    _portController.dispose();
    _keepaliveController.dispose();
    _peerKeyController.dispose();
    _allowedIpsController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final appState = ref.read(appStateProvider);
      final settings = await appState.fetchWireGuardClientSettings();
      final storedName = await appState.fetchFirewallaWgClientName();
      final initialName = _loadedOnce ? null : widget.initialName?.trim();
      final name = initialName != null && initialName.isNotEmpty
          ? initialName
          : storedName;
      if (!mounted) return;
      final prefill = !_prefillApplied ? widget.prefill : null;
      _prefillApplied = true;
      _loadedOnce = true;
      final address = prefill != null
          ? prefill.address
          : settings.address.split('/').first;
      final endpoint = prefill != null ? prefill.endpoint : settings.endpointHost;
      final port = prefill != null ? prefill.port : settings.endpointPort;
      final keepalive = prefill != null
          ? prefill.keepalive
          : settings.persistentKeepalive;
      final peerKey = prefill != null
          ? prefill.peerPublicKey
          : settings.peerPublicKey;
      final allowedIps = prefill != null
          ? prefill.allowedIps
          : (settings.allowedIps.trim().isEmpty
                ? '0.0.0.0/0'
                : settings.allowedIps);
      setState(() {
        _settings = settings;
        _nameController.text = name;
        _addressController.text = address;
        _endpointController.text = endpoint;
        _portController.text = (port > 0 ? port : 51820).toString();
        _keepaliveController.text = keepalive.toString();
        _peerKeyController.text = peerKey;
        _allowedIpsController.text = allowedIps;
        _isLoading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load WireGuard client settings.';
        _isLoading = false;
      });
    }
  }

  String _statusLabel(WireGuardClientSettings settings) {
    if (settings.enabled) {
      if (!settings.running) return 'Error';
      if (settings.recent) return 'Connected';
      return 'No recent handshake';
    }
    return settings.configured ? 'Off' : 'Not configured';
  }

  Color _statusColor(
    BuildContext context,
    WireGuardClientSettings settings,
  ) {
    final colors = Theme.of(context).colorScheme;
    if (!settings.enabled) return colors.onSurfaceVariant;
    if (!settings.running) return colors.error;
    if (settings.recent) return const Color(0xFF20CF70);
    return const Color(0xFFEAB308);
  }

  bool _validIpv4(String value) {
    final parts = value.split('.');
    if (parts.length != 4) return false;
    return parts.every((part) {
      final number = int.tryParse(part);
      return number != null && number >= 0 && number <= 255;
    });
  }

  bool _validIpv4Cidr(String value) {
    final parts = value.split('/');
    if (parts.length != 2 || !_validIpv4(parts[0])) return false;
    final prefix = int.tryParse(parts[1]);
    return prefix != null && prefix >= 0 && prefix <= 32;
  }

  bool _validKey(String value) {
    final trimmed = value.trim();
    return RegExp(r'^[A-Za-z0-9+/]{43}=$').hasMatch(trimmed);
  }

  bool _validEndpoint(String value) {
    if (value.length > 253 || value.contains(' ') || value.contains('/')) {
      return false;
    }
    if (_validIpv4(value)) return true;
    return RegExp(r'^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$')
        .hasMatch(value);
  }

  List<String>? _parseAllowedIps(String input) {
    final parts = input
        .split(',')
        .map((value) => value.trim())
        .where((value) => value.isNotEmpty)
        .toList();
    if (parts.isEmpty || parts.length > 16) return null;
    final seen = <String>{};
    for (final part in parts) {
      if (!_validIpv4Cidr(part) || !seen.add(part)) return null;
    }
    return parts;
  }

  Future<void> _generateKey() async {
    if (_isSaving) return;
    setState(() => _isSaving = true);
    try {
      await ref.read(appStateProvider).generateWireGuardClientKey();
      if (!mounted) return;
      context.showToastSuccess('Client key generated');
      await _load();
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not generate client key',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  Future<bool> _save({bool connectAfter = false}) async {
    final settings = _settings;
    if (settings == null || _isSaving) return false;
    final name = _nameController.text.trim();
    final address = _addressController.text.trim().split('/').first;
    final endpoint = _endpointController.text.trim();
    final port = int.tryParse(_portController.text.trim());
    final keepalive = int.tryParse(_keepaliveController.text.trim());
    final peerKey = _peerKeyController.text.trim();
    final allowedIps = _parseAllowedIps(_allowedIpsController.text);
    if (name.isEmpty) {
      context.showToastWarning('Enter a profile name');
      return false;
    }
    if (!_validIpv4(address)) {
      context.showToastWarning('Enter a valid tunnel IPv4 address');
      return false;
    }
    if (!_validEndpoint(endpoint)) {
      context.showToastWarning('Enter a valid remote hostname or IPv4 address');
      return false;
    }
    if (port == null || port < 1 || port > 65535) {
      context.showToastWarning('Enter a UDP port between 1 and 65535');
      return false;
    }
    if (keepalive == null || keepalive < 0 || keepalive > 65535) {
      context.showToastWarning('Enter a keepalive value from 0 to 65535');
      return false;
    }
    if (!_validKey(peerKey)) {
      context.showToastWarning('Enter a valid remote public key');
      return false;
    }
    if (allowedIps == null) {
      context.showToastWarning(
        'Use 1–16 distinct IPv4 CIDR destinations, for example 0.0.0.0/0',
      );
      return false;
    }
    setState(() => _isSaving = true);
    try {
      final appState = ref.read(appStateProvider);
      if (settings.clientPublicKey.trim().isEmpty) {
        await appState.generateWireGuardClientKey();
        if (!mounted) return false;
      }
      final updated = WireGuardClientSettings(
        installed: settings.installed,
        configured: true,
        enabled: false,
        interfaceName: settings.interfaceName,
        address: address,
        dns: settings.dns,
        privateKey: settings.privateKey,
        peerPublicKey: peerKey,
        presharedKey: '',
        endpointHost: endpoint,
        endpointPort: port,
        allowedIps: allowedIps.join(', '),
        persistentKeepalive: keepalive,
        routeAllowedIps: true,
        clientPublicKey: settings.clientPublicKey,
        running: settings.running,
        recent: settings.recent,
        lastHandshake: settings.lastHandshake,
        rxBytes: settings.rxBytes,
        txBytes: settings.txBytes,
      );
      await appState.saveWireGuardClientSettings(updated, context: context);
      await appState.saveFirewallaWgClientName(name);
      if (connectAfter) {
        await appState.setWireGuardClientEnabled(true);
      }
      if (!mounted) return true;
      context.showToastSuccess(
        connectAfter ? 'WireGuard client connected' : 'WireGuard client saved',
      );
      await _load();
      return true;
    } catch (error) {
      if (!mounted) return false;
      context.showToastError(
        'Could not save WireGuard client',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
      return false;
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  Future<void> _disconnect() async {
    if (_isSaving) return;
    setState(() => _isSaving = true);
    try {
      await ref.read(appStateProvider).setWireGuardClientEnabled(false);
      if (!mounted) return;
      context.showToastSuccess('WireGuard client disconnected');
      await _load();
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not disconnect WireGuard client',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  void _copyKey(String key) {
    Clipboard.setData(ClipboardData(text: key));
    context.showToastSuccess('Client public key copied');
  }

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

  String _handshakeLabel(int lastHandshake) {
    if (lastHandshake <= 0) return 'No handshake yet';
    final date = DateTime.fromMillisecondsSinceEpoch(
      lastHandshake * 1000,
    ).toLocal();
    String two(int value) => value.toString().padLeft(2, '0');
    return '${date.year}-${two(date.month)}-${two(date.day)} ${two(date.hour)}:${two(date.minute)}';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: const LuciAppBar(title: 'WireGuard Client', showBack: true),
      body: SafeArea(
        top: false,
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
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
                _ClientMessageCard(message: _error!, onRetry: _load)
              else if (_settings != null) ...[
                if (widget.privateKeySkipped) ...[
                  const _ClientInlineNote(
                    message:
                        'This profile included a private key. The local Firewalla API cannot import provider private keys yet, so only public settings were prefilled. Import the private key on the router before connecting.',
                    isError: true,
                  ),
                  const SizedBox(height: 10),
                ],
                _buildStatusCard(_settings!),
                const SizedBox(height: 12),
                _buildPublicKeyCard(_settings!),
                const SizedBox(height: 12),
                _buildSettingsForm(_settings!),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildStatusCard(WireGuardClientSettings settings) {
    final colors = Theme.of(context).colorScheme;
    final status = _statusLabel(settings);
    final statusColor = _statusColor(context, settings);
    return _ClientSurfaceCard(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Connection',
                        style: Theme.of(context).textTheme.titleMedium
                            ?.copyWith(fontWeight: FontWeight.w900),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        status,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: statusColor,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ],
                  ),
                ),
                if (settings.enabled)
                  OutlinedButton.icon(
                    key: const ValueKey('fw-wg-client-disconnect'),
                    onPressed: _isSaving ? null : _disconnect,
                    icon: const Icon(Icons.link_off_rounded),
                    label: const Text('Disconnect'),
                  )
                else
                  FilledButton.icon(
                    key: const ValueKey('fw-wg-client-connect'),
                    onPressed: _isSaving ? null : () => _save(connectAfter: true),
                    icon: const Icon(Icons.link_rounded),
                    label: const Text('Connect'),
                  ),
              ],
            ),
            if (settings.enabled) ...[
              const SizedBox(height: 12),
              Text(
                'Last handshake: ${_handshakeLabel(settings.lastHandshake)}',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: colors.onSurfaceVariant,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                'Traffic: ${_formatBytes(settings.rxBytes)} received · ${_formatBytes(settings.txBytes)} sent',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: colors.onSurfaceVariant,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildPublicKeyCard(WireGuardClientSettings settings) {
    final colors = Theme.of(context).colorScheme;
    final key = settings.clientPublicKey.trim();
    return _ClientSurfaceCard(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Client Public Key',
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w900),
            ),
            const SizedBox(height: 4),
            Text(
              'Register this public key with the remote WireGuard server.',
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
            ),
            const SizedBox(height: 10),
            if (key.isEmpty)
              SizedBox(
                width: double.infinity,
                child: FilledButton.tonalIcon(
                  key: const ValueKey('fw-wg-client-generate-key'),
                  onPressed: _isSaving ? null : _generateKey,
                  icon: const Icon(Icons.vpn_key_rounded),
                  label: const Text('Generate Client Key'),
                ),
              )
            else
              Container(
                padding: const EdgeInsets.fromLTRB(12, 10, 4, 10),
                decoration: BoxDecoration(
                  color: colors.surfaceContainerHighest.withValues(alpha: 0.35),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: SelectableText(
                        key,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          fontFamily: 'monospace',
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    IconButton(
                      key: const ValueKey('fw-wg-client-copy-key'),
                      tooltip: 'Copy client public key',
                      onPressed: () => _copyKey(key),
                      icon: const Icon(Icons.copy_rounded, size: 20),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildSettingsForm(WireGuardClientSettings settings) {
    final colors = Theme.of(context).colorScheme;
    final editable = !settings.enabled && !_isSaving;
    return _ClientSurfaceCard(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Profile & Peer',
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w900),
            ),
            const SizedBox(height: 12),
            TextField(
              key: const ValueKey('fw-wg-client-name-field'),
              controller: _nameController,
              enabled: editable,
              textCapitalization: TextCapitalization.words,
              decoration: const InputDecoration(
                labelText: 'Profile Name',
                prefixIcon: Icon(Icons.label_outline_rounded),
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              key: const ValueKey('fw-wg-client-address-field'),
              controller: _addressController,
              enabled: editable,
              keyboardType: TextInputType.number,
              decoration: const InputDecoration(
                labelText: 'Tunnel IPv4 Address',
                hintText: '10.64.0.2',
                prefixIcon: Icon(Icons.tag_rounded),
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              key: const ValueKey('fw-wg-client-endpoint-field'),
              controller: _endpointController,
              enabled: editable,
              autocorrect: false,
              enableSuggestions: false,
              decoration: const InputDecoration(
                labelText: 'Remote Hostname or IPv4',
                hintText: 'vpn.example.com',
                prefixIcon: Icon(Icons.public_rounded),
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    key: const ValueKey('fw-wg-client-port-field'),
                    controller: _portController,
                    enabled: editable,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'UDP Port',
                      prefixIcon: Icon(Icons.settings_ethernet_rounded),
                      border: OutlineInputBorder(),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    key: const ValueKey('fw-wg-client-keepalive-field'),
                    controller: _keepaliveController,
                    enabled: editable,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Keepalive',
                      prefixIcon: Icon(Icons.timer_rounded),
                      border: OutlineInputBorder(),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              key: const ValueKey('fw-wg-client-peer-key-field'),
              controller: _peerKeyController,
              enabled: editable,
              autocorrect: false,
              enableSuggestions: false,
              decoration: const InputDecoration(
                labelText: 'Remote Public Key',
                prefixIcon: Icon(Icons.vpn_key_rounded),
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              key: const ValueKey('fw-wg-client-allowed-ips-field'),
              controller: _allowedIpsController,
              enabled: editable,
              autocorrect: false,
              enableSuggestions: false,
              decoration: const InputDecoration(
                labelText: 'IPv4 Destinations',
                helperText: 'Comma-separated CIDRs, for example 0.0.0.0/0',
                prefixIcon: Icon(Icons.route_rounded),
                border: OutlineInputBorder(),
              ),
            ),
            if (settings.enabled) ...[
              const SizedBox(height: 10),
              Text(
                'Disconnect before editing the client settings.',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: colors.onSurfaceVariant,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
            const SizedBox(height: 12),
            const _ClientInlineNote(
              message:
                  'Only main LAN IPv4 traffic uses the tunnel. Router DNS and IPv6 keep their existing paths; provider DNS and preshared keys are not applied by the local API.',
            ),
            const SizedBox(height: 14),
            FilledButton.icon(
              key: const ValueKey('fw-wg-client-save'),
              onPressed: editable ? () => _save() : null,
              icon: const Icon(Icons.save_rounded),
              label: Text(_isSaving ? 'Saving' : 'Save Client'),
            ),
          ],
        ),
      ),
    );
  }
}

class FirewallaVpnApplyToScreen extends ConsumerStatefulWidget {
  const FirewallaVpnApplyToScreen({super.key});

  @override
  ConsumerState<FirewallaVpnApplyToScreen> createState() =>
      _FirewallaVpnApplyToScreenState();
}

class _FirewallaVpnApplyToScreenState
    extends ConsumerState<FirewallaVpnApplyToScreen> {
  VpnRoutingSettings? _routing;
  List<({String scope, String label})> _targets = const [];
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
      final results = await Future.wait<Object>([
        appState.fetchFirewallaVpnRouting(),
        appState.fetchFirewallaVpnRoutingTargets(),
      ]);
      if (!mounted) return;
      setState(() {
        _routing = results[0] as VpnRoutingSettings;
        _targets = results[1] as List<({String scope, String label})>;
        _isLoading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load VPN routing settings.';
        _isLoading = false;
      });
    }
  }

  Future<void> _save(VpnRoutingSettings next) async {
    if (_isSaving) return;
    setState(() => _isSaving = true);
    try {
      await ref.read(appStateProvider).saveFirewallaVpnRouting(next);
      if (!mounted) return;
      await _load();
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not save VPN routing',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
      await _load();
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  VpnRoutingSettings _copy(
    VpnRoutingSettings settings, {
    bool? defaultVpn,
    bool? strictVPN,
    List<VpnRoutingRule>? rules,
  }) {
    return VpnRoutingSettings(
      revision: settings.revision,
      defaultVpn: defaultVpn ?? settings.defaultVpn,
      strictVPN: strictVPN ?? settings.strictVPN,
      rules: rules ?? settings.rules,
    );
  }

  String _labelForScope(String scope) {
    for (final target in _targets) {
      if (target.scope == scope) return target.label;
    }
    return scope;
  }

  Future<void> _addRule() async {
    final routing = _routing;
    if (routing == null || _isSaving) return;
    final existing = routing.rules.map((rule) => rule.scope).toSet();
    final available = _targets
        .where((target) => !existing.contains(target.scope))
        .toList();
    if (available.isEmpty) {
      context.showToastWarning('No devices or groups available to add');
      return;
    }
    final result = await showDialog<({String scope, bool state})>(
      context: context,
      builder: (context) => _AddVpnRuleDialog(
        targets: available,
      ),
    );
    if (result == null || !mounted) return;
    await _save(
      _copy(
        routing,
        rules: [
          ...routing.rules,
          VpnRoutingRule(scope: result.scope, state: result.state),
        ],
      ),
    );
  }

  Future<void> _removeRule(VpnRoutingRule rule) async {
    final routing = _routing;
    if (routing == null || _isSaving) return;
    await _save(
      _copy(
        routing,
        rules: routing.rules.where((item) => item.scope != rule.scope).toList(),
      ),
    );
  }

  Future<void> _toggleRule(VpnRoutingRule rule) async {
    final routing = _routing;
    if (routing == null || _isSaving) return;
    final nextState = rule.state == true ? null : true;
    await _save(
      _copy(
        routing,
        rules: routing.rules
            .map(
              (item) => item.scope == rule.scope
                  ? VpnRoutingRule(scope: item.scope, state: nextState)
                  : item,
            )
            .toList(),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final routing = _routing;
    return Scaffold(
      appBar: const LuciAppBar(title: 'Apply To', showBack: true),
      body: SafeArea(
        top: false,
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
            children: [
              Text(
                'Choose which main LAN devices use the active VPN. Device rules override groups; the first matching group wins.',
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: colors.onSurfaceVariant,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(height: 14),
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
                _ClientMessageCard(message: _error!, onRetry: _load)
              else if (routing != null) ...[
                _ClientSurfaceCard(
                  child: Column(
                    children: [
                      SwitchListTile.adaptive(
                        key: const ValueKey('fw-vpn-routing-default'),
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 4,
                        ),
                        title: const Text('Default for all devices'),
                        subtitle: Text(
                          routing.defaultVpn ? 'Active VPN' : 'Normal WAN',
                        ),
                        value: routing.defaultVpn,
                        onChanged: _isSaving
                            ? null
                            : (value) => _save(
                                _copy(routing, defaultVpn: value),
                              ),
                      ),
                      const _ClientDivider(),
                      SwitchListTile.adaptive(
                        key: const ValueKey('fw-vpn-routing-kill-switch'),
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 4,
                        ),
                        title: const Text('VPN Kill Switch'),
                        subtitle: Text(
                          routing.strictVPN ? 'On' : 'Off',
                        ),
                        value: routing.strictVPN,
                        onChanged: _isSaving
                            ? null
                            : (value) => _save(
                                _copy(routing, strictVPN: value),
                              ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 14),
                const _ClientSectionLabel('Device and Group Rules'),
                const SizedBox(height: 8),
                if (routing.rules.isEmpty)
                  _ClientSurfaceCard(
                    child: ListTile(
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 4,
                      ),
                      leading: Icon(
                        Icons.devices_outlined,
                        color: colors.onSurfaceVariant,
                      ),
                      title: const Text('No routing rules'),
                      subtitle: const Text(
                        'All devices follow the default above.',
                      ),
                    ),
                  )
                else
                  _ClientSurfaceCard(
                    child: Column(
                      children: [
                        for (var index = 0;
                            index < routing.rules.length;
                            index++) ...[
                          if (index > 0) const _ClientDivider(),
                          _buildRuleTile(routing.rules[index]),
                        ],
                      ],
                    ),
                  ),
                const SizedBox(height: 12),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.tonalIcon(
                    key: const ValueKey('fw-vpn-routing-add-rule'),
                    onPressed: _isSaving ? null : _addRule,
                    icon: const Icon(Icons.add_rounded),
                    label: const Text('Add Rule'),
                  ),
                ),
                const SizedBox(height: 12),
                const _ClientInlineNote(
                  message:
                      'The kill switch blocks VPN-assigned devices from using WAN if the tunnel disconnects. Normal WAN devices keep their existing path.',
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildRuleTile(VpnRoutingRule rule) {
    final colors = Theme.of(context).colorScheme;
    return InkWell(
      onTap: _isSaving ? null : () => _toggleRule(rule),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 8, 10),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    _labelForScope(rule.scope),
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      color: colors.onSurface,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    rule.state == true ? 'Active VPN' : 'Normal WAN',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
              ),
            ),
            IconButton(
              tooltip: 'Remove rule',
              onPressed: _isSaving ? null : () => _removeRule(rule),
              icon: Icon(Icons.delete_outline_rounded, color: colors.error),
            ),
          ],
        ),
      ),
    );
  }
}

class _AddVpnRuleDialog extends StatefulWidget {
  final List<({String scope, String label})> targets;

  const _AddVpnRuleDialog({required this.targets});

  @override
  State<_AddVpnRuleDialog> createState() => _AddVpnRuleDialogState();
}

class _AddVpnRuleDialogState extends State<_AddVpnRuleDialog> {
  String? _scope;
  bool _activeVpn = true;

  @override
  void initState() {
    super.initState();
    _scope = widget.targets.isEmpty ? null : widget.targets.first.scope;
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return AlertDialog(
      title: const Text('Add Routing Rule'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          DropdownButtonFormField<String>(
            key: const ValueKey('fw-vpn-rule-target'),
            initialValue: _scope,
            isExpanded: true,
            decoration: const InputDecoration(
              labelText: 'Device or group',
              border: OutlineInputBorder(),
            ),
            items: widget.targets
                .map(
                  (target) => DropdownMenuItem(
                    value: target.scope,
                    child: Text(target.label, overflow: TextOverflow.ellipsis),
                  ),
                )
                .toList(),
            onChanged: (value) => setState(() => _scope = value),
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<bool>(
            key: const ValueKey('fw-vpn-rule-route'),
            initialValue: _activeVpn,
            decoration: const InputDecoration(
              labelText: 'Route',
              border: OutlineInputBorder(),
            ),
            items: const [
              DropdownMenuItem(value: true, child: Text('Active VPN')),
              DropdownMenuItem(value: false, child: Text('Normal WAN')),
            ],
            onChanged: (value) =>
                setState(() => _activeVpn = value ?? true),
          ),
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerLeft,
            child: Text(
              'Active VPN sends the device through the tunnel. Normal WAN keeps it on your existing WAN rules.',
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: colors.onSurfaceVariant,
              ),
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        FilledButton(
          key: const ValueKey('fw-vpn-rule-save'),
          onPressed: _scope == null
              ? null
              : () => Navigator.of(context).pop((
                  scope: _scope!,
                  state: _activeVpn ? true : null,
                )),
          child: const Text('Add'),
        ),
      ],
    );
  }
}

class _CreateVpnTypeSheet extends StatelessWidget {
  const _CreateVpnTypeSheet();

  Widget _option(
    BuildContext context, {
    required String value,
    required String title,
    required String subtitle,
    required IconData icon,
  }) {
    final colors = Theme.of(context).colorScheme;
    return Material(
      color: colors.surfaceContainerHighest.withValues(alpha: 0.3),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(8),
        side: BorderSide(
          color: colors.outlineVariant.withValues(alpha: 0.42),
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
        leading: Icon(icon, color: colors.primary),
        title: Text(
          title,
          style: Theme.of(
            context,
          ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w900),
        ),
        subtitle: Text(subtitle),
        trailing: const Icon(Icons.chevron_right_rounded),
        onTap: () => Navigator.of(context).pop(value),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Create VPN Connection',
              style: Theme.of(
                context,
              ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w900),
            ),
            const SizedBox(height: 6),
            Text(
              'Choose a type below',
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
            ),
            const SizedBox(height: 16),
            _option(
              context,
              value: 'site',
              title: 'Site to Site VPN',
              subtitle: 'Connect two routers with a WireGuard site tunnel.',
              icon: Icons.compare_arrows_rounded,
            ),
            const SizedBox(height: 10),
            _option(
              context,
              value: 'remote',
              title: 'Remote Access VPN',
              subtitle: 'Connect this router to another firewall by WireGuard.',
              icon: Icons.vpn_lock_rounded,
            ),
            const SizedBox(height: 10),
            _option(
              context,
              value: 'thirdparty',
              title: '3rd-Party VPN',
              subtitle: 'Connect this router to a WireGuard VPN provider.',
              icon: Icons.receipt_long_rounded,
            ),
          ],
        ),
      ),
    );
  }
}

class FirewallaWgConfig {
  final String address;
  final String endpoint;
  final int port;
  final String peerPublicKey;
  final String allowedIps;
  final int keepalive;
  final bool hasPrivateKey;

  const FirewallaWgConfig({
    required this.address,
    required this.endpoint,
    required this.port,
    required this.peerPublicKey,
    required this.allowedIps,
    required this.keepalive,
    required this.hasPrivateKey,
  });

  static FirewallaWgConfig? parse(String input) {
    final sections = <String, Map<String, String>>{};
    String? section;
    for (final rawLine in const LineSplitter().convert(input)) {
      final line = rawLine.split('#').first.split(';').first.trim();
      if (line.isEmpty) continue;
      if (line.startsWith('[') && line.endsWith(']')) {
        section = line.substring(1, line.length - 1).trim().toLowerCase();
        sections.putIfAbsent(section, () => <String, String>{});
        continue;
      }
      final equals = line.indexOf('=');
      if (section == null || equals <= 0) continue;
      final key = line.substring(0, equals).trim().toLowerCase();
      final value = line.substring(equals + 1).trim();
      sections[section]![key] = value;
    }
    final interface = sections['interface'];
    final peer = sections['peer'];
    if (interface == null || peer == null) return null;
    final address = (interface['address'] ?? '').split(',').first.trim().split('/').first.trim();
    final privateKey = interface['privatekey']?.trim() ?? '';
    final peerKey = peer['publickey']?.trim() ?? '';
    final endpointRaw = peer['endpoint']?.trim() ?? '';
    if (address.isEmpty || peerKey.isEmpty || endpointRaw.isEmpty) return null;
    if (!_looksLikeIpv4(address)) return null;
    final split = _splitEndpoint(endpointRaw);
    final host = split.$1;
    if (host.isEmpty) return null;
    final allowedRaw = peer['allowedips'] ?? '0.0.0.0/0';
    final allowed = allowedRaw
        .split(',')
        .map((value) => value.trim())
        .where((value) => value.isNotEmpty && _looksLikeIpv4Cidr(value))
        .toList();
    final keepalive =
        int.tryParse(peer['persistentkeepalive'] ?? '') ?? 20;
    return FirewallaWgConfig(
      address: address,
      endpoint: host,
      port: split.$2,
      peerPublicKey: peerKey,
      allowedIps: allowed.isEmpty ? '0.0.0.0/0' : allowed.join(', '),
      keepalive: keepalive < 0 ? 20 : keepalive,
      hasPrivateKey: privateKey.isNotEmpty,
    );
  }

  static (String, int) _splitEndpoint(String endpoint) {
    final value = endpoint.trim();
    if (value.startsWith('[')) {
      final end = value.indexOf(']');
      if (end > 0) {
        final host = value.substring(1, end);
        final rest = value.length > end + 2 && value[end + 1] == ':'
            ? value.substring(end + 2)
            : '';
        return (host, int.tryParse(rest) ?? 51820);
      }
    }
    final separator = value.lastIndexOf(':');
    if (separator <= 0) return (value, 51820);
    return (
      value.substring(0, separator),
      int.tryParse(value.substring(separator + 1)) ?? 51820,
    );
  }

  static bool _looksLikeIpv4(String value) {
    final parts = value.split('.');
    if (parts.length != 4) return false;
    return parts.every((part) {
      final number = int.tryParse(part);
      return number != null && number >= 0 && number <= 255;
    });
  }

  static bool _looksLikeIpv4Cidr(String value) {
    final parts = value.split('/');
    if (parts.length != 2 || !_looksLikeIpv4(parts[0])) return false;
    final prefix = int.tryParse(parts[1]);
    return prefix != null && prefix >= 0 && prefix <= 32;
  }
}

Future<bool?> _confirmPrivateKeySkip(bool hasPrivateKey, BuildContext context) async {
  if (!hasPrivateKey) return true;
  return showDialog<bool>(
    context: context,
    builder: (dialogContext) => AlertDialog(
      title: const Text('Provider private key needed'),
      content: const Text(
        'The local Firewalla API cannot import provider private keys yet. The public settings will be prefilled, but the private key must be imported on the router separately before connecting.',
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(false),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () => Navigator.of(dialogContext).pop(true),
          child: const Text('Continue'),
        ),
      ],
    ),
  );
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

class _ClientSurfaceCard extends StatelessWidget {
  final Widget child;

  const _ClientSurfaceCard({required this.child});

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

class _ClientSectionLabel extends StatelessWidget {
  final String text;

  const _ClientSectionLabel(this.text);

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Text(
      text.toUpperCase(),
      style: Theme.of(context).textTheme.labelLarge?.copyWith(
        color: colors.onSurfaceVariant,
        fontWeight: FontWeight.w900,
        letterSpacing: 0.4,
      ),
    );
  }
}

class _ClientDivider extends StatelessWidget {
  const _ClientDivider();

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

class _ClientInlineNote extends StatelessWidget {
  final String message;
  final bool isError;

  const _ClientInlineNote({required this.message, this.isError = false});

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
      width: double.infinity,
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

class _ClientMessageCard extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _ClientMessageCard({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return _ClientSurfaceCard(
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
