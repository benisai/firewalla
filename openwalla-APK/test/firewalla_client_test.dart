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
}
