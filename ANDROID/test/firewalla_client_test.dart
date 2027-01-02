import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:openwalla/models/firewalla_router.dart';
import 'package:openwalla/services/firewalla_api.dart';
import 'package:openwalla/services/firewalla_client.dart';

void main() {
  late HttpServer server;
  late String? receivedCookie;
  late Map<String, dynamic>? receivedLoginBody;
  late String? receivedFirewallaHeader;
  late String? receivedAlertBody;

  setUp(() async {
    receivedCookie = null;
    receivedLoginBody = null;
    receivedFirewallaHeader = null;
    receivedAlertBody = null;
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen((request) async {
      final body = await utf8.decoder.bind(request).join();
      if (request.uri.path == '/v1/session' && request.method == 'POST') {
        receivedLoginBody = jsonDecode(body) as Map<String, dynamic>;
        receivedFirewallaHeader = request.headers.value('x-firewalla');
        if (receivedLoginBody?['key'] == 'secret') {
          request.response.statusCode = 204;
          request.response.headers.add(
            'set-cookie',
            'firewalla_session=abc123; Path=/; HttpOnly; SameSite=Strict',
          );
        } else {
          request.response.statusCode = 401;
        }
        await request.response.close();
        return;
      }
      if (request.uri.path == '/dashboard/json/stats.json') {
        receivedCookie = request.headers.value('cookie');
        request.response.statusCode = 200;
        request.response.headers.contentType = ContentType.json;
        request.response.write(
          jsonEncode({
            'devices': [
              {'name': 'Phone', 'mac': '02:00:00:00:00:01'},
            ],
          }),
        );
        await request.response.close();
        return;
      }
      if (request.uri.path == '/v1/alerts' && request.method == 'POST') {
        receivedCookie = request.headers.value('cookie');
        receivedFirewallaHeader = request.headers.value('x-firewalla');
        receivedAlertBody = body;
        request.response.statusCode = 204;
        await request.response.close();
        return;
      }
      if (request.uri.path == '/v1/session/logout') {
        request.response.statusCode = 204;
        await request.response.close();
        return;
      }
      request.response.statusCode = 404;
      await request.response.close();
    });
  });

  tearDown(() async {
    await server.close(force: true);
  });

  FirewallaRouter router({String key = 'secret'}) => FirewallaRouter(
    id: 'test',
    name: 'Test router',
    address: '127.0.0.1:${server.port}',
    adminKey: key,
    useHttps: false,
  );

  test('login sends key and Firewalla header and stores session cookie', () async {
    final client = FirewallaClient(router());
    await client.login();
    expect(client.isAuthenticated, isTrue);
    expect(receivedLoginBody, {'key': 'secret'});
    expect(receivedFirewallaHeader, '1');

    final api = FirewallaApi(client);
    final stats = await api.stats();
    expect(receivedCookie, 'firewalla_session=abc123');
    expect((stats['devices'] as List).first['name'], 'Phone');

    await api.markAlert(7, through: true);
    expect(receivedFirewallaHeader, '1');
    expect(receivedCookie, 'firewalla_session=abc123');
    expect(jsonDecode(receivedAlertBody!), {'id': 7, 'through': true});

    await client.logout();
    expect(client.isAuthenticated, isFalse);
  });

  test('login throws auth exception for a wrong administrator key', () async {
    final client = FirewallaClient(router(key: 'wrong'));
    await expectLater(
      client.login(),
      throwsA(isA<FirewallaAuthException>()),
    );
    expect(client.isAuthenticated, isFalse);
  });

  test('HTTPS preference falls back to the plain HTTP LAN endpoint', () async {
    final client = FirewallaClient(
      FirewallaRouter(
        id: 'https-pref',
        name: 'Test router',
        address: '127.0.0.1:${server.port}',
        adminKey: 'secret',
        useHttps: true,
      ),
    );
    await client.login();
    expect(client.isAuthenticated, isTrue);
    expect(client.useHttps, isFalse);
  });

  test('login through LAN web proxy keeps lan session cookie and Origin', () async {
    late String? seenCookie;
    late String? seenOrigin;
    late String? seenLogoutCookie;
    final proxy = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    final origin = 'http://127.0.0.1:${proxy.port}';
    proxy.listen((request) async {
      final body = await utf8.decoder.bind(request).join();
      if (request.uri.path == '/v1/session' && request.method == 'POST') {
        seenOrigin = request.headers.value('origin');
        final data = jsonDecode(body) as Map<String, dynamic>;
        if (data['key'] == 'secret' &&
            seenOrigin == origin &&
            request.headers.value('x-firewalla') == '1') {
          request.response.statusCode = 204;
          request.response.headers.add(
            'set-cookie',
            'firewalla_lan_session=lan123; Path=/; HttpOnly; SameSite=Strict',
          );
        } else {
          request.response.statusCode = 403;
        }
        await request.response.close();
        return;
      }
      if (request.uri.path == '/dashboard/json/stats.json') {
        if (request.headers.value('cookie') != 'firewalla_lan_session=lan123') {
          request.response.statusCode = 401;
        } else {
          seenCookie = request.headers.value('cookie');
          request.response.statusCode = 200;
          request.response.headers.contentType = ContentType.json;
          request.response.write(jsonEncode({'devices': []}));
        }
        await request.response.close();
        return;
      }
      if (request.uri.path == '/v1/session/logout') {
        seenLogoutCookie = request.headers.value('cookie');
        request.response.statusCode = 204;
        await request.response.close();
        return;
      }
      request.response.statusCode = 404;
      await request.response.close();
    });
    addTearDown(() => proxy.close(force: true));

    final client = FirewallaClient(
      FirewallaRouter(
        id: 'lan-proxy',
        name: 'Firewalla LAN proxy',
        address: '127.0.0.1:${proxy.port}',
        adminKey: 'secret',
        useHttps: false,
      ),
    );
    await client.login();
    expect(client.isAuthenticated, isTrue);
    expect(seenOrigin, origin);

    final stats = await FirewallaApi(client).stats();
    expect(stats['devices'], isEmpty);
    expect(seenCookie, 'firewalla_lan_session=lan123');

    await client.logout();
    expect(seenLogoutCookie, 'firewalla_lan_session=lan123');
    expect(client.isAuthenticated, isFalse);
  });
}
