import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:openwalla/main.dart';
import 'package:openwalla/models/client.dart';
import 'package:openwalla/models/router.dart' as model;
import 'package:openwalla/models/adblock_report.dart';
import 'package:openwalla/widgets/adblock_activity.dart';
import 'package:openwalla/screens/adblock_reports_screen.dart';
import 'package:openwalla/screens/adblock_exclusions_screen.dart';
import 'package:openwalla/state/app_state.dart';
import 'package:openwalla/widgets/luci_app_bar.dart';
import 'package:openwalla/widgets/luci_toast.dart';
import 'package:openwalla/widgets/openwrt_feature_gate.dart';

const List<_AdblockFeedOption> _adblockFeedOptions = [
  _AdblockFeedOption('adguard', 'AdGuard', 'L, general'),
  _AdblockFeedOption('adguard_tracking', 'AdGuard Tracking', 'L, tracking'),
  _AdblockFeedOption('certpl', 'CERT Polska', 'L, phishing'),
  _AdblockFeedOption('1hosts', '1Hosts', 'VAR, compilation'),
  _AdblockFeedOption('android_tracking', 'Android Tracking', 'S, tracking'),
  _AdblockFeedOption('andryou', 'Andryou', 'L, compilation'),
  _AdblockFeedOption('anti_ad', 'Anti-AD', 'L, compilation'),
  _AdblockFeedOption('anudeep', 'Anudeep', 'M, compilation'),
  _AdblockFeedOption('bitcoin', 'Bitcoin', 'S, mining'),
  _AdblockFeedOption('cpbl', 'CPBL', 'XL, compilation'),
  _AdblockFeedOption('disconnect', 'Disconnect', 'S, general'),
  _AdblockFeedOption('doh_blocklist', 'DoH Blocklist', 'S, doh server'),
  _AdblockFeedOption('firetv_tracking', 'Fire TV Tracking', 'S, tracking'),
  _AdblockFeedOption('hagezi', 'Hagezi', 'VAR, compilation'),
  _AdblockFeedOption('hblock', 'HBlock', 'XL, compilation'),
  _AdblockFeedOption('oisd_small', 'OISD Small', 'L, general'),
  _AdblockFeedOption('phishing_army', 'Phishing Army', 'S, phishing'),
  _AdblockFeedOption('smarttv_tracking', 'Smart TV Tracking', 'S, tracking'),
  _AdblockFeedOption('stevenblack', 'StevenBlack', 'VAR, compilation'),
  _AdblockFeedOption('winspy', 'WinSpy', 'S, telemetry'),
  _AdblockFeedOption('yoyo', 'Yoyo', 'S, general'),
];

class _AdblockFeedOption {
  final String id;
  final String label;
  final String detail;

  const _AdblockFeedOption(this.id, this.label, this.detail);
}

class AdblockScreen extends ConsumerStatefulWidget {
  const AdblockScreen({super.key});

  @override
  ConsumerState<AdblockScreen> createState() => _AdblockScreenState();
}

class _AdblockScreenState extends ConsumerState<AdblockScreen> {
  OpenwrtAdblockSettings? _settings;
  OpenwrtAdblockSettings? _savedSettings;
  bool _isLoading = true;
  bool _isSaving = false;
  bool _hasStartedLoad = false;
  String? _error;
  String? _feedSaveStatus;
  Timer? _feedSaveTimer;
  AdblockReport? _activity;
  bool _activityLoading = false;
  bool _activityError = false;
  int _activityGeneration = 0;
  String _fwSection = 'overview';
  FirewallaAdblockState? _fwState;
  List<Client> _fwClients = const [];
  AdblockListPage? _fwListPage;
  String _fwList = 'block';
  bool _fwLoading = true;
  bool _fwWorking = false;
  bool _fwStarted = false;
  String? _fwError;
  final _fwListSearchController = TextEditingController();
  final _fwAddDomainController = TextEditingController();
  final _fwDeviceSearchController = TextEditingController();
  final _fwSubNameController = TextEditingController();
  final _fwSubUrlController = TextEditingController();

