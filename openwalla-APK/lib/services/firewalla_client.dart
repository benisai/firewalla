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
    return inner is HandshakeException ||
        error.message?.contains('CERTIFICATE_VERIFY_FAILED') == true;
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
      final match = RegExp(r'firewalla_session=([^;]+)')
          .firstMatch(rawCookies.join(','));
      if (match == null) {
        throw const FirewallaApiException(500, 'Session cookie was not returned.');
      }
      _sessionCookie = 'firewalla_session=${match.group(1)}';
      return;
    }
    if (response.statusCode == 401) {
      throw const FirewallaAuthException();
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
