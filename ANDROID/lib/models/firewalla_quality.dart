class FirewallaQualitySample {
  final DateTime timestamp;
  final double? latencyMs;
  final double? variationMs;
  final double? lossPercent;
  final double? dnsMs;
  final int? dnsFailures;
  final bool error;
  final bool routeError;
  final bool dnsError;

  const FirewallaQualitySample({
    required this.timestamp,
    this.latencyMs,
    this.variationMs,
    this.lossPercent,
    this.dnsMs,
    this.dnsFailures,
    this.error = false,
    this.routeError = false,
    this.dnsError = false,
  });

  bool get isOk => !error && !routeError && latencyMs != null;

  factory FirewallaQualitySample.fromJson(Map<String, dynamic> json) {
    double? number(dynamic value) {
      if (value is num) return value.toDouble();
      return double.tryParse(value?.toString() ?? '');
    }

    final at = json['at'];
    final timestamp = at is num
        ? DateTime.fromMillisecondsSinceEpoch(at.round(), isUtc: true)
        : DateTime.tryParse(at?.toString() ?? '')?.toUtc() ??
              DateTime.fromMillisecondsSinceEpoch(0, isUtc: true);
    return FirewallaQualitySample(
      timestamp: timestamp,
      latencyMs: number(json['latency']),
      variationMs: number(json['variation']),
      lossPercent: number(json['loss']),
      dnsMs: number(json['dnsMs']),
      dnsFailures: json['dnsFailures'] is num
          ? (json['dnsFailures'] as num).round()
          : int.tryParse(json['dnsFailures']?.toString() ?? ''),
      error: json['error'] == true,
      routeError: json['routeError'] == true,
      dnsError: json['dnsError'] == true,
    );
  }
}

class FirewallaQualityConfig {
  final bool enabled;
  final String target;
  final int minutes;

  const FirewallaQualityConfig({
    required this.enabled,
    required this.target,
    required this.minutes,
  });

  factory FirewallaQualityConfig.fromJson(Map<String, dynamic> json) {
    return FirewallaQualityConfig(
      enabled: json['enabled'] == true,
      target: json['target']?.toString() ?? '1.1.1.1',
      minutes: json['minutes'] is num
          ? (json['minutes'] as num).round()
          : int.tryParse(json['minutes']?.toString() ?? '') ?? 5,
    );
  }
}

class FirewallaQuality {
  final FirewallaQualityConfig config;
  final bool online;
  final bool pending;
  final int now;
  final List<FirewallaQualitySample> samples;

  const FirewallaQuality({
    required this.config,
    required this.online,
    required this.pending,
    required this.now,
    required this.samples,
  });

  factory FirewallaQuality.fromJson(Map<String, dynamic> json) {
    final config = json['config'];
    final rawSamples = json['samples'];
    return FirewallaQuality(
      config: FirewallaQualityConfig.fromJson(
        config is Map ? Map<String, dynamic>.from(config) : const {},
      ),
      online: json['online'] != false,
      pending: json['pending'] == true,
      now: json['now'] is num
          ? (json['now'] as num).round()
          : DateTime.now().millisecondsSinceEpoch,
      samples: rawSamples is List
          ? rawSamples
                .whereType<Map>()
                .map(
                  (item) => FirewallaQualitySample.fromJson(
                    Map<String, dynamic>.from(item),
                  ),
                )
                .toList()
          : const [],
    );
  }

  FirewallaQualitySample? get latest => samples.isEmpty ? null : samples.last;
}
