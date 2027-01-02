import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:openwalla/main.dart';
import 'package:openwalla/models/router.dart' as model;
import 'package:openwalla/state/app_state.dart';
import 'package:openwalla/services/sqm_wan_interfaces.dart';
import 'package:openwalla/widgets/luci_app_bar.dart';
import 'package:openwalla/widgets/luci_toast.dart';
import 'package:openwalla/widgets/openwrt_feature_gate.dart';

class SmartQueueScreen extends ConsumerStatefulWidget {
  const SmartQueueScreen({super.key});

  @override
  ConsumerState<SmartQueueScreen> createState() => _SmartQueueScreenState();
}

class _SmartQueueScreenState extends ConsumerState<SmartQueueScreen> {
  OpenwrtSqmQueue? _queue;
  List<SqmWanInterface> _interfaces = const [];
  String? _selectedInterface;
  bool _isLoading = true;
  bool _isSaving = false;
  bool _hasStartedLoad = false;
  String? _error;
  String _firewallaMode = 'default';

  @override
  void initState() {
    super.initState();
  }

  Future<void> _load() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final appState = ref.read(appStateProvider);
      final isFirewalla =
          appState.selectedRouter?.backendType ==
          model.RouterBackendType.firewalla;
      final results = await Future.wait<Object?>([
        appState.fetchSqmQueues(context: context),
        appState.fetchSqmWanInterfaces(context: context),
        if (isFirewalla) appState.fetchFirewallaQosMode(),
      ]);
      if (!mounted) return;
      final queues = results[0] as List<OpenwrtSqmQueue>;
      final interfaces = results[1] as List<SqmWanInterface>;
      final firewallaMode = isFirewalla
          ? (results[2] as String? ?? 'default')
          : 'default';
      final current = queues.firstOrNull;
      final selected = current == null
          ? interfaces.where((item) => item.device != null).firstOrNull
          : interfaces
                .where(
                  (item) =>
                      item.name == current.interfaceName ||
                      item.device == current.interfaceName,
                )
                .firstOrNull;
      setState(() {
        _queue =
            current ??
            OpenwrtSqmQueue(
              section: '',
              enabled: false,
              interfaceName: selected?.device ?? '',
              downloadKbps: 0,
              uploadKbps: 0,
              qdisc: 'cake',
              script: 'piece_of_cake.qos',
              debugLogging: false,
              verbosity: '5',
            );
        _interfaces = interfaces;
        _selectedInterface = selected?.name;
        _firewallaMode = firewallaMode;
        _isLoading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Unable to load SQM settings.';
        _isLoading = false;
      });
    }
  }

  void _update(OpenwrtSqmQueue queue) => setState(() => _queue = queue);

  Future<void> _save({bool? enabled}) async {
    final queue = _queue;
    if (queue == null || _isSaving) return;
    final disablingExisting = enabled == false && queue.section.isNotEmpty;
    final selected = _interfaces
        .where((item) => item.name == _selectedInterface)
        .firstOrNull;
    if (!disablingExisting && selected?.device == null) {
      context.showToastError('Select an available WAN interface');
      return;
    }
    setState(() => _isSaving = true);
    try {
      var device = queue.interfaceName;
      if (!disablingExisting) {
        final currentInterfaces = await ref
            .read(appStateProvider)
            .fetchSqmWanInterfaces(context: context);
        if (!mounted) return;
        final current = currentInterfaces
            .where((item) => item.name == _selectedInterface)
            .firstOrNull;
        if (current?.device == null) {
          throw StateError(
            'The selected WAN interface is unavailable. Refresh and try again.',
          );
        }
        device = current!.device!;
      }
      final resolvedQueue = OpenwrtSqmQueue(
        section: queue.section,
        enabled: enabled ?? queue.enabled,
        interfaceName: device,
        downloadKbps: queue.downloadKbps,
        uploadKbps: queue.uploadKbps,
        qdisc: queue.qdisc,
        script: queue.script,
        debugLogging: queue.debugLogging,
        verbosity: queue.verbosity,
      );
      await ref.read(appStateProvider).saveSqmQueue(resolvedQueue);
      if (!mounted) return;
      context.showToastSuccess(
        enabled == null
            ? 'Smart Queue settings saved'
            : enabled
            ? 'Smart Queue enabled'
            : 'Smart Queue disabled',
      );
      await _load();
    } catch (e) {
      if (!mounted) return;
      context.showToastError('Could not save SQM settings', subtitle: '$e');
      if (enabled != null) await _load();
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  OpenwrtSqmQueue _copyQueue(
    OpenwrtSqmQueue queue, {
    int? downloadKbps,
    int? uploadKbps,
  }) {
    return OpenwrtSqmQueue(
      section: queue.section,
      enabled: queue.enabled,
      interfaceName: queue.interfaceName,
      downloadKbps: downloadKbps ?? queue.downloadKbps,
      uploadKbps: uploadKbps ?? queue.uploadKbps,
      qdisc: queue.qdisc,
      script: queue.script,
      debugLogging: queue.debugLogging,
      verbosity: queue.verbosity,
    );
  }

  String _firewallaModeLabel(String mode) =>
      mode == 'speed' ? 'Speed' : 'Default';

  Future<void> _showFirewallaModeSheet() async {
    final selected = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) =>
          _FirewallaQueueModeSheet(selected: _firewallaMode),
    );
    if (selected == null || !mounted) return;
    try {
      await ref.read(appStateProvider).saveFirewallaQosMode(selected);
      if (!mounted) return;
      setState(() => _firewallaMode = selected);
      context.showToastSuccess(
        'Mode set to ${_firewallaModeLabel(selected)}',
      );
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not save Smart Queue mode',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
    }
  }

  Future<void> _saveFirewalla({bool? enabled}) async {
    final queue = _queue;
    if (queue == null || _isSaving) return;
    final nextEnabled = enabled ?? queue.enabled;
    bool validRate(int kbps) => kbps >= 100 && kbps <= 10000000;
    if (nextEnabled &&
        (!validRate(queue.downloadKbps) || !validRate(queue.uploadKbps))) {
      context.showToastError(
        'Enter download and upload speeds between 0.1 and 10000 Mbps',
      );
      return;
    }
    if (!nextEnabled &&
        ((queue.downloadKbps != 0 && !validRate(queue.downloadKbps)) ||
            (queue.uploadKbps != 0 && !validRate(queue.uploadKbps)))) {
      context.showToastError(
        'Enter download and upload speeds between 0.1 and 10000 Mbps',
      );
      return;
    }
    setState(() => _isSaving = true);
    try {
      final resolvedQueue = OpenwrtSqmQueue(
        section: queue.section.isEmpty ? 'firewalla_qos' : queue.section,
        enabled: nextEnabled,
        interfaceName: queue.interfaceName,
        downloadKbps: queue.downloadKbps,
        uploadKbps: queue.uploadKbps,
        qdisc: queue.qdisc,
        script: queue.script,
        debugLogging: queue.debugLogging,
        verbosity: queue.verbosity,
      );
      await ref.read(appStateProvider).saveSqmQueue(resolvedQueue);
      if (!mounted) return;
      context.showToastSuccess(
        enabled == null
            ? 'Smart Queue settings saved'
            : nextEnabled
            ? 'Smart Queue enabled'
            : 'Smart Queue disabled',
      );
      await _load();
    } catch (error) {
      if (!mounted) return;
      context.showToastError(
        'Could not save Smart Queue settings',
        subtitle: error.toString().replaceFirst('Bad state: ', ''),
      );
      if (enabled != null) await _load();
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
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

  Widget _firewallaStatusText(bool enabled) => Text(
    enabled ? 'Enabled' : 'Disabled',
    style: TextStyle(
      color: Theme.of(context).colorScheme.onSurfaceVariant,
      fontWeight: FontWeight.w700,
    ),
  );

  @override
  Widget build(BuildContext context) {
    final queue = _queue;
    final colorScheme = Theme.of(context).colorScheme;
    final isFirewalla =
        ref.watch(appStateProvider).selectedRouter?.backendType ==
        model.RouterBackendType.firewalla;

    return Scaffold(
      appBar: const LuciAppBar(title: 'Smart Queue', showBack: true),
      body: SafeArea(
        top: false,
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
            children: isFirewalla
                ? [_buildFirewallaInstalledContent()]
                : [
                    Text(
                      'Smart Queue Management',
                      style: Theme.of(context).textTheme.titleLarge?.copyWith(
                        color: colorScheme.onSurface,
                        fontWeight: FontWeight.w900,
                        letterSpacing: 0,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Configure SQM traffic shaping for one network interface.',
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: colorScheme.onSurfaceVariant,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0,
                      ),
                    ),
                    const SizedBox(height: 18),
                    OpenwrtFeatureGate(
                      feature: OpenwrtFeature.sqm,
                      title: 'SQM is not installed',
                      message:
                          'Install sqm-scripts before configuring Smart Queue traffic shaping on this router.',
                      installLabel: 'Install Smart Queue',
                      builder: (_) => _buildInstalledContent(queue),
                    ),
                  ],
          ),
        ),
      ),
    );
  }

  Widget _buildFirewallaInstalledContent() {
    if (!_hasStartedLoad) {
      _hasStartedLoad = true;
      WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    }
    if (_isLoading) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 48),
        child: Center(child: CircularProgressIndicator()),
      );
    }
    if (_error != null) {
      return _SqmEmptyCard(message: _error!, onRefresh: _load);
    }
    final queue = _queue;
    if (queue == null) return const SizedBox.shrink();
    return _buildFirewallaEditor(queue);
  }

  Widget _buildFirewallaEditor(OpenwrtSqmQueue queue) {
    final colors = Theme.of(context).colorScheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _controlSurface(
          SwitchListTile.adaptive(
            key: const ValueKey('firewalla-smart-queue-enabled'),
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 8,
            ),
            secondary: _statusIcon(Icons.speed_rounded),
            title: const Text('Smart Queue'),
            subtitle: _isSaving
                ? const Text('Applying...')
                : _firewallaStatusText(queue.enabled),
            value: queue.enabled,
            onChanged: _isSaving
                ? null
                : (value) => _saveFirewalla(enabled: value),
          ),
        ),
        const SizedBox(height: 12),
        _controlSurface(
          ListTile(
            key: const ValueKey('firewalla-smart-queue-mode'),
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 8,
            ),
            leading: _statusIcon(Icons.tune_rounded),
            title: const Text('Mode'),
            subtitle: Text(
              _firewallaModeLabel(_firewallaMode),
              style: TextStyle(
                color: colors.onSurfaceVariant,
                fontWeight: FontWeight.w700,
              ),
            ),
            trailing: const Icon(Icons.chevron_right_rounded),
            onTap: _isSaving ? null : _showFirewallaModeSheet,
          ),
        ),
        const SizedBox(height: 12),
        _controlSurface(
          Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    _statusIcon(Icons.swap_vert_rounded),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        'Line Speed',
                        style: Theme.of(context).textTheme.titleMedium
                            ?.copyWith(
                              color: colors.onSurface,
                              fontWeight: FontWeight.w900,
                            ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                Text(
                  'Set each rate slightly below your sustained internet speed.',
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
                ),
                const SizedBox(height: 14),
                _FirewallaMbpsField(
                  key: const ValueKey('firewalla-smart-queue-download'),
                  label: 'Download (Mbps)',
                  icon: Icons.download_rounded,
                  valueKbps: queue.downloadKbps,
                  enabled: !_isSaving,
                  onChanged: (kbps) => _update(
                    _copyQueue(queue, downloadKbps: kbps),
                  ),
                ),
                const SizedBox(height: 12),
                _FirewallaMbpsField(
                  key: const ValueKey('firewalla-smart-queue-upload'),
                  label: 'Upload (Mbps)',
                  icon: Icons.upload_rounded,
                  valueKbps: queue.uploadKbps,
                  enabled: !_isSaving,
                  onChanged: (kbps) =>
                      _update(_copyQueue(queue, uploadKbps: kbps)),
                ),
                const SizedBox(height: 16),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    onPressed: _isSaving ? null : _saveFirewalla,
                    icon: _isSaving
                        ? const SizedBox(
                            height: 18,
                            width: 18,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.save_rounded),
                    label: Text(_isSaving ? 'Saving' : 'Save & Apply'),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildInstalledContent(OpenwrtSqmQueue? queue) {
    if (!_hasStartedLoad) {
      _hasStartedLoad = true;
      WidgetsBinding.instance.addPostFrameCallback((_) => _load());
    }
    if (_isLoading) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 48),
        child: Center(child: CircularProgressIndicator()),
      );
    }
    if (_error != null) {
      return _SqmEmptyCard(message: _error!, onRefresh: _load);
    }
    if (queue == null) return const SizedBox.shrink();
    return _SqmEditor(
      queue: queue,
      interfaces: _interfaces,
      selectedInterface: _selectedInterface,
      onInterfaceChanged: (name) => setState(() => _selectedInterface = name),
      isSaving: _isSaving,
      onChanged: _update,
      onEnabledChanged: (enabled) => _save(enabled: enabled),
      onSave: _save,
    );
  }
}

