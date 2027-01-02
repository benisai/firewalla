class FirewallaRouter {
  final String id;
  final String name;
  final String address;
  final String adminKey;
  final bool useHttps;
  final String? lastKnownHostname;
  final int identityVersion;

  const FirewallaRouter({
    required this.id,
    required this.name,
    required this.address,
    required this.adminKey,
    required this.useHttps,
    this.lastKnownHostname,
    this.identityVersion = 2,
  });

  factory FirewallaRouter.fromJson(Map<String, dynamic> json) {
    return FirewallaRouter(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      address: json['address']?.toString() ?? '',
      adminKey: json['adminKey']?.toString() ?? '',
      useHttps: json['useHttps'] == true || json['useHttps'] == 'true',
      lastKnownHostname: json['lastKnownHostname']?.toString(),
      identityVersion:
          int.tryParse(json['identityVersion']?.toString() ?? '') ?? 2,
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'address': address,
    'adminKey': adminKey,
    'useHttps': useHttps,
    if (lastKnownHostname != null) 'lastKnownHostname': lastKnownHostname,
    'identityVersion': identityVersion,
  };

  FirewallaRouter copyWith({
    String? id,
    String? name,
    String? address,
    String? adminKey,
    bool? useHttps,
    String? lastKnownHostname,
    int? identityVersion,
  }) {
    return FirewallaRouter(
      id: id ?? this.id,
      name: name ?? this.name,
      address: address ?? this.address,
      adminKey: adminKey ?? this.adminKey,
      useHttps: useHttps ?? this.useHttps,
      lastKnownHostname: lastKnownHostname ?? this.lastKnownHostname,
      identityVersion: identityVersion ?? this.identityVersion,
    );
  }

  String get baseUrl {
    var value = address.trim().replaceAll(RegExp(r'/+$'), '');
    if (value.startsWith('http://') || value.startsWith('https://')) {
      return value;
    }
    return '${useHttps ? 'https' : 'http'}://$value';
  }

  Uri uri(String path) {
    final base = baseUrl;
    return Uri.parse('$base${path.startsWith('/') ? path : '/$path'}');
  }
}
