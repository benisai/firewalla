import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/models/client.dart';
import 'package:openwalla/models/router.dart' as model;
import 'package:openwalla/state/app_state.dart';
import 'package:openwalla/widgets/luci_app_bar.dart';
import 'package:openwalla/widgets/luci_toast.dart';
import 'package:openwalla/widgets/openwrt_feature_gate.dart';

class QuarantineScreen extends ConsumerStatefulWidget {
  const QuarantineScreen({super.key});

  @override
  ConsumerState<QuarantineScreen> createState() => _QuarantineScreenState();
}

class _QuarantineScreenState extends ConsumerState<QuarantineScreen> {
  OpenwallaQuarantineSnapshot? _snapshot;
  bool _started = false;
  bool _loading = true;
  bool _working = false;
  String? _error;
  _FirewallaQuarantineTab _firewallaTab = _FirewallaQuarantineTab.pending;

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final snapshot = await ref
          .read(appStateProvider)
          .fetchQuarantineSnapshot(context: context);
      if (!mounted) return;
      setState(() {
        _snapshot = snapshot;
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.toString().replaceFirst('Bad state: ', '');
        _loading = false;
      });
    }
  }

  Future<void> _setEnabled(bool enabled) async {
    final snapshot = _snapshot;
    if (snapshot == null || _working) return;
    final isFirewalla =
        ref.read(appStateProvider).selectedRouter?.backendType ==
        model.RouterBackendType.firewalla;
    if (isFirewalla) {
      final pending = snapshot.pendingDevices.length;
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: Text(
            enabled
                ? 'Enable Automatic Quarantine?'
                : 'Disable Automatic Quarantine?',
          ),
          content: Text(
            enabled
                ? 'Trust current LAN devices and require approval for new MAC addresses. Existing blocks stay in effect.'
                : pending > 0
                ? 'Stop quarantining new devices? $pending pending device${pending == 1 ? '' : 's'} will still need approval.'
                : 'Stop quarantining new devices?',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(dialogContext).pop(true),
              child: Text(enabled ? 'Enable' : 'Disable'),
            ),
          ],
        ),
      );
      if (confirmed != true || !mounted) return;
    }
    setState(() => _working = true);
    const actionKey = 'quarantine-toggle';
    context.showToastLoading(
      enabled ? 'Enabling quarantine...' : 'Disabling quarantine...',
      actionKey: actionKey,
    );
    try {
      final state = await ref
          .read(appStateProvider)
          .saveQuarantineSettings(
            enabled: enabled,
            intervalSeconds: snapshot.intervalSeconds,
            context: context,
          );
      if (!mounted) return;
      setState(() {
        _snapshot = OpenwallaQuarantineSnapshot(
          enabled: state.enabled,
          running: state.running,
          intervalSeconds: state.intervalSeconds,
          devices: snapshot.devices,
        );
      });
      if (enabled && !state.running) {
        context.showToastWarning(
          'Quarantine enabled, service stopped',
          subtitle: 'The setting was saved, but monitoring did not start.',
          actionKey: actionKey,
        );
      } else {
        context.showToastSuccess(
          enabled ? 'Quarantine enabled' : 'Quarantine disabled',
          subtitle: enabled
              ? 'New devices are now being monitored.'
              : 'Automatic device isolation is off.',
          actionKey: actionKey,
        );
      }
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Unable to update quarantine',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
        actionKey: actionKey,
      );
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  Future<void> _scanNow() async {
    if (_working) return;
    setState(() => _working = true);
    const actionKey = 'quarantine-scan';
    context.showToastLoading(
      'Scanning for new devices...',
      actionKey: actionKey,
    );
    try {
      await ref.read(appStateProvider).runQuarantineDiscovery(context: context);
      await _load();
      if (!mounted) return;
      context.showToastSuccess('Device scan complete', actionKey: actionKey);
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Device scan failed',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
        actionKey: actionKey,
      );
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  Future<void> _approve(Client client) async {
    if (_working) return;
    setState(() => _working = true);
    final actionKey = 'quarantine-approve-${client.macAddress}';
    context.showToastLoading('Approving device...', actionKey: actionKey);
    try {
      await ref.read(appStateProvider).approveQuarantinedDevice(client);
      if (!mounted) return;
      context.showToastSuccess(
        'Device approved',
        subtitle: client.displayName,
        actionKey: actionKey,
      );
      await _load();
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not approve device',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
        actionKey: actionKey,
      );
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  Future<void> _revoke(Client client) async {
    if (_working) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Revoke approval?'),
        content: Text(
          '${client.displayName} will be quarantined until you approve this MAC again.',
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
    setState(() => _working = true);
    final actionKey = 'quarantine-revoke-${client.macAddress}';
    context.showToastLoading('Revoking approval...', actionKey: actionKey);
    try {
      await ref.read(appStateProvider).revokeQuarantinedDevice(client);
      if (!mounted) return;
      context.showToastSuccess(
        'Device revoked and quarantined',
        subtitle: client.displayName,
        actionKey: actionKey,
      );
      await _load();
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not revoke device',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
        actionKey: actionKey,
      );
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  bool _validMac(String value) =>
      RegExp(r'^([0-9A-F]{2}:){5}[0-9A-F]{2}$').hasMatch(value.toUpperCase());

  Future<void> _quarantineDevice() async {
    if (_working) return;
    final snapshot = _snapshot;
    if (snapshot == null) return;
    final clients = await ref
        .read(appStateProvider)
        .fetchClientsForSelectedRouter();
    if (!mounted) return;
    final excluded = <String>{
      ...snapshot.devices.map((client) => client.macAddress.toUpperCase()),
      ...snapshot.pendingDevices.map((client) => client.macAddress.toUpperCase()),
      ...snapshot.approvedDevices.map((client) => client.macAddress.toUpperCase()),
    };
    final candidates = clients
        .where(
          (client) =>
              _validMac(client.macAddress) &&
              !excluded.contains(client.macAddress.toUpperCase()),
        )
        .toList()
      ..sort(
        (a, b) =>
            a.displayName.toLowerCase().compareTo(b.displayName.toLowerCase()),
      );
    if (candidates.isEmpty) {
      context.showToastWarning('No LAN devices available to quarantine');
      return;
    }
    final selected = await showModalBottomSheet<Client>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => _QuarantineDevicePicker(clients: candidates),
    );
    if (selected == null || !mounted) return;
    setState(() => _working = true);
    final actionKey = 'quarantine-add-${selected.macAddress}';
    context.showToastLoading(
      'Quarantining device...',
      actionKey: actionKey,
    );
    try {
      await ref
          .read(appStateProvider)
          .setFirewallaDeviceQuarantined(selected, true);
      if (!mounted) return;
      setState(() => _firewallaTab = _FirewallaQuarantineTab.quarantined);
      context.showToastSuccess(
        'Device quarantined',
        subtitle: selected.displayName,
        actionKey: actionKey,
      );
      await _load();
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not quarantine device',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
        actionKey: actionKey,
      );
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  Future<void> _release(Client client) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Release device?'),
        content: Text(
          '${client.displayName} will regain network and router access.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton.icon(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            icon: const Icon(Icons.lock_open_rounded),
            label: const Text('Release'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    final actionKey = 'quarantine-release-${client.macAddress}';
    final snapshot = _snapshot;
    if (snapshot != null) {
      final normalizedMac = client.macAddress.toUpperCase().replaceAll(
        '-',
        ':',
      );
      setState(() {
        _snapshot = OpenwallaQuarantineSnapshot(
          enabled: snapshot.enabled,
          running: snapshot.running,
          intervalSeconds: snapshot.intervalSeconds,
          devices: snapshot.devices
              .where(
                (device) =>
                    device.macAddress.toUpperCase().replaceAll('-', ':') !=
                    normalizedMac,
              )
              .toList(),
        );
      });
    }
    context.showToastLoading('Releasing device...', actionKey: actionKey);
    try {
      await ref.read(appStateProvider).releaseQuarantinedDevice(client);
      if (!mounted) return;
      context.showToastSuccess(
        'Device released',
        subtitle: client.displayName,
        actionKey: actionKey,
      );
      await _load();
    } catch (error) {
      if (!mounted) return;
      setState(() {
        final current = _snapshot;
        if (current != null &&
            !current.devices.any(
              (device) => device.macAddress == client.macAddress,
            )) {
          _snapshot = OpenwallaQuarantineSnapshot(
            enabled: current.enabled,
            running: current.running,
            intervalSeconds: current.intervalSeconds,
            devices: [...current.devices, client],
          );
        }
      });
      context.showToastError(
        'Could not release device',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
        actionKey: actionKey,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final isFirewalla =
        ref.watch(appStateProvider).selectedRouter?.backendType ==
        model.RouterBackendType.firewalla;
    return Scaffold(
      appBar: const LuciAppBar(title: 'Device Quarantine', showBack: true),
      body: SafeArea(
        top: false,
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
            children: [
              Text(
                'New Device Protection',
                style: Theme.of(context).textTheme.titleLarge?.copyWith(
                  fontWeight: FontWeight.w900,
                  letterSpacing: 0,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                'Automatically isolate devices first seen after protection is enabled.',
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: colors.onSurfaceVariant,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 18),
              if (isFirewalla)
                _buildInstalledContent()
              else
                OpenwrtFeatureGate(
                  feature: OpenwrtFeature.quarantine,
                  title: 'Device quarantine is not installed',
                  message:
                      'Install the Openwalla device detector and firewall quarantine service.',
                  installLabel: 'Install Quarantine',
                  builder: (_) => _buildInstalledContent(),
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildInstalledContent() {
    if (!_started) {
      _started = true;
      WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    }
    if (_loading) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 52),
        child: Center(child: CircularProgressIndicator()),
      );
    }
    if (_error != null) {
      return _QuarantineMessageCard(message: _error!, onRetry: _load);
    }
    final snapshot = _snapshot;
    if (snapshot == null) return const SizedBox.shrink();
    final isFirewalla =
        ref.read(appStateProvider).selectedRouter?.backendType ==
        model.RouterBackendType.firewalla;
    if (isFirewalla) return _buildFirewallaContent(snapshot);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _QuarantineControlCard(
          snapshot: snapshot,
          working: _working,
          onEnabledChanged: _setEnabled,
          onScanNow: _scanNow,
        ),
        if (snapshot.enabled) ...[
          const SizedBox(height: 20),
          Row(
            children: [
              Expanded(
                child: Text(
                  'Quarantined Devices',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w900,
                  ),
                ),
              ),
              Text(
                '${snapshot.devices.length}',
                style: Theme.of(context).textTheme.labelLarge?.copyWith(
                  color: Theme.of(context).colorScheme.error,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          if (snapshot.devices.isEmpty)
            const _QuarantineEmptyCard()
          else
            ...snapshot.devices.map(
              (client) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _QuarantinedDeviceCard(
                  client: client,
                  working: _working,
                  onRelease: () => _release(client),
                ),
              ),
            ),
        ],
      ],
    );
  }

  Widget _buildFirewallaContent(OpenwallaQuarantineSnapshot snapshot) {
    final colors = Theme.of(context).colorScheme;
    final pending = snapshot.pendingDevices;
    final approved = snapshot.approvedDevices;
    final quarantined = snapshot.devices;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _FirewallaAutoQuarantineCard(
          snapshot: snapshot,
          working: _working,
          onEnabledChanged: _setEnabled,
        ),
        if (snapshot.discoveryError) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: colors.errorContainer.withValues(alpha: 0.34),
              borderRadius: BorderRadius.circular(8),
            ),
            child: Text(
              'New device discovery failed. Check the router firewall service.',
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: colors.onErrorContainer,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
        const SizedBox(height: 16),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: SegmentedButton<_FirewallaQuarantineTab>(
            showSelectedIcon: false,
            segments: [
              ButtonSegment(
                value: _FirewallaQuarantineTab.pending,
                label: Text('Pending (${pending.length})'),
              ),
              ButtonSegment(
                value: _FirewallaQuarantineTab.approved,
                label: Text('Approved (${approved.length})'),
              ),
              ButtonSegment(
                value: _FirewallaQuarantineTab.quarantined,
                label: Text('Quarantined (${quarantined.length})'),
              ),
            ],
            selected: {_firewallaTab},
            onSelectionChanged: _working
                ? null
                : (selection) {
                    setState(() => _firewallaTab = selection.first);
                  },
          ),
        ),
        const SizedBox(height: 16),
        if (_firewallaTab == _FirewallaQuarantineTab.pending) ...[
          if (pending.isEmpty)
            const _QuarantineEmptyCard(
              message: 'No devices are pending approval.',
            )
          else
            ...pending.map(
              (client) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _FirewallaQuarantineDeviceCard(
                  key: ValueKey('fw-quarantine-pending-${client.macAddress}'),
                  client: client,
                  actionLabel: 'Approve',
                  actionIcon: Icons.check_rounded,
                  working: _working,
                  onAction: () => _approve(client),
                ),
              ),
            ),
        ] else if (_firewallaTab == _FirewallaQuarantineTab.approved) ...[
          if (approved.isEmpty)
            const _QuarantineEmptyCard(
              message: 'No devices are approved yet.',
            )
          else
            ...approved.map(
              (client) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _FirewallaQuarantineDeviceCard(
                  key: ValueKey('fw-quarantine-approved-${client.macAddress}'),
                  client: client,
                  actionLabel: 'Revoke',
                  actionIcon: Icons.gpp_bad_rounded,
                  working: _working,
                  onAction: () => _revoke(client),
                ),
              ),
            ),
        ] else ...[
          Row(
            children: [
              Expanded(
                child: Text(
                  'Quarantined Devices',
                  style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w900,
                  ),
                ),
              ),
              Text(
                '${quarantined.length}',
                style: Theme.of(context).textTheme.labelLarge?.copyWith(
                  color: colors.error,
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(width: 8),
              TextButton.icon(
                key: const ValueKey('fw-quarantine-add-device'),
                onPressed: _working ? null : _quarantineDevice,
                icon: const Icon(Icons.add_rounded, size: 18),
                label: const Text('Quarantine'),
              ),
            ],
          ),
          const SizedBox(height: 8),
          if (quarantined.isEmpty)
            const _QuarantineEmptyCard()
          else
            ...quarantined.map(
              (client) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _FirewallaQuarantineDeviceCard(
                  key: ValueKey('fw-quarantine-device-${client.macAddress}'),
                  client: client,
                  actionLabel: 'Release',
                  actionIcon: Icons.lock_open_rounded,
                  working: _working,
                  onAction: () => _release(client),
                ),
              ),
            ),
        ],
      ],
    );
  }
}

enum _FirewallaQuarantineTab { pending, approved, quarantined }

class _FirewallaAutoQuarantineCard extends StatelessWidget {
  final OpenwallaQuarantineSnapshot snapshot;
  final bool working;
  final ValueChanged<bool> onEnabledChanged;

  const _FirewallaAutoQuarantineCard({
    required this.snapshot,
    required this.working,
    required this.onEnabledChanged,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final activeColor = snapshot.enabled
        ? const Color(0xFF20CF70)
        : colors.onSurfaceVariant;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Container(
              width: 44,
              height: 44,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: activeColor.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Icon(Icons.gpp_good_rounded, color: activeColor),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Automatic Quarantine',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    snapshot.enabled
                        ? 'Enabled and monitoring'
                        : 'Disabled',
                    style: TextStyle(
                      color: activeColor,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'New devices need approval before network and router access.',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
            Switch(
              key: const ValueKey('fw-quarantine-auto-switch'),
              value: snapshot.enabled,
              onChanged: working ? null : onEnabledChanged,
            ),
          ],
        ),
      ),
    );
  }
}

class _FirewallaQuarantineDeviceCard extends StatelessWidget {
  final Client client;
  final String actionLabel;
  final IconData actionIcon;
  final bool working;
  final VoidCallback onAction;

  const _FirewallaQuarantineDeviceCard({
    super.key,
    required this.client,
    required this.actionLabel,
    required this.actionIcon,
    required this.working,
    required this.onAction,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final offline = client.status.toLowerCase() == 'offline';
    final subtitle = client.ipAddress == 'Offline'
        ? 'Offline · ${client.macAddress}'
        : '${client.ipAddress}  ${client.macAddress}';
    return Card(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 14, 14, 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  width: 42,
                  height: 42,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: (offline ? colors.onSurfaceVariant : colors.primary)
                        .withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Icon(
                    offline ? Icons.wifi_off_rounded : Icons.devices_rounded,
                    color: offline ? colors.onSurfaceVariant : colors.primary,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        client.displayName,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.titleSmall
                            ?.copyWith(fontWeight: FontWeight.w900),
                      ),
                      const SizedBox(height: 3),
                      Text(
                        subtitle,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: colors.onSurfaceVariant,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Align(
              alignment: Alignment.centerRight,
              child: OutlinedButton.icon(
                onPressed: working ? null : onAction,
                icon: Icon(actionIcon, size: 18),
                label: Text(actionLabel),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _QuarantineDevicePicker extends StatelessWidget {
  final List<Client> clients;

  const _QuarantineDevicePicker({required this.clients});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return FractionallySizedBox(
      heightFactor: 0.7,
      child: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  'Quarantine a Device',
                  style: Theme.of(context).textTheme.titleLarge?.copyWith(
                    fontWeight: FontWeight.w900,
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 10),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  'This cuts off internet and router access, including DHCP and DNS.',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: colors.onSurfaceVariant,
                  ),
                ),
              ),
            ),
            Expanded(
              child: ListView.separated(
                itemCount: clients.length,
                separatorBuilder: (_, _) => const Divider(height: 1),
                itemBuilder: (context, index) {
                  final client = clients[index];
                  return ListTile(
                    key: ValueKey('fw-quarantine-pick-${client.macAddress}'),
                    leading: Icon(Icons.devices_rounded, color: colors.primary),
                    title: Text(client.displayName),
                    subtitle: Text(
                      '${client.ipAddress}  ${client.macAddress}',
                    ),
                    trailing: const Icon(Icons.chevron_right_rounded),
                    onTap: () => Navigator.of(context).pop(client),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _QuarantineControlCard extends StatelessWidget {
  final OpenwallaQuarantineSnapshot snapshot;
  final bool working;
  final ValueChanged<bool> onEnabledChanged;
  final VoidCallback onScanNow;

  const _QuarantineControlCard({
    required this.snapshot,
    required this.working,
    required this.onEnabledChanged,
    required this.onScanNow,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final activeColor = snapshot.enabled
        ? const Color(0xFF20CF70)
        : colors.onSurfaceVariant;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Row(
              children: [
                Container(
                  width: 44,
                  height: 44,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: activeColor.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Icon(Icons.gpp_good_rounded, color: activeColor),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Automatic Quarantine',
                        style: Theme.of(context).textTheme.titleMedium
                            ?.copyWith(fontWeight: FontWeight.w900),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        snapshot.enabled
                            ? snapshot.running
                                  ? 'Enabled and monitoring'
                                  : 'Enabled, service stopped'
                            : 'Disabled',
                        style: TextStyle(
                          color: activeColor,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ],
                  ),
                ),
                Switch(
                  value: snapshot.enabled,
                  onChanged: working ? null : onEnabledChanged,
                ),
              ],
            ),
            const SizedBox(height: 14),
            const Divider(height: 1),
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: InputDecorator(
                    decoration: const InputDecoration(
                      labelText: 'Scan interval',
                      prefixIcon: Icon(Icons.timer_outlined),
                    ),
                    child: Text('${snapshot.intervalSeconds} seconds'),
                  ),
                ),
                const SizedBox(width: 10),
                OutlinedButton.icon(
                  onPressed: working || !snapshot.enabled ? null : onScanNow,
                  icon: working
                      ? const SizedBox.square(
                          dimension: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.radar_rounded),
                  label: const Text('Scan'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _QuarantinedDeviceCard extends StatelessWidget {
  final Client client;
  final bool working;
  final VoidCallback onRelease;

  const _QuarantinedDeviceCard({
    required this.client,
    required this.working,
    required this.onRelease,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            Container(
              width: 42,
              height: 42,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: colors.error.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Icon(Icons.gpp_bad_rounded, color: colors.error),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    client.displayName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    '${client.ipAddress}  ${client.macAddress}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            OutlinedButton.icon(
              onPressed: working ? null : onRelease,
              icon: const Icon(Icons.lock_open_rounded),
              label: const Text('Release'),
            ),
          ],
        ),
      ),
    );
  }
}

class _QuarantineEmptyCard extends StatelessWidget {
  final String message;

  const _QuarantineEmptyCard({
    this.message = 'No devices are currently quarantined.',
  });

  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 28),
      child: Column(
        children: [
          Icon(
            Icons.verified_user_outlined,
            size: 34,
            color: Theme.of(context).colorScheme.onSurfaceVariant,
          ),
          const SizedBox(height: 10),
          Text(message, textAlign: TextAlign.center),
        ],
      ),
    ),
  );
}

class _QuarantineMessageCard extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _QuarantineMessageCard({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) => Card(
    child: Padding(
      padding: const EdgeInsets.all(18),
      child: Column(
        children: [
          Text(message, textAlign: TextAlign.center),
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
