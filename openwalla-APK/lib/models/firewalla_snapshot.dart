import 'package:openwalla/models/client.dart';

class FirewallaDevice {
  final String mac;
  final String? name;
  final String? hostname;
  final String? ip;
  final String? intf;
  final String? status;
  final int totalDownloadBytes;
  final int totalUploadBytes;
  final int? lastActiveTimestamp;
  final String? vendor;
  final Map<String, dynamic> raw;

  const FirewallaDevice({
    required this.mac,
    this.name,
    this.hostname,
    this.ip,
    this.intf,
    this.status,
    this.totalDownloadBytes = 0,
    this.totalUploadBytes = 0,
    this.lastActiveTimestamp,
    this.vendor,
    this.raw = const {},
  });

  factory FirewallaDevice.fromJson(Map<String, dynamic> json) {
    int intValue(dynamic value) {
      if (value is int) return value;
      if (value is num) return value.round();
      return int.tryParse(value?.toString() ?? '') ?? 0;
    }

    final timestamp = json['lastActiveTimestamp'];
    return FirewallaDevice(
      mac: (json['mac'] ?? json['macAddr'] ?? '').toString(),
      name: json['name']?.toString(),
      hostname: (json['bname'] ?? json['hostname'])?.toString(),
      ip: (json['ip'] ?? json['ipv4'])?.toString(),
      intf: json['intf']?.toString(),
      status: json['status']?.toString(),
      totalDownloadBytes: intValue(
        json['totalDownload'] ?? json['total_download'] ?? json['rxBytes'],
      ),
      totalUploadBytes: intValue(
        json['totalUpload'] ?? json['total_upload'] ?? json['txBytes'],
      ),
      lastActiveTimestamp: timestamp is num
          ? timestamp.round()
          : int.tryParse(timestamp?.toString() ?? ''),
      vendor: json['macVendor']?.toString(),
      raw: Map<String, dynamic>.from(json),
    );
  }

  String get displayName {
    final value = name?.trim();
    if (value != null && value.isNotEmpty) return value;
    final lease = hostname?.trim();
    if (lease != null && lease.isNotEmpty) return lease;
    return mac;
  }

  bool get isActive {
    final value = (status ?? '').toLowerCase();
    return value == 'recent' || value == 'online' || value == 'active';
  }

  Client toClient({bool blocked = false, bool quarantined = false}) {
    return Client(
      ipAddress: ip ?? 'N/A',
      macAddress: mac,
      hostname: displayName,
      vendor: vendor,
      totalDownloadBytes: totalDownloadBytes,
      totalUploadBytes: totalUploadBytes,
      isBlocked: blocked,
      isQuarantined: quarantined,
      status: isActive ? 'online' : 'offline',
    );
  }
}

class FirewallaInterface {
  final String name;
  final String? type;
  final String? uuid;
  final String? ipAddress;
  final String? subnet;
  final Map<String, dynamic> raw;

  const FirewallaInterface({
    required this.name,
    this.type,
    this.uuid,
    this.ipAddress,
    this.subnet,
    this.raw = const {},
  });

  factory FirewallaInterface.fromJson(Map<String, dynamic> json) {
    return FirewallaInterface(
      name: (json['name'] ?? '').toString(),
      type: json['type']?.toString(),
      uuid: json['uuid']?.toString(),
      ipAddress: (json['ip_address'] ?? json['ip'])?.toString(),
      subnet: json['subnet']?.toString(),
      raw: Map<String, dynamic>.from(json),
    );
  }

  /// VLAN interfaces created by Firewalla standalone are named `fwv<vid>`.
  bool get isVlanInterface =>
      RegExp(r'^fwv\d+$').hasMatch(name.trim().toLowerCase());

  /// Whether this represents a real (non-VLAN/non-tunnel) network interface.
  bool get isRealNetworkInterface {
    final lower = name.trim().toLowerCase();
    if (lower.isEmpty ||
        lower == 'lo' ||
        lower == 'loopback' ||
        isVlanInterface) {
      return false;
    }
    if (RegExp(
      r'^(wg|tun|tap|tailscale|zt|docker|veth|virbr|br-)',
    ).hasMatch(lower)) {
      return false;
    }
    final normalizedType = (type ?? '').toLowerCase();
    return !const {
      'loopback',
      'wireguard',
      'vpn',
      'tailscale',
    }.contains(normalizedType);
  }
}