class _SqmEditor extends StatelessWidget {
  final OpenwrtSqmQueue queue;
  final List<SqmWanInterface> interfaces;
  final String? selectedInterface;
  final ValueChanged<String?> onInterfaceChanged;
  final bool isSaving;
  final ValueChanged<OpenwrtSqmQueue> onChanged;
  final ValueChanged<bool> onEnabledChanged;
  final VoidCallback onSave;

  const _SqmEditor({
    required this.queue,
    required this.interfaces,
    required this.selectedInterface,
    required this.onInterfaceChanged,
    required this.isSaving,
    required this.onChanged,
    required this.onEnabledChanged,
    required this.onSave,
  });

  OpenwrtSqmQueue _copy({
    int? downloadKbps,
    int? uploadKbps,
    String? qdisc,
    String? script,
  }) {
    return OpenwrtSqmQueue(
      section: queue.section,
      enabled: queue.enabled,
      interfaceName: queue.interfaceName,
      downloadKbps: downloadKbps ?? queue.downloadKbps,
      uploadKbps: uploadKbps ?? queue.uploadKbps,
      qdisc: qdisc ?? queue.qdisc,
      script: script ?? queue.script,
      debugLogging: queue.debugLogging,
      verbosity: queue.verbosity,
    );
  }

  @override
  Widget build(BuildContext context) {
    final colorScheme = Theme.of(context).colorScheme;

    return Container(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
      decoration: BoxDecoration(
        color: colorScheme.surface,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(
          color: colorScheme.outlineVariant.withValues(alpha: 0.42),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Material(
            color: queue.enabled
                ? colorScheme.primary.withValues(alpha: 0.09)
                : colorScheme.surfaceContainerHighest.withValues(alpha: 0.3),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(8),
              side: BorderSide(
                color:
                    (queue.enabled
                            ? colorScheme.primary
                            : colorScheme.outlineVariant)
                        .withValues(alpha: 0.3),
              ),
            ),
            child: SwitchListTile.adaptive(
              secondary: Icon(
                Icons.speed_rounded,
                color: queue.enabled
                    ? colorScheme.primary
                    : colorScheme.onSurfaceVariant,
              ),
              title: const Text('Smart Queue'),
              subtitle: Text(queue.enabled ? 'Enabled' : 'Disabled'),
              value: queue.enabled,
              onChanged: isSaving ? null : onEnabledChanged,
            ),
          ),
          const SizedBox(height: 20),
          const _SqmSectionLabel(
            icon: Icons.swap_vert_rounded,
            title: 'Connection & Bandwidth',
            subtitle: 'Select the WAN interface and available line speed.',
          ),
          const SizedBox(height: 10),
          _SqmFieldGroup(
            child: Column(
              children: [
                DropdownButtonFormField<String>(
                  key: ValueKey(selectedInterface),
                  initialValue: selectedInterface,
                  isExpanded: true,
                  borderRadius: BorderRadius.circular(8),
                  dropdownColor: colorScheme.surfaceContainerHigh,
                  iconEnabledColor: colorScheme.primary,
                  decoration: InputDecoration(
                    labelText: 'Network Interface',
                    hintText: interfaces.isEmpty
                        ? 'No WAN interfaces found'
                        : 'Select WAN interface',
                    prefixIcon: const Icon(Icons.lan_outlined),
                  ),
                  items: interfaces
                      .map(
                        (item) => DropdownMenuItem(
                          value: item.name,
                          enabled: item.device != null,
                          child: Text(
                            item.device == null
                                ? '${item.label} (unavailable)'
                                : item.label,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      )
                      .toList(),
                  onChanged: isSaving ? null : onInterfaceChanged,
                ),
                const SizedBox(height: 12),
                _NumberField(
                  label: 'Download Speed',
                  icon: Icons.download_rounded,
                  value: queue.downloadKbps,
                  enabled: !isSaving,
                  onChanged: (value) => onChanged(_copy(downloadKbps: value)),
                ),
                const SizedBox(height: 12),
                _NumberField(
                  label: 'Upload Speed',
                  icon: Icons.upload_rounded,
                  value: queue.uploadKbps,
                  enabled: !isSaving,
                  onChanged: (value) => onChanged(_copy(uploadKbps: value)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          const _SqmSectionLabel(
            icon: Icons.tune_rounded,
            title: 'Queue Behavior',
            subtitle: 'Choose how traffic is classified and scheduled.',
          ),
          const SizedBox(height: 10),
          _SqmFieldGroup(
            child: Column(
              children: [
                DropdownButtonFormField<String>(
                  initialValue: queue.qdisc,
                  isExpanded: true,
                  borderRadius: BorderRadius.circular(8),
                  dropdownColor: colorScheme.surfaceContainerHigh,
                  iconEnabledColor: colorScheme.primary,
                  decoration: const InputDecoration(
                    labelText: 'Queueing Discipline',
                    prefixIcon: Icon(Icons.account_tree_outlined),
                  ),
                  items: const ['cake', 'fq_codel', 'codel', 'sfq', 'pie']
                      .map(
                        (name) => DropdownMenuItem(
                          value: name,
                          child: Text(name, overflow: TextOverflow.ellipsis),
                        ),
                      )
                      .toList(),
                  onChanged: isSaving
                      ? null
                      : (value) => onChanged(_copy(qdisc: value)),
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: queue.script,
                  isExpanded: true,
                  borderRadius: BorderRadius.circular(8),
                  dropdownColor: colorScheme.surfaceContainerHigh,
                  iconEnabledColor: colorScheme.primary,
                  decoration: const InputDecoration(
                    labelText: 'Queue Setup Script',
                    prefixIcon: Icon(Icons.description_outlined),
                  ),
                  items:
                      const [
                            'piece_of_cake.qos',
                            'layer_cake.qos',
                            'simple.qos',
                            'simplest.qos',
                            'simplest_tbf.qos',
                          ]
                          .map(
                            (name) => DropdownMenuItem(
                              value: name,
                              child: Text(
                                name,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          )
                          .toList(),
                  onChanged: isSaving
                      ? null
                      : (value) => onChanged(_copy(script: value)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 18),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              onPressed:
                  isSaving ||
                      selectedInterface == null ||
                      !interfaces.any(
                        (item) =>
                            item.name == selectedInterface &&
                            item.device != null,
                      )
                  ? null
                  : onSave,
              icon: isSaving
                  ? const SizedBox(
                      height: 18,
                      width: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.save_rounded),
              label: const Text('Save & Apply'),
            ),
          ),
        ],
      ),
    );
  }
}

class _NumberField extends StatefulWidget {
  final String label;
  final IconData icon;
  final int value;
  final bool enabled;
  final ValueChanged<int> onChanged;

  const _NumberField({
    required this.label,
    required this.icon,
    required this.value,
    required this.enabled,
    required this.onChanged,
  });

  @override
  State<_NumberField> createState() => _NumberFieldState();
}

class _NumberFieldState extends State<_NumberField> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.value.toString());
  }

  @override
  void didUpdateWidget(covariant _NumberField oldWidget) {
    super.didUpdateWidget(oldWidget);
    final next = widget.value.toString();
    if (_controller.text != next) _controller.text = next;
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: _controller,
      enabled: widget.enabled,
      keyboardType: TextInputType.number,
      decoration: InputDecoration(
        labelText: widget.label,
        prefixIcon: Icon(widget.icon),
        suffixText: 'kbit/s',
      ),
      onChanged: (value) => widget.onChanged(int.tryParse(value) ?? 0),
    );
  }
}

class _FirewallaMbpsField extends StatefulWidget {
  final String label;
  final IconData icon;
  final int valueKbps;
  final bool enabled;
  final ValueChanged<int> onChanged;

  const _FirewallaMbpsField({
    super.key,
    required this.label,
    required this.icon,
    required this.valueKbps,
    required this.enabled,
    required this.onChanged,
  });

  @override
  State<_FirewallaMbpsField> createState() => _FirewallaMbpsFieldState();
}

class _FirewallaMbpsFieldState extends State<_FirewallaMbpsField> {
  late final TextEditingController _controller;
  final FocusNode _focusNode = FocusNode();

  String _format(int kbps) {
    if (kbps <= 0) return '';
    final value = kbps / 1000;
    if (value == value.roundToDouble()) return value.toInt().toString();
    return value.toStringAsFixed(1).replaceFirst(RegExp(r'\.0$'), '');
  }

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: _format(widget.valueKbps));
  }

  @override
  void didUpdateWidget(covariant _FirewallaMbpsField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_focusNode.hasFocus) return;
    final next = _format(widget.valueKbps);
    if (_controller.text != next) _controller.text = next;
  }

  @override
  void dispose() {
    _controller.dispose();
    _focusNode.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: _controller,
      focusNode: _focusNode,
      enabled: widget.enabled,
      keyboardType: const TextInputType.numberWithOptions(decimal: true),
      decoration: InputDecoration(
        labelText: widget.label,
        hintText: 'Line rate',
        prefixIcon: Icon(widget.icon),
      ),
      onChanged: (value) {
        final text = value.trim();
        if (text.isEmpty) {
          widget.onChanged(0);
          return;
        }
        final parsed = double.tryParse(text);
        if (parsed == null || parsed < 0) return;
        widget.onChanged((parsed * 1000).round());
      },
    );
  }
}

class _FirewallaQueueModeSheet extends StatelessWidget {
  final String selected;

  const _FirewallaQueueModeSheet({required this.selected});

  Widget _option(
    BuildContext context, {
    required String value,
    required String label,
    required String subtitle,
    required IconData icon,
  }) {
    final colors = Theme.of(context).colorScheme;
    final active = selected == value;
    return Material(
      color: active
          ? colors.primary.withValues(alpha: 0.08)
          : colors.surfaceContainerHighest.withValues(alpha: 0.3),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(8),
        side: BorderSide(
          color:
              (active ? colors.primary : colors.outlineVariant).withValues(
                alpha: active ? 0.5 : 0.42,
              ),
        ),
      ),
      clipBehavior: Clip.antiAlias,
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
        leading: Icon(
          icon,
          color: active ? colors.primary : colors.onSurfaceVariant,
        ),
        title: Text(
          label,
          style: Theme.of(
            context,
          ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w900),
        ),
        subtitle: Text(subtitle),
        trailing: active
            ? Icon(Icons.check_circle_rounded, color: colors.primary)
            : Icon(Icons.circle_outlined, color: colors.outline),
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
              'Queue Mode',
              style: Theme.of(
                context,
              ).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w900),
            ),
            const SizedBox(height: 6),
            Text(
              'Choose how Smart Queue manages traffic.',
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
            ),
            const SizedBox(height: 16),
            _option(
              context,
              value: 'default',
              label: 'Default',
              subtitle: 'Balanced queue behavior using your line speeds.',
              icon: Icons.balance_rounded,
            ),
            const SizedBox(height: 10),
            _option(
              context,
              value: 'speed',
              label: 'Speed',
              subtitle: 'Prioritizes throughput for active traffic.',
              icon: Icons.bolt_rounded,
            ),
            const SizedBox(height: 14),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  Icons.info_outline_rounded,
                  size: 16,
                  color: colors.onSurfaceVariant,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'The local API does not expose a queue mode setting yet. Your choice is saved on this device.',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: colors.onSurfaceVariant,
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _SqmSectionLabel extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;

  const _SqmSectionLabel({
    required this.icon,
    required this.title,
    required this.subtitle,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, size: 22, color: colors.primary),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: Theme.of(
                  context,
                ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
              ),
              Text(
                subtitle,
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: colors.onSurfaceVariant),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _SqmFieldGroup extends StatelessWidget {
  final Widget child;

  const _SqmFieldGroup({required this.child});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: colors.surfaceContainerHighest.withValues(alpha: 0.32),
        borderRadius: BorderRadius.circular(8),
      ),
      child: child,
    );
  }
}

class _SqmEmptyCard extends StatelessWidget {
  final String message;
  final VoidCallback onRefresh;

  const _SqmEmptyCard({required this.message, required this.onRefresh});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: OutlinedButton.icon(
        onPressed: onRefresh,
        icon: const Icon(Icons.refresh_rounded),
        label: Text(message),
      ),
    );
  }
}
