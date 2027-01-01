import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/state/firewalla_state.dart';
import 'package:openwalla/theme/openwalla_theme.dart';

class MainScreen extends ConsumerStatefulWidget {
  const MainScreen({super.key});

  @override
  ConsumerState<MainScreen> createState() => _MainScreenState();
}

class _MainScreenState extends ConsumerState<MainScreen> {
  int _selectedIndex = 0;

  static const _destinations = [
    NavigationDestination(
      selectedIcon: Icon(Icons.dashboard),
      icon: Icon(Icons.dashboard_outlined),
      label: 'Dashboard',
    ),
    NavigationDestination(
      selectedIcon: Icon(Icons.devices),
      icon: Icon(Icons.devices_outlined),
      label: 'Devices',
    ),
    NavigationDestination(
      selectedIcon: Icon(Icons.notifications),
      icon: Icon(Icons.notifications_outlined),
      label: 'Notifications',
    ),
    NavigationDestination(
      selectedIcon: Icon(Icons.show_chart),
      icon: Icon(Icons.show_chart_outlined),
      label: 'Network',
    ),
    NavigationDestination(
      selectedIcon: Icon(Icons.more_horiz),
      icon: Icon(Icons.more_horiz_outlined),
      label: 'More',
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(firewallaStateProvider);
    final titles = [
      'Dashboard',
      'Devices',
      'Notifications',
      'Network Performance',
      'More',
    ];
    final pages = [
      _DashboardPage(state: state),
      _DevicesPage(state: state),
      _NotificationsPage(state: state),
      _NetworkPage(state: state),
      _MorePage(state: state),
    ];
    return Scaffold(
      appBar: AppBar(
        title: Text(titles[_selectedIndex]),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: state.refreshing ? null : () => state.refresh(),
            icon: state.refreshing
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.refresh),
          ),
        ],
      ),
      body: pages[_selectedIndex],
      bottomNavigationBar: NavigationBar(
        selectedIndex: _selectedIndex,
        onDestinationSelected: (index) =>
            setState(() => _selectedIndex = index),
        destinations: _destinations,
      ),
    );
  }
}

class _PageBody extends StatelessWidget {
  const _PageBody({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: () => FirewallaState.instance.refresh(),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
        children: [child],
      ),
    );
  }
}

class _SectionCard extends StatelessWidget {
  const _SectionCard({
    required this.title,
    required this.child,
    this.subtitle,
  });

  final String title;
  final String? subtitle;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      margin: const EdgeInsets.only(bottom: 14),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: theme.textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                      if (subtitle != null) ...[
                        const SizedBox(height: 2),
                        Text(
                          subtitle!,
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            child,
          ],
        ),
      ),
    );
  }
}

class _SummaryCard extends StatelessWidget {
  const _SummaryCard({
    required this.label,
    required this.value,
    required this.color,
    required this.icon,
  });

