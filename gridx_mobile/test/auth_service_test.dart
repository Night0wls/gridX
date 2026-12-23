import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:gridx_mobile/services/auth_service.dart';

const id = '11111111-2222-4333-8444-555555555555';
const email = 'surveyor@example.test';
const token = 'test.header.signature';

void main() {
  late HttpServer server;
  late AuthService api;
  late Map<String, dynamic> login;
  late Map<String, dynamic> profile;
  late List<String> calls;
  late int probeCode;
  late int loginCode;
  late int profileCode;
  String? authorization;
  Object? submitted;

  setUp(() async {
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    api = AuthService(base: 'http://127.0.0.1:${server.port}/api/v1');
    calls = [];
    login = {
      'access_token': token,
      'token_type': 'bearer',
      'user_id': id,
      'username': 'test',
      'role': 'FIELD_SURVEYOR',
      'expires_at': DateTime.now().toUtc().add(const Duration(hours: 1)).toIso8601String(),
    };
    profile = {
      'id': id, 'email': email, 'role': 'FIELD_SURVEYOR',
      'is_active': true, 'username': 'test', 'assigned_area': 'Test area',
      'created_at': '2026-01-01T00:00:00Z', 'last_login': null,
      'last_seen': null, 'presence': 'ONLINE',
    };
    probeCode = 401;
    loginCode = profileCode = 200;
    authorization = null;
    submitted = null;
    server.listen((req) async {
      final path = req.uri.path;
      final header = req.headers.value(HttpHeaders.authorizationHeader);
      calls.add('${req.method} $path');
      final body = await utf8.decoder.bind(req).join();
      var code = 404;
      Object data = {};
      if (path == '/api/v1/auth/login' && req.method == 'POST') {
        submitted = jsonDecode(body);
        code = loginCode;
        data = login;
      } else if (path == '/api/v1/auth/me' && req.method == 'GET') {
        if (header == null) {
          code = probeCode;
        } else {
          authorization = header;
          code = profileCode;
          data = profile;
        }
      }
      req.response.statusCode = code;
      req.response.headers.contentType = ContentType.json;
      req.response.write(jsonEncode(data));
      await req.response.close();
    });
  });

  tearDown(() async {
    await server.close(force: true);
  });

  test('login verifies bearer token and signs out without reusing it', () async {
    final session = await api.signIn(' Surveyor@Example.Test ', ' pass ');
    expect(submitted, {'email': email, 'password': ' pass '});
    expect(calls, [
      'GET /api/v1/auth/me', 'POST /api/v1/auth/login', 'GET /api/v1/auth/me',
    ]);
    expect(authorization, 'Bearer $token');
    expect(session.id, id);
    expect(session.assignedArea, 'Test area');
    session.signOut();
    expect(session.expired, isTrue);
    await expectLater(api.verify(session), throwsA(isA<LoginFailure>()));
    expect(calls, hasLength(3));
  });

  test('old mock service receives no password', () async {
    probeCode = 404;
    await expectLater(api.signIn(email, 'pass'), throwsA(isA<LoginFailure>()));
    expect(calls, ['GET /api/v1/auth/me']);
    expect(submitted, isNull);
  });

  test('incorrect password and disabled account both stop login', () async {
    for (final code in [401, 403]) {
      loginCode = code;
      await expectLater(api.signIn(email, 'pass'), throwsA(isA<LoginFailure>()));
    }
    expect(authorization, isNull);
  });

  test('expired and mock tokens are refused before profile verification', () async {
    login['access_token'] = 'mock-jwt-token-test';
    await expectLater(api.signIn(email, 'pass'), throwsA(isA<LoginFailure>()));
    login['access_token'] = token;
    login['expires_at'] = '2000-01-01T00:00:00Z';
    await expectLater(api.signIn(email, 'pass'), throwsA(isA<LoginFailure>()));
    expect(authorization, isNull);
  });

  test('requires a matching active field profile', () async {
    profile['is_active'] = false;
    await expectLater(api.signIn(email, 'pass'), throwsA(isA<LoginFailure>()));
    profile['is_active'] = true;
    profile['role'] = 'AREA_ENGINEER';
    await expectLater(api.signIn(email, 'pass'), throwsA(isA<LoginFailure>()));
    profile['role'] = 'SUPER_ADMIN';
    profile['id'] = 'another-user';
    await expectLater(api.signIn(email, 'pass'), throwsA(isA<LoginFailure>()));
    profile['id'] = id;
    expect((await api.signIn(email, 'pass')).role, 'SUPER_ADMIN');
  });

  test('temporary outage preserves a valid session, revocation ends it', () async {
    final session = await api.signIn(email, 'pass');
    profileCode = 503;
    await expectLater(api.verify(session), throwsA(isA<LoginFailure>()));
    expect(session.expired, isFalse);
    profileCode = 401;
    await expectLater(api.verify(session), throwsA(isA<LoginFailure>()));
    expect(session.expired, isTrue);
  });

  test('remote plain HTTP is rejected', () {
    expect(() => AuthService(base: 'http://example.test/api/v1'),
        throwsA(isA<LoginFailure>()));
  });
}