class FirewallaLink {
  final String name;
  final String? state;
  final int rxBytes;
  final int txBytes;

  const FirewallaLink({
    required this.name,
    this.state,
    this.rxBytes = 0,
    this.txBytes = 0,
  });

  factory FirewallaLink.fromJson(Map<String, dynamic> json) {
    int intValue(dynamic value) => value is num
        ? value.round()
        : int.tryParse(value?.toString() ?? '') ?? 0;
    return FirewallaLink(
      name: (json['name'] ?? '').toString(),
      state: json['state']?.toString(),
      rxBytes: intValue(json['rxBytes']),
      txBytes: intValue(json['txBytes']),
    );
  }
}

class FirewallaSnapshot {
  final int observedAt;
  final List<FirewallaInterface> interfaces;
  final List<FirewallaDevice> devices;
  final List<FirewallaDevice> offlineDevices;
  final List<FirewallaLink> links;
  final Set<String> blocked;
  final Set<String> quarantined;
  final Set<String> pendingApproval;
  final Set<String> approved;
  final int rulesCount;
  final Map<String, dynamic> raw;

  const FirewallaSnapshot({
    required this.observedAt,
    required this.interfaces,
    required this.devices,
    required this.offlineDevices,
    required this.links,
    required this.blocked,
    required this.quarantined,
    required this.pendingApproval,
    required this.approved,
    required this.rulesCount,
    required this.raw,
  });

  factory FirewallaSnapshot.fromJson(Map<String, dynamic> json) {
    List<Map<String, dynamic>> listOf(String key) {
      final value = json[key];
      if (value is! List) return const [];
      return value
          .whereType<Map>()
          .map((item) => Map<String, dynamic>.from(item))
          .toList();
    }

    Set<String> macSet(dynamic value) {
      if (value is! List) return {};
      return value
          .map((item) => item.toString().toUpperCase())
          .where((item) => item.isNotEmpty)
          .toSet();
    }

    final policies = json['policies'];
    final policyMap = policies is Map ? policies : const {};
    final auto = json['auto'] ?? policyMap['auto'];
    final autoMap = auto is Map ? auto : const {};
    final rules = policyMap['rules'];
    final custom = policyMap['custom'];
    final customItems = custom is Map ? custom['items'] : null;
    final customCount = customItems is List ? customItems.length : null;

    return FirewallaSnapshot(
      observedAt: json['observedAt'] is num
          ? (json['observedAt'] as num).round()
          : int.tryParse(json['observedAt']?.toString() ?? '') ?? 0,
      interfaces: listOf(
        'interfaces',
      ).map(FirewallaInterface.fromJson).toList(),
      devices: listOf('devices').map(FirewallaDevice.fromJson).toList(),
      offlineDevices: listOf(
        'offlineDevices',
      ).map(FirewallaDevice.fromJson).toList(),
      links: listOf('links').map(FirewallaLink.fromJson).toList(),
      blocked: macSet(json['blocks']),
      quarantined: macSet(json['quarantined']),
      pendingApproval: macSet(autoMap['pending']),
      approved: macSet(autoMap['approved']),
      rulesCount: rules is num
          ? rules.round()
          : int.tryParse(rules?.toString() ?? '') ?? customCount ?? 0,
      raw: Map<String, dynamic>.from(json),
    );
  }

  List<FirewallaDevice> get allDevices => [...devices, ...offlineDevices];

  List<Client> toClients({bool includeOffline = true}) {
    final list = includeOffline ? allDevices : devices;
    return list
        .map(
          (device) => device.toClient(
            blocked: blocked.contains(device.mac.toUpperCase()),
            quarantined: quarantined.contains(device.mac.toUpperCase()),
          ),
        )
        .toList();
  }
}
