import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:openwalla/models/firewalla_router.dart';
import 'package:openwalla/utils/http_client_manager.dart';
import 'package:openwalla/utils/logger.dart';

class FirewallaAuthException implements Exception {
  final String message;
  const FirewallaAuthException([this.message = 'Incorrect administrator key.']);
  @override
  String toString() => message;
}

class FirewallaApiException implements Exception {
  final int statusCode;
  final String message;
  const FirewallaApiException(this.statusCode, this.message);
  @override
  String toString() => message;
}

class FirewallaClient {
  FirewallaClient(
    this.router, {
    HttpClientManager? httpClientManager,
  }) : _httpClientManager = httpClientManager ?? HttpClientManager();

  final FirewallaRouter router;
  final HttpClientManager _httpClientManager;

  bool _useHttps = false;
  String? _sessionCookie;
  BuildContext? _context;

  bool get useHttps => _useHttps;
  bool get isAuthenticated => _sessionCookie != null;

  String get _authority => Uri.parse(router.baseUrl).authority;

  String get _origin {
    final address = router.address.trim().replaceAll(RegExp(r'/+$'), '');
    final scheme = _useHttps ? 'https' : 'http';
    return Uri.parse('$scheme://$address').origin;
  }

  Uri _uri(String path) {
    final address = router.address.trim().replaceAll(RegExp(r'/+$'), '');
    final scheme = _useHttps ? 'https' : 'http';
    return Uri.parse('$scheme://$address${path.startsWith('/') ? path : '/$path'}');
  }

  Dio _client() {
    final client = _httpClientManager.getClient(
      _authority,
      _useHttps,
      context: _context,
    );
    client.options.validateStatus = (_) => true;
    return client;
  }

  Options _options({bool post = false}) {
    final headers = <String, dynamic>{
      'Accept': 'application/json',
      // The Firewalla LAN/WAN web proxy requires a same-origin POST and the
      // FireApi backend rejects a mismatched Origin header.
      'Origin': _origin,
      if (post) 'Content-Type': 'application/json',
      if (post) 'X-Firewalla': '1',
      if (_sessionCookie != null) 'Cookie': _sessionCookie!,
    };
    return Options(
      headers: headers,
      sendTimeout: const Duration(seconds: 15),
      receiveTimeout: const Duration(seconds: 20),
      followRedirects: true,
      validateStatus: (_) => true,
    );
  }

  bool _isCertificateError(DioException error) {
    final inner = error.error;
    final detail = inner is HandshakeException
        ? inner.message
        : inner?.toString() ?? '';
    final text = '${error.message ?? ''} $detail'.toLowerCase();
    return text.contains('certificate') ||
        text.contains('cert_') ||
        text.contains('verify failed');
  }

  Future<void> login({BuildContext? context}) async {
    _context = context;
    _useHttps = router.useHttps;
    try {
      await _loginWithCurrentProtocol();
    } on DioException catch (error) {
      if (_useHttps && _isCertificateError(error) && _context != null) {
        final accepted = await _httpClientManager
            .promptForCertificateAcceptance(
              context: _context!,
              hostWithPort: _authority,
              useHttps: true,
            );
        if (accepted) {
          await _loginWithCurrentProtocol();
          return;
        }
      }
      if (!_useHttps) {
        final previous = _useHttps;
        _useHttps = true;
        try {
          await _loginWithCurrentProtocol();
          return;
        } on FirewallaAuthException {
          rethrow;
        } catch (_) {
          _useHttps = previous;
        }
      } else {
        // Firewalla's LAN dashboard is HTTP on port 80. If the user entered
        // an https:// address (or an old profile was saved as HTTPS), retry
        // the plain HTTP endpoint instead of failing on connection refusal.
        final previous = _useHttps;
        _useHttps = false;
        try {
          await _loginWithCurrentProtocol();
          return;
        } on FirewallaAuthException {
          rethrow;
        } catch (_) {
          _useHttps = previous;
        }
      }
      Logger.error('Firewalla login failed for ${router.address}', error);
      rethrow;
    }
  }

  Future<void> _loginWithCurrentProtocol() async {
    final response = await _client().postUri(
      _uri('/v1/session'),
      data: {'key': router.adminKey},
      options: _options(post: true),
    );
    if (response.statusCode == 204 || response.statusCode == 200) {
      final rawCookies = response.headers.map['set-cookie'] ?? const <String>[];
      // Direct FireApi uses firewalla_session; the LAN/WAN web proxy rewrites
      // it to firewalla_lan_session / firewalla_wan_session and expects that
      // cookie name on subsequent requests.
      final match = RegExp(
        r'(firewalla_(?:lan_|wan_)?session)=([^;]+)',
      ).firstMatch(rawCookies.join(','));
      if (match == null) {
        throw const FirewallaApiException(500, 'Session cookie was not returned.');
      }
      _sessionCookie = '${match.group(1)}=${match.group(2)}';
      return;
    }
    if (response.statusCode == 401) {
      throw const FirewallaAuthException();
    }
    if (response.statusCode == 403) {
      throw const FirewallaApiException(
        403,
        'The Firewalla router refused the login request. Use the LAN gateway address (for example http://192.168.1.1) and make sure Firewalla local web access is enabled.',
      );
    }
    if (response.statusCode == 404) {
      throw const FirewallaApiException(
        404,
        'Firewalla local API was not found at this address. Enter the LAN gateway address without a port.',
      );
    }
    throw FirewallaApiException(
      response.statusCode ?? 0,
      'Login failed (${response.statusCode ?? 'no response'}).',
    );
  }

  dynamic _handle(Response<dynamic> response) {
    final status = response.statusCode ?? 0;
    if (status == 401) {
      _sessionCookie = null;
      throw const FirewallaAuthException('Session expired. Sign in again.');
    }
    if (status >= 200 && status < 300) {
      return response.data;
    }
    var message = 'Request failed ($status).';
    final data = response.data;
    if (data is Map && data['error'] is String) {
      message = data['error'].toString();
    }
    throw FirewallaApiException(status, message);
  }

  Future<dynamic> getJson(String path) async {
    final response = await _client().getUri(
      _uri(path),
      options: _options(),
    );
    return _handle(response);
  }

  Future<dynamic> postJson(String path, [Object? body]) async {
    final response = await _client().postUri(
      _uri(path),
      data: body ?? const <String, dynamic>{},
      options: _options(post: true),
    );
    return _handle(response);
  }

  Future<void> keepalive() async {
    if (_sessionCookie == null) return;
    try {
      await postJson('/v1/session/keepalive');
    } catch (_) {
      // The next real request will surface session expiry.
    }
  }

  Future<void> logout() async {
    if (_sessionCookie != null) {
      try {
        await postJson('/v1/session/logout');
      } catch (_) {
        // Signing out locally must still succeed if the router is offline.
      }
    }
    _sessionCookie = null;
    _httpClientManager.disposeClient(_authority, _useHttps);
  }
}