  Future<void> _viewReports() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => const AdblockReportsScreen()),
    );
    if (mounted) unawaited(_loadActivity());
  }

  Future<void> _loadActivity() async {
    final generation = ++_activityGeneration;
    if (_settings?.enabled != true || _settings?.reportEnabled != true) return;
    setState(() {
      _activityLoading = true;
      _activityError = false;
    });
    try {
      final report = await ref
          .read(appStateProvider)
          .fetchAdblockReport(limit: 1);
      if (!mounted || generation != _activityGeneration) return;
      setState(() {
        _activity = report;
        _activityError = report == null;
      });
    } catch (_) {
      if (mounted && generation == _activityGeneration) {
        setState(() => _activityError = true);
      }
    } finally {
      if (mounted && generation == _activityGeneration) {
        setState(() => _activityLoading = false);
      }
    }
  }

  Future<void> _load() async {
    if (_isSaving || _feedSaveTimer?.isActive == true) return;
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final settings = await ref
          .read(appStateProvider)
          .fetchAdblockSettings(context: context);
      if (!mounted) return;
      setState(() {
        _settings = settings;
        _savedSettings = settings;
        _feedSaveStatus = null;
        _isLoading = false;
      });
      unawaited(_loadActivity());
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load AdBlock settings.';
        _isLoading = false;
      });
    }
  }

  void _updateFeeds(OpenwrtAdblockSettings settings) {
    _feedSaveTimer?.cancel();
    setState(() {
      _settings = settings;
      _feedSaveStatus = 'Saving...';
    });
    _feedSaveTimer = Timer(const Duration(milliseconds: 500), () {
      unawaited(_save(settings));
    });
  }

  Future<void> _save(
    OpenwrtAdblockSettings settings, {
    bool reports = false,
  }) async {
    if (_isSaving) return;
    _feedSaveTimer?.cancel();
    final savingFeeds = _feedSaveStatus == 'Saving...';
    setState(() {
      _settings = settings;
      _isSaving = true;
    });
    try {
      final state = ref.read(appStateProvider);
      if (reports) {
        await state.setAdblockReportsEnabled(settings);
      } else {
        await state.saveAdblockSettings(settings);
      }
      if (!mounted) return;
      setState(() {
        _savedSettings = settings;
        _isSaving = false;
        if (savingFeeds) _feedSaveStatus = 'Saved';
      });
      if (!savingFeeds) context.showToastSuccess('AdBlock settings saved');
      if (!savingFeeds) unawaited(_loadActivity());
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _settings = _savedSettings;
        _isSaving = false;
        if (savingFeeds) _feedSaveStatus = 'Save failed';
      });
      context.showToastError('Could not save AdBlock settings', subtitle: '$e');
    }
  }

  @override
  void dispose() {
    _activityGeneration++;
    _feedSaveTimer?.cancel();
    _fwListSearchController.dispose();
    _fwAddDomainController.dispose();
    _fwDeviceSearchController.dispose();
    _fwSubNameController.dispose();
    _fwSubUrlController.dispose();
    super.dispose();
  }

  Future<void> _loadFirewalla() async {
    setState(() {
      _fwLoading = true;
      _fwError = null;
    });
    try {
      final appState = ref.read(appStateProvider);
      final state = await appState.fetchFirewallaAdblockState();
      List<Client> clients = const [];
      try {
        clients = await appState.fetchClientsForSelectedRouter();
      } catch (_) {}
      AdblockListPage? page;
      if (_fwSection == 'blocklists') {
        try {
          page = await appState.fetchFirewallaAdblockList(
            _fwList,
            search: _fwListSearchController.text,
            page: 0,
          );
        } catch (_) {}
      }
      if (!mounted) return;
      setState(() {
        _fwState = state;
        _fwClients = clients;
        _fwListPage = page;
        _fwLoading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _fwError = error.toString().replaceFirst('Bad state: ', '');
        _fwLoading = false;
      });
    }
  }

  Future<void> _loadFirewallaList() async {
    try {
      final page = await ref
          .read(appStateProvider)
          .fetchFirewallaAdblockList(
            _fwList,
            search: _fwListSearchController.text,
            page: _fwListPage?.page ?? 0,
          );
      if (!mounted) return;
      setState(() => _fwListPage = page);
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not load domain list',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
    }
  }

  Future<void> _runFwAction(
    Future<FirewallaAdblockState> Function() action, {
    String? success,
    bool refreshList = false,
    bool clearSubForm = false,
  }) async {
    if (_fwWorking) return;
    setState(() => _fwWorking = true);
    try {
      final state = await action();
      if (!mounted) return;
      setState(() {
        _fwState = state;
        if (clearSubForm) {
          _fwSubNameController.clear();
          _fwSubUrlController.clear();
        }
      });
      if (refreshList) await _loadFirewallaList();
      if (!mounted) return;
      if (success != null) context.showToastSuccess(success);
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'AdBlock change failed',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
      await _loadFirewalla();
    } finally {
      if (mounted) setState(() => _fwWorking = false);
    }
  }

  Future<void> _selectFwSection(String section) async {
    if (_fwWorking || _fwSection == section) return;
    setState(() {
      _fwSection = section;
      if (section == 'blocklists') _fwListPage = null;
    });
    if (section == 'blocklists') await _loadFirewallaList();
  }

  Future<void> _setFwMode(String? mode) async {
    if (mode == null || mode == _fwState?.mode) return;
    await _runFwAction(
      () => ref.read(appStateProvider).setFirewallaAdblockMode(mode),
      success: 'AdBlock mode updated',
    );
  }

  Future<void> _setFwOption(String option, bool value) async {
    await _runFwAction(
      () => ref.read(appStateProvider).setFirewallaAdblockOption(option, value),
    );
  }

  Future<void> _setFwDeviceOverride(String mac, String? value) async {
    if (value == null) return;
    await _runFwAction(
      () => ref
          .read(appStateProvider)
          .setFirewallaAdblockDeviceOverride(mac, value),
    );
  }

  Future<void> _fwChangeList(String? list) async {
    if (list == null || list == _fwList) return;
    setState(() {
      _fwList = list;
      _fwListPage = null;
      _fwListSearchController.clear();
      _fwAddDomainController.clear();
    });
    await _loadFirewallaList();
  }

  Future<void> _fwSearchList() async {
    await _loadFirewallaList();
  }

  Future<void> _fwPageList(int delta) async {
    final page = _fwListPage;
    if (page == null) return;
    final next = page.page + delta;
    if (next < 0) return;
    try {
      final result = await ref.read(appStateProvider).fetchFirewallaAdblockList(
        _fwList,
        search: _fwListSearchController.text,
        page: next,
      );
      if (!mounted) return;
      setState(() => _fwListPage = result);
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not load domain list',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
    }
  }

  Future<void> _fwAddDomain() async {
    final domain = _fwAddDomainController.text.trim();
    if (domain.isEmpty) {
      context.showToastWarning('Enter a domain');
      return;
    }
    await _runFwAction(
      () => ref
          .read(appStateProvider)
          .addFirewallaAdblockDomain(_fwList, domain),
      success: 'Domain added',
      refreshList: true,
    );
    if (mounted) _fwAddDomainController.clear();
  }

  Future<void> _fwEntryAction(String domain) async {
    final page = _fwListPage;
    final remote = page?.remote ?? false;
    await _runFwAction(
      () => remote
          ? ref.read(appStateProvider).addFirewallaAdblockDomain('allow', domain)
          : ref
                .read(appStateProvider)
                .removeFirewallaAdblockDomain(_fwList, domain),
      success: remote ? 'Added to allow list' : 'Domain removed',
      refreshList: true,
    );
  }

  Future<void> _fwAllowRecent(String domain) async {
    await _runFwAction(
      () => ref
          .read(appStateProvider)
          .addFirewallaAdblockDomain('allow', domain),
      success: 'Added to allow list',
    );
  }

  Future<void> _fwSubscribe() async {
    final name = _fwSubNameController.text.trim();
    final url = _fwSubUrlController.text.trim();
    if (name.isEmpty ||
        !RegExp(r'^https://', caseSensitive: false).hasMatch(url)) {
      context.showToastWarning('Enter a list name and public HTTPS URL');
      return;
    }
    await _runFwAction(
      () => ref.read(appStateProvider).subscribeFirewallaAdblock(name, url),
      success: 'Subscription added',
      clearSubForm: true,
    );
  }

  Future<void> _fwSubscriptionAction(
    String action,
    String id,
    String name,
  ) async {
    if (action == 'unsubscribe') {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('Remove subscription?'),
          content: Text('Remove $name and its downloaded rules?'),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(dialogContext).pop(true),
              child: const Text('Remove'),
            ),
          ],
        ),
      );
      if (confirmed != true || !mounted) return;
    }
    final success = switch (action) {
      'pause' => 'Subscription paused',
      'resume' => 'Subscription resumed',
      'refresh' => 'Subscription refreshed',
      'unsubscribe' => 'Subscription removed',
      _ => 'Subscription updated',
    };
    await _runFwAction(
      () => ref
          .read(appStateProvider)
          .firewallaAdblockSubscriptionAction(action, id),
      success: success,
    );
    if (action == 'unsubscribe' && mounted && _fwList == id) {
      setState(() {
        _fwList = 'block';
        _fwListPage = null;
      });
    }
  }

  Future<void> _fwUpdateLists() async {
    await _runFwAction(
      () => ref.read(appStateProvider).updateFirewallaAdblockLists(),
      success: 'AdBlock lists updated',
      refreshList: _fwSection == 'blocklists',
    );
  }

  Future<void> _fwResetStats() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Clear statistics?'),
        content: const Text('Delete all saved ad block statistics?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('Clear'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    await _runFwAction(
      () => ref.read(appStateProvider).resetFirewallaAdblockStats(),
      success: 'AdBlock statistics cleared',
    );
  }

  Future<void> _openFirewallaReports() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => const AdblockReportsScreen()),
    );
    if (mounted) await _loadFirewalla();
  }

  @override
  Widget build(BuildContext context) {
    final isFirewalla =
        ref.watch(appStateProvider).selectedRouter?.backendType ==
        model.RouterBackendType.firewalla;
    if (isFirewalla) return _buildFirewallaScreen();
    return Scaffold(
      appBar: const LuciAppBar(title: 'AdBlock', showBack: true),
      body: SafeArea(
        top: false,
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
            children: [
              OpenwrtFeatureGate(
                feature: OpenwrtFeature.adblock,
                title: 'AdBlock is not installed',
                message:
                    'Install the OpenWrt adblock package to manage AdBlock.',
                installLabel: 'Install AdBlock',
                builder: (_) => _buildInstalledContent(),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildFirewallaScreen() {
    if (!_fwStarted) {
      _fwStarted = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) unawaited(_loadFirewalla());
      });
    }
    final state = _fwState;
    return Scaffold(
      appBar: const LuciAppBar(title: 'AdBlock', showBack: true),
      body: SafeArea(
        top: false,
        child: RefreshIndicator(
          onRefresh: _loadFirewalla,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
            children: [
              if (_fwLoading)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 48),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (_fwError != null)
                _controlSurface(
                  Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      children: [
                        Text(_fwError!),
                        const SizedBox(height: 12),
                        OutlinedButton.icon(
                          onPressed: _loadFirewalla,
                          icon: const Icon(Icons.refresh_rounded),
                          label: const Text('Retry'),
                        ),
                      ],
                    ),
                  ),
                )
              else if (state != null) ...[
                SizedBox(
                  height: 2,
                  child: _fwWorking
                      ? const LinearProgressIndicator(minHeight: 2)
                      : null,
                ),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: SegmentedButton<String>(
                    showSelectedIcon: false,
                    segments: const [
                      ButtonSegment(value: 'overview', label: Text('Overview')),
                      ButtonSegment(value: 'devices', label: Text('Devices')),
                      ButtonSegment(
                        value: 'blocklists',
                        label: Text('Blocklists'),
                      ),
                      ButtonSegment(
                        value: 'subscriptions',
                        label: Text('Subscriptions'),
                      ),
                    ],
                    selected: {_fwSection},
                    onSelectionChanged: _fwWorking
                        ? null
                        : (selection) => _selectFwSection(selection.first),
                  ),
                ),
                const SizedBox(height: 14),
                ..._buildFirewallaSection(state),
              ],
            ],
          ),
        ),
      ),
    );
  }

  List<Widget> _buildFirewallaSection(FirewallaAdblockState state) {
    return switch (_fwSection) {
      'devices' => _buildFirewallaDevices(state),
      'blocklists' => _buildFirewallaBlocklists(),
      'subscriptions' => _buildFirewallaSubscriptions(state),
      _ => _buildFirewallaOverview(state),
    };
  }

  String _fwDeviceName(FirewallaAdblockState state, String mac) {
    final normalized = mac.toUpperCase();
    for (final client in _fwClients) {
      if (client.macAddress.toUpperCase() == normalized) {
        return client.displayName;
      }
    }
    return normalized;
  }

  List<Widget> _buildFirewallaOverview(FirewallaAdblockState state) {
    final colors = Theme.of(context).colorScheme;
    final status = !state.live
        ? 'Reboot to attach LAN filtering.'
        : !state.active
        ? 'Device DNS policy is inactive.'
        : state.mode == 'off'
        ? 'Filtering is off.'
        : 'Filtering is on.';
    final statusMessage = state.busy
        ? 'Updating…'
        : state.lastError.isNotEmpty
        ? state.lastError
        : status;
    final source = state.native
        ? 'Firewalla DNS reports blocked queries directly. Repeated requests count separately.'
        : 'Estimates use DNS capture matching filtered devices and active rules.';
    final top = state.stats.top;
    final recent = state.stats.recent;
    return [
      _controlSurface(
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'DNS filtering',
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                key: const ValueKey('fw-adblock-mode'),
                initialValue: const {
                  'off',
                  'local',
                  'normal',
                  'subscriptions',
                }.contains(state.mode)
                    ? state.mode
                    : 'off',
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Mode',
                  prefixIcon: Icon(Icons.tune_rounded),
                ),
                items: const [
                  DropdownMenuItem(value: 'off', child: Text('Off')),
                  DropdownMenuItem(
                    value: 'local',
                    child: Text('Local lists only'),
                  ),
                  DropdownMenuItem(
                    value: 'subscriptions',
                    child: Text('Subscriptions + local lists'),
                  ),
                  DropdownMenuItem(
                    value: 'normal',
                    child: Text(
                      'HaGeZi Normal + subscriptions + local lists',
                    ),
                  ),
                ],
                onChanged: _fwWorking ? null : _setFwMode,
              ),
              const SizedBox(height: 10),
              Text(
                statusMessage,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: state.lastError.isNotEmpty
                      ? colors.error
                      : colors.onSurfaceVariant,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
      ),
      const SizedBox(height: 12),
      _controlSurface(
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: _fwMetric('Block rules', state.blockedRules),
                  ),
                  Expanded(
                    child: _fwMetric('Est. blocks · 24h', state.stats.day),
                  ),
                  Expanded(
                    child: _fwMetric('Est. blocks · 7d', state.stats.week),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                source,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: colors.onSurfaceVariant,
                ),
              ),
              if (state.native)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    state.capturing
                        ? 'Native DNS active.'
                        : 'Waiting for native records.',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
      const SizedBox(height: 12),
      _controlSurface(
        Column(
          children: [
            SwitchListTile.adaptive(
              key: const ValueKey('fw-adblock-default'),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 16,
                vertical: 4,
              ),
              secondary: _statusIcon(Icons.filter_alt_outlined),
              title: const Text('Filter inherited devices'),
              subtitle: const Text('Filter devices that inherit the default'),
              value: state.defaultFilter,
              onChanged: _fwWorking
                  ? null
                  : (value) => _setFwOption('default', value),
            ),
            const Divider(height: 1),
            SwitchListTile.adaptive(
              key: const ValueKey('fw-adblock-protect'),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 16,
                vertical: 4,
              ),
              secondary: _statusIcon(Icons.dns_outlined),
              title: const Text('Redirect routed DNS on port 53'),
              subtitle: const Text('Protect DNS from outside the router'),
              value: state.protect,
              onChanged: _fwWorking
                  ? null
                  : (value) => _setFwOption('protect', value),
            ),
            const Divider(height: 1),
            SwitchListTile.adaptive(
              key: const ValueKey('fw-adblock-encrypted'),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 16,
                vertical: 4,
              ),
              secondary: _statusIcon(Icons.lock_outline_rounded),
              title: const Text('Block encrypted DNS port 853'),
              subtitle: const Text(
                'May interrupt Private DNS; DNS over HTTPS on 443 is unaffected',
              ),
              value: state.encrypted,
              onChanged: _fwWorking
                  ? null
                  : (value) => _setFwOption('encrypted', value),
            ),
            const Divider(height: 1),
            ListTile(
              key: const ValueKey('fw-adblock-reset'),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 16,
                vertical: 4,
              ),
              leading: _statusIcon(Icons.restart_alt_rounded),
              title: const Text('Clear statistics'),
              onTap: _fwWorking ? null : _fwResetStats,
            ),
            const Divider(height: 1),
            ListTile(
              key: const ValueKey('fw-adblock-reports'),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 16,
                vertical: 4,
              ),
              leading: _statusIcon(Icons.receipt_long_outlined),
              title: const Text('DNS Logs'),
              subtitle: const Text('View captured DNS queries'),
              trailing: const Icon(Icons.chevron_right_rounded),
              onTap: _openFirewallaReports,
            ),
          ],
        ),
      ),
      const SizedBox(height: 12),
      _controlSurface(
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Top domains · 24h',
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 8),
              if (top.isEmpty)
                Text(
                  'No matches yet',
                  style: TextStyle(color: colors.onSurfaceVariant),
                )
              else
                for (final item in top)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(
                            item.domain,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Text(
                          item.hits.toString(),
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                      ],
                    ),
                  ),
            ],
          ),
        ),
      ),
      const SizedBox(height: 12),
      _controlSurface(
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Recent matches',
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 8),
              if (recent.isEmpty)
                Text(
                  'No matches yet',
                  style: TextStyle(color: colors.onSurfaceVariant),
                )
              else
                for (final item in recent)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                item.domain,
                                overflow: TextOverflow.ellipsis,
                              ),
                              Text(
                                '${_fwDeviceName(state, item.mac)} · '
                                '${item.timestamp > 0 ? DateTime.fromMillisecondsSinceEpoch(item.timestamp * 1000).toLocal().toString() : ''}',
                                style: Theme.of(context).textTheme.bodySmall
                                    ?.copyWith(color: colors.onSurfaceVariant),
                              ),
                            ],
                          ),
                        ),
                        TextButton(
                          onPressed: _fwWorking
                              ? null
                              : () => _fwAllowRecent(item.domain),
                          child: const Text('Allow'),
                        ),
                      ],
                    ),
                  ),
            ],
          ),
        ),
      ),
    ];
  }

  Widget _fwMetric(String label, int value) {
    return Column(
      children: [
        FittedBox(
          fit: BoxFit.scaleDown,
          child: Text(
            value.toString(),
            style: Theme.of(context).textTheme.titleLarge?.copyWith(
              fontWeight: FontWeight.w900,
            ),
          ),
        ),
        const SizedBox(height: 2),
        Text(
          label,
          textAlign: TextAlign.center,
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
            color: Theme.of(context).colorScheme.onSurfaceVariant,
          ),
        ),
      ],
    );
  }

  List<Widget> _buildFirewallaDevices(FirewallaAdblockState state) {
    final colors = Theme.of(context).colorScheme;
    final names = <String, String>{};
    final order = <String>[];
    void add(String mac, String name) {
      final normalized = mac.toUpperCase();
      if (normalized.isEmpty || names.containsKey(normalized)) return;
      names[normalized] = name;
      order.add(normalized);
    }

    for (final client in _fwClients) {
      final mac = client.macAddress.toUpperCase();
      if (!RegExp(r'^([0-9A-F]{2}:){5}[0-9A-F]{2}$').hasMatch(mac)) continue;
      add(mac, client.displayName);
    }
    for (final mac in state.devices.keys) {
      add(mac, _fwDeviceName(state, mac));
    }
    for (final item in state.stats.devices) {
      add(item.mac, _fwDeviceName(state, item.mac));
    }
    final hits = <String, int>{
      for (final item in state.stats.devices) item.mac: item.hits,
    };
    final query = _fwDeviceSearchController.text.trim().toLowerCase();
    final visible = order
        .where(
          (mac) =>
              query.isEmpty ||
              '${names[mac]} $mac'.toLowerCase().contains(query),
        )
        .toList()
      ..sort(
        (a, b) => (names[a] ?? a).toLowerCase().compareTo(
          (names[b] ?? b).toLowerCase(),
        ),
      );
    return [
      _controlSurface(
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Device overrides',
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                state.mode == 'off'
                    ? 'The master filter is off. Overrides are saved.'
                    : 'Inherited setting is ${state.defaultFilter ? 'on' : 'off'}. Changing an override keeps internet blocks and quarantine in place.',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: colors.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                key: const ValueKey('fw-adblock-device-search'),
                controller: _fwDeviceSearchController,
                onChanged: (_) => setState(() {}),
                decoration: const InputDecoration(
                  hintText: 'Search name or MAC',
                  prefixIcon: Icon(Icons.search_rounded),
                ),
              ),
            ],
          ),
        ),
      ),
      const SizedBox(height: 12),
      if (visible.isEmpty)
        _controlSurface(
          Padding(
            padding: const EdgeInsets.all(16),
            child: Text(
              'No matching devices',
              style: TextStyle(color: colors.onSurfaceVariant),
            ),
          ),
        )
      else
        for (final mac in visible)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _controlSurface(
              ListTile(
                contentPadding: const EdgeInsets.fromLTRB(16, 4, 8, 4),
                title: Text(names[mac] ?? mac),
                subtitle: Text('$mac · ${hits[mac] ?? 0} hits · 24h'),
                trailing: DropdownButton<String>(
                  key: ValueKey('fw-adblock-device-$mac'),
                  value: state.devices[mac] ?? 'inherit',
                  underline: const SizedBox.shrink(),
                  items: const [
                    DropdownMenuItem(value: 'inherit', child: Text('Inherit')),
                    DropdownMenuItem(value: 'on', child: Text('On')),
                    DropdownMenuItem(value: 'off', child: Text('Off')),
                  ],
                  onChanged: _fwWorking
                      ? null
                      : (value) => _setFwDeviceOverride(mac, value),
                ),
              ),
            ),
          ),
    ];
  }

  List<Widget> _buildFirewallaBlocklists() {
    final colors = Theme.of(context).colorScheme;
    final state = _fwState;
    final page = _fwListPage;
    final subscriptions = state?.subscriptions ?? const [];
    final listOptions = <(String, String)>[
      ('block', 'Block'),
      ('allow', 'Allow'),
      ('normal', 'HaGeZi Normal'),
      for (final sub in subscriptions) (sub.id, 'Subscription · ${sub.name}'),
    ];
    final selectedList = listOptions.any((item) => item.$1 == _fwList)
        ? _fwList
        : 'block';
    final canAdd = selectedList == 'block' || selectedList == 'allow';
    return [
      _controlSurface(
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Domain lists',
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w900,
                ),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                key: const ValueKey('fw-adblock-list-picker'),
                initialValue: selectedList,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'List',
                  prefixIcon: Icon(Icons.list_alt_rounded),
                ),
                items: listOptions
                    .map(
                      (item) => DropdownMenuItem(
                        value: item.$1,
                        child: Text(item.$2, overflow: TextOverflow.ellipsis),
                      ),
                    )
                    .toList(),
                onChanged: _fwWorking ? null : _fwChangeList,
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      key: const ValueKey('fw-adblock-list-search'),
                      controller: _fwListSearchController,
                      decoration: const InputDecoration(
                        hintText: 'Search domain',
                        prefixIcon: Icon(Icons.search_rounded),
                      ),
                      onSubmitted: (_) => _fwSearchList(),
                    ),
                  ),
                  const SizedBox(width: 8),
                  OutlinedButton(
                    key: const ValueKey('fw-adblock-list-search-btn'),
                    onPressed: _fwWorking ? null : _fwSearchList,
                    child: const Text('Search'),
                  ),
                ],
              ),
              if (canAdd) ...[
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        key: const ValueKey('fw-adblock-domain-input'),
                        controller: _fwAddDomainController,
                        decoration: const InputDecoration(
                          hintText: 'example.com',
                          prefixIcon: Icon(Icons.public_rounded),
                        ),
                        onSubmitted: (_) => _fwAddDomain(),
                      ),
                    ),
                    const SizedBox(width: 8),
                    FilledButton(
                      key: const ValueKey('fw-adblock-add-domain'),
                      onPressed: _fwWorking ? null : _fwAddDomain,
                      child: const Text('Add domain'),
                    ),
                  ],
                ),
              ],
              const SizedBox(height: 10),
              Text(
                'Enter a plain domain. Rules include subdomains. Allow entries take priority. Local edits are saved even when filtering is off.',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: colors.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ),
      ),
      const SizedBox(height: 12),
      if (page == null)
        const Padding(
          padding: EdgeInsets.symmetric(vertical: 24),
          child: Center(child: CircularProgressIndicator()),
        )
      else ...[
        _controlSurface(
          page.entries.isEmpty
              ? Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text(
                    _fwListSearchController.text.trim().isEmpty
                        ? 'No entries'
                        : 'No matching entries',
                    style: TextStyle(color: colors.onSurfaceVariant),
                  ),
                )
              : Column(
                  children: [
                    for (var index = 0; index < page.entries.length; index++) ...[
                      if (index > 0) const Divider(height: 1),
                      ListTile(
                        contentPadding: const EdgeInsets.fromLTRB(16, 0, 8, 0),
                        title: Text(
                          page.entries[index],
                          overflow: TextOverflow.ellipsis,
                        ),
                        trailing: TextButton(
                          key: ValueKey(
                            'fw-adblock-entry-${page.entries[index]}',
                          ),
                          onPressed: _fwWorking
                              ? null
                              : () => _fwEntryAction(page.entries[index]),
                          child: Text(page.remote ? 'Allow' : 'Remove'),
                        ),
                      ),
                    ],
                  ],
                ),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Text(
              '${page.matched} matches · Page ${page.page + 1}',
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: colors.onSurfaceVariant,
              ),
            ),
            const Spacer(),
            TextButton(
              key: const ValueKey('fw-adblock-list-prev'),
              onPressed: page.page > 0 ? () => _fwPageList(-1) : null,
              child: const Text('Previous'),
            ),
            TextButton(
              key: const ValueKey('fw-adblock-list-next'),
              onPressed: page.hasNext ? () => _fwPageList(1) : null,
              child: const Text('Next'),
            ),
          ],
        ),
      ],
    ];
  }

  List<Widget> _buildFirewallaSubscriptions(FirewallaAdblockState state) {
    final colors = Theme.of(context).colorScheme;
    final online = state.mode == 'normal' || state.mode == 'subscriptions';
    final subscriptions = state.subscriptions;
    return [
      _controlSurface(
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      'Subscriptions',
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                  OutlinedButton(
                    key: const ValueKey('fw-adblock-update-lists'),
                    onPressed: _fwWorking || !online ? null : _fwUpdateLists,
                    child: const Text('Update lists'),
                  ),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                online
                    ? 'Enabled lists refresh daily. Failed downloads keep their last working copy.'
                    : 'Downloads are paused and subscriptions are inactive. Choose a mode with subscriptions in Overview to activate them.',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: colors.onSurfaceVariant,
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                key: const ValueKey('fw-adblock-sub-name'),
                controller: _fwSubNameController,
                enabled: !_fwWorking,
                decoration: const InputDecoration(
                  labelText: 'List name',
                  prefixIcon: Icon(Icons.label_outline_rounded),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                key: const ValueKey('fw-adblock-sub-url'),
                controller: _fwSubUrlController,
                enabled: !_fwWorking,
                autocorrect: false,
                enableSuggestions: false,
                decoration: const InputDecoration(
                  labelText: 'Public HTTPS list URL',
                  hintText: 'https://example.org/domains.txt',
                  prefixIcon: Icon(Icons.link_rounded),
                ),
              ),
              const SizedBox(height: 10),
              FilledButton.icon(
                key: const ValueKey('fw-adblock-subscribe'),
                onPressed: _fwWorking || subscriptions.length >= 8
                    ? null
                    : _fwSubscribe,
                icon: const Icon(Icons.add_rounded),
                label: const Text('Subscribe'),
              ),
              const SizedBox(height: 6),
              Text(
                'Use trusted, direct HTTPS links without login details or query strings. Up to 8 lists, 8 MiB each and 250,000 entries combined.',
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: colors.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ),
      ),
      const SizedBox(height: 12),
      if (subscriptions.isEmpty)
        _controlSurface(
          Padding(
            padding: const EdgeInsets.all(16),
            child: Text(
              'No subscriptions yet.',
              style: TextStyle(color: colors.onSurfaceVariant),
            ),
          ),
        )
      else
        for (final sub in subscriptions)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: _controlSurface(
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      '${sub.name} · ${sub.count} domains',
                      style: Theme.of(context).textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      sub.url,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: colors.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '${sub.enabled ? (online ? 'Active' : 'Inactive') : 'Paused'}'
                      ' · Downloaded ${sub.updated > 0 ? DateTime.fromMillisecondsSinceEpoch(sub.updated).toLocal() : 'never'}',
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: colors.onSurfaceVariant,
                      ),
                    ),
                    if (sub.failed > 0)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(
                          'Update failed ${DateTime.fromMillisecondsSinceEpoch(sub.failed).toLocal()}. Using cached rules.',
                          style: Theme.of(context).textTheme.bodySmall?.copyWith(
                            color: colors.error,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 4,
                      runSpacing: 4,
                      children: [
                        OutlinedButton(
                          onPressed: _fwWorking
                              ? null
                              : () {
                                  setState(() {
                                    _fwList = sub.id;
                                    _fwListPage = null;
                                    _fwListSearchController.clear();
                                  });
                                  unawaited(_selectFwSection('blocklists'));
                                },
                          child: const Text('Browse'),
                        ),
                        OutlinedButton(
                          onPressed: _fwWorking
                              ? null
                              : () => _fwSubscriptionAction(
                                  'refresh',
                                  sub.id,
                                  sub.name,
                                ),
                          child: const Text('Refresh'),
                        ),
                        OutlinedButton(
                          onPressed: _fwWorking
                              ? null
                              : () => _fwSubscriptionAction(
                                  sub.enabled ? 'pause' : 'resume',
                                  sub.id,
                                  sub.name,
                                ),
                          child: Text(sub.enabled ? 'Pause' : 'Resume'),
                        ),
                        OutlinedButton(
                          key: ValueKey('fw-adblock-sub-remove-${sub.id}'),
                          onPressed: _fwWorking
                              ? null
                              : () => _fwSubscriptionAction(
                                  'unsubscribe',
                                  sub.id,
                                  sub.name,
                                ),
                          child: const Text('Remove'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
    ];
  }

  Widget _buildInstalledContent() {
    if (!_hasStartedLoad) {
      _hasStartedLoad = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) unawaited(_load());
      });
    }
    if (_isLoading) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 48),
        child: Center(child: CircularProgressIndicator()),
      );
    }
    if (_error != null) {
      return Column(
        children: [
          Text(_error!),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: _load,
            icon: const Icon(Icons.refresh_rounded),
            label: const Text('Retry'),
          ),
        ],
      );
    }
    final settings = _settings;
    if (settings == null) return const SizedBox.shrink();
    final colors = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: 2,
          child: _isSaving ? const LinearProgressIndicator(minHeight: 2) : null,
        ),
        _controlSurface(
          SwitchListTile.adaptive(
            key: const ValueKey('adblock-enabled'),
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 8,
            ),
            secondary: _statusIcon(Icons.shield_outlined),
            title: const Text('Block Ads'),
            subtitle: _statusText(settings.enabled),
            value: settings.enabled,
            onChanged: _isSaving
                ? null
                : (value) => _save(settings.copyWith(enabled: value)),
          ),
        ),
        if (settings.enabled) ...[
          if (settings.reportEnabled) ...[
            const SizedBox(height: 12),
            _controlSurface(
              _activity != null
                  ? AdblockActivity(
                      report: _activity!,
                      onViewReports: _isSaving ? null : _viewReports,
                    )
                  : Padding(
                      padding: const EdgeInsets.all(16),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              _activityError
                                  ? 'DNS statistics unavailable'
                                  : 'Loading DNS activity...',
                            ),
                          ),
                          if (_activityLoading)
                            const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          else
                            IconButton(
                              tooltip: 'Retry statistics',
                              onPressed: _loadActivity,
                              icon: const Icon(Icons.refresh_rounded),
                            ),
                        ],
                      ),
                    ),
            ),
          ] else ...[
            const SizedBox(height: 12),
            _controlSurface(
              ListTile(
                title: const Text('DNS Activity'),
                subtitle: const Text('Collection disabled'),
                trailing: IconButton(
                  tooltip: 'Enable statistics',
                  icon: const Icon(Icons.play_arrow_rounded),
                  onPressed: _isSaving
                      ? null
                      : () => _save(
                          settings.copyWith(reportEnabled: true),
                          reports: true,
                        ),
                ),
              ),
            ),
          ],
          const SizedBox(height: 12),
          _controlSurface(
            ExpansionTile(
              key: const PageStorageKey('adblock-feeds'),
              tilePadding: const EdgeInsets.symmetric(
                horizontal: 16,
                vertical: 8,
              ),
              leading: _statusIcon(Icons.playlist_add_check_rounded),
              title: const Text('Feeds'),
              subtitle: Text(
                [
                  '${settings.selectedFeeds.length} selected',
                  if (_feedSaveStatus != null) _feedSaveStatus!,
                ].join(' - '),
              ),
              childrenPadding: const EdgeInsets.only(bottom: 12),
              shape: const Border(),
              collapsedShape: const Border(),
              children: [
                for (final feed in _adblockFeedOptions)
                  CheckboxListTile(
                    key: ValueKey('feed-${feed.id}'),
                    selected: settings.selectedFeeds.contains(feed.id),
                    selectedTileColor: colors.primary.withValues(alpha: 0.08),
                    title: Text(
                      feed.label,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    subtitle: Text(feed.detail),
                    value: settings.selectedFeeds.contains(feed.id),
                    onChanged: _isSaving
                        ? null
                        : (selected) {
                            final next = [...settings.selectedFeeds];
                            if (selected == true) {
                              next.add(feed.id);
                            } else {
                              next.remove(feed.id);
                            }
                            _updateFeeds(
                              settings.copyWith(selectedFeeds: next),
                            );
                          },
                  ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          _controlSurface(
            ListTile(
              key: const ValueKey('adblock-exclusions'),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 16,
                vertical: 8,
              ),
              leading: _statusIcon(Icons.devices_outlined),
              title: const Text('Exclude Devices'),
              subtitle: const Text('Unfiltered DNS'),
              onTap: _isSaving
                  ? null
                  : () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => const AdblockExclusionsScreen(),
                        ),
                      );
                    },
              trailing: const Icon(Icons.chevron_right_rounded),
            ),
          ),
        ],
      ],
    );
  }

  Widget _controlSurface(Widget child) {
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

  Widget _statusIcon(IconData icon) =>
      Icon(icon, color: Theme.of(context).colorScheme.primary, size: 22);

  Widget _statusText(bool enabled) => Text(
    enabled ? 'Enabled' : 'Disabled',
    style: TextStyle(
      color: Theme.of(context).colorScheme.onSurfaceVariant,
      fontWeight: FontWeight.w700,
    ),
  );
}