  final String label;
  final String value;
  final Color color;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Expanded(
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: theme.colorScheme.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
            color: theme.colorScheme.outlineVariant.withValues(alpha: 0.35),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon, color: color, size: 22),
            const SizedBox(height: 18),
            Text(
              value,
              style: theme.textTheme.headlineSmall?.copyWith(
                fontWeight: FontWeight.w800,
                color: theme.colorScheme.onSurface,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              label,
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DashboardPage extends StatelessWidget {
  const _DashboardPage({required this.state});

  final FirewallaState state;

  @override
  Widget build(BuildContext context) {
    final snapshot = state.snapshot;
    final resources = state.resources ?? const <String, dynamic>{};
    final quality = state.quality ?? const <String, dynamic>{};
    final samples = quality['samples'] is List
        ? quality['samples'] as List
        : const [];
    final lastSample = samples.isNotEmpty && samples.last is Map
        ? samples.last as Map
        : null;
    final deviceCount = state.devices.length;
    final alertCount = state.alerts.where((alert) {
      return alert is Map && alert['read'] != true;
    }).length;
    final policies = snapshot?['policies'];
    final rules = policies is Map ? policies['rules'] : null;

    double? metric(String key) {
      final value = resources[key];
      return value is num ? value.toDouble() : null;
    }

    final cpu = metric('cpuUsagePercent');
    final memory = metric('memoryTotal') != null && metric('memoryTotal')! > 0
        ? 100 * (1 - (metric('memoryFree') ?? 0) / metric('memoryTotal')!)
        : null;
    final loadList = resources['load'];
    final cores = metric('cpuCoreCount');
    final load = loadList is List && loadList.isNotEmpty && cores != null && cores > 0
        ? 100 * ((loadList.first is num ? loadList.first as num : 0) / cores)
        : null;

    return _PageBody(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (state.error != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Text(
                state.error!,
                style: const TextStyle(color: OpenwallaTheme.bad, fontSize: 13),
              ),
            ),
          Row(
            children: [
              _SummaryCard(
                label: 'Devices',
                value: '$deviceCount',
                color: OpenwallaTheme.info,
                icon: Icons.devices_outlined,
              ),
              const SizedBox(width: 10),
              _SummaryCard(
                label: 'Notifications',
                value: '$alertCount',
                color: OpenwallaTheme.warning,
                icon: Icons.notifications_outlined,
              ),
              const SizedBox(width: 10),
              _SummaryCard(
                label: 'Rules',
                value: rules == null ? '—' : '$rules',
                color: OpenwallaTheme.good,
                icon: Icons.rule,
              ),
            ],
          ),
          const SizedBox(height: 16),
          _SectionCard(
            title: 'Network Performance',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.baseline,
                  textBaseline: TextBaseline.alphabetic,
                  children: [
                    Text(
                      lastSample?['latency'] is num
                          ? (lastSample!['latency'] as num).toDouble().toStringAsFixed(1)
                          : '—',
                      style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Text(
                      'ms',
                      style: Theme.of(context).textTheme.titleSmall,
                    ),
                    const SizedBox(width: 6),
                    Text(
                      'Latency',
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: Theme.of(context).colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  quality['online'] == false
                      ? 'Monitor offline'
                      : quality['config'] is Map &&
                              (quality['config'] as Map)['enabled'] == false
                      ? 'Monitoring is paused'
                      : 'Updated ${state.lastUpdated?.toLocal().toString().split('.').first ?? '—'}',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
            ),
          ),
          _SectionCard(
            title: 'System Resources',
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceAround,
              children: [
                _Gauge(label: 'CPU', value: cpu),
                _Gauge(label: 'Mem', value: memory),
                _Gauge(label: 'Load', value: load),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _Gauge extends StatelessWidget {
  const _Gauge({required this.label, required this.value});

  final String label;
  final double? value;

  @override
  Widget build(BuildContext context) {
    final pct = (value ?? 0).clamp(0, 100).toDouble();
    return Column(
      children: [
        SizedBox(
          width: 78,
          height: 78,
          child: Stack(
            alignment: Alignment.center,
            children: [
              CircularProgressIndicator(
                value: pct / 100,
                strokeWidth: 7,
                backgroundColor: Theme.of(context).colorScheme.surfaceContainerHighest,
              ),
              Text(
                value == null ? '—' : '${pct.round()}%',
                style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17),
              ),
            ],
          ),
        ),
        const SizedBox(height: 6),
        Text(label, style: Theme.of(context).textTheme.bodySmall),
      ],
    );
  }
}

class _DevicesPage extends StatelessWidget {
  const _DevicesPage({required this.state});

  final FirewallaState state;

  @override
  Widget build(BuildContext context) {
    final devices = [...state.devices, ...state.offlineDevices];
    return _PageBody(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (devices.isEmpty)
            const _EmptyState(
              icon: Icons.devices_outlined,
              message: 'No devices in the current snapshot.',
            )
          else
            for (final device in devices)
              Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: ListTile(
                  leading: CircleAvatar(
                    backgroundColor: Theme.of(context).colorScheme.surfaceContainer,
                    child: Icon(
                      Icons.wifi,
                      color: device['status'] == 'offline'
                          ? Theme.of(context).colorScheme.onSurfaceVariant
                          : OpenwallaTheme.info,
                    ),
                  ),
                  title: Text(
                    '${device['name'] ?? device['bname'] ?? device['mac'] ?? 'Device'}',
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  subtitle: Text(
                    [
                      if (device['ip'] != null) '${device['ip']}',
                      if (device['mac'] != null) '${device['mac']}',
                    ].join(' · '),
                  ),
                ),
              ),
        ],
      ),
    );
  }
}

class _NotificationsPage extends StatelessWidget {
  const _NotificationsPage({required this.state});

  final FirewallaState state;

  String _timeLabel(dynamic timestamp) {
    if (timestamp is! num) return '';
    return DateTime.fromMillisecondsSinceEpoch(
      (timestamp * 1000).round(),
    ).toLocal().toString().split('.').first;
  }

  @override
  Widget build(BuildContext context) {
    final alerts = state.alerts.whereType<Map>().toList();
    return _PageBody(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (alerts.isEmpty)
            const _EmptyState(
              icon: Icons.notifications_none,
              message: 'No notifications yet.',
            )
          else
            for (final alert in alerts)
              Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: ListTile(
                  leading: CircleAvatar(
                    backgroundColor: Theme.of(context).colorScheme.surfaceContainer,
                    child: Icon(
                      alert['read'] == true
                          ? Icons.notifications_none
                          : Icons.notifications_active,
                      color: alert['read'] == true
                          ? Theme.of(context).colorScheme.onSurfaceVariant
                          : OpenwallaTheme.warning,
                    ),
                  ),
                  title: Text(
                    '${alert['title'] ?? 'Notification'}',
                    style: TextStyle(
                      fontWeight: alert['read'] == true
                          ? FontWeight.w500
                          : FontWeight.w700,
                    ),
                  ),
                  subtitle: Text(_timeLabel(alert['timestamp'])),
                ),
              ),
        ],
      ),
    );
  }
}

class _NetworkPage extends StatelessWidget {
  const _NetworkPage({required this.state});

  final FirewallaState state;

  @override
  Widget build(BuildContext context) {
    final quality = state.quality ?? const <String, dynamic>{};
    final config = quality['config'];
    return _PageBody(
      child: _SectionCard(
        title: 'Network Performance',
        subtitle: config is Map
            ? '${config['target'] ?? '1.1.1.1'} · every ${config['minutes'] ?? 5} min'
            : null,
        child: Text(
          'Timeline, ping test and monitoring settings are wired to the Firewalla quality API in this phase foundation.',
          style: Theme.of(context).textTheme.bodyMedium?.copyWith(
            color: Theme.of(context).colorScheme.onSurfaceVariant,
          ),
        ),
      ),
    );
  }
}

class _MorePage extends StatelessWidget {
  const _MorePage({required this.state});

  final FirewallaState state;

  @override
  Widget build(BuildContext context) {
    final selected = state.selectedRouter;
    return _PageBody(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _SectionCard(
            title: 'This router',
            subtitle: selected == null
                ? null
                : '${selected.useHttps ? 'https' : 'http'}://${selected.address}',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  selected?.name ?? 'Not connected',
                  style: Theme.of(context).textTheme.titleLarge?.copyWith(
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  'Firewalla standalone',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: 16),
                OutlinedButton.icon(
                  onPressed: state.refreshing ? null : () => state.refresh(),
                  icon: const Icon(Icons.refresh),
                  label: const Text('Refresh data'),
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: () => state.logout(),
                  icon: const Icon(Icons.logout),
                  label: const Text('Sign out'),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: OpenwallaTheme.bad,
                  ),
                ),
              ],
            ),
          ),
          if (state.routers.length > 1 || state.routers.isNotEmpty)
            _SectionCard(
              title: 'Saved routers',
              child: Column(
                children: [
                  for (final router in state.routers)
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: Icon(
                        router.id == selected?.id
                            ? Icons.radio_button_checked
                            : Icons.radio_button_unchecked,
                      ),
                      title: Text(router.name),
                      subtitle: Text(
                        '${router.useHttps ? 'https' : 'http'}://${router.address}',
                      ),
                      trailing: router.id == selected?.id
                          ? null
                          : IconButton(
                              tooltip: 'Connect',
                              icon: const Icon(Icons.login),
                              onPressed: state.busy
                                  ? null
                                  : () => state.reconnectSavedRouter(
                                      router.id,
                                      context: context,
                                    ),
                            ),
                    ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _EmptyState extends StatelessWidget {
  const _EmptyState({required this.icon, required this.message});

  final IconData icon;
  final String message;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 48),
      child: Column(
        children: [
          Icon(
            icon,
            size: 42,
            color: Theme.of(context).colorScheme.onSurfaceVariant,
          ),
          const SizedBox(height: 12),
          Text(
            message,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: Theme.of(context).colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}
