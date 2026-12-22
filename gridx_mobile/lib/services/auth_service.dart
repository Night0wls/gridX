import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

const localTestMode = kDebugMode && bool.fromEnvironment('GRIDX_LOCAL_TEST');
const localSurveyorId = String.fromEnvironment('GRIDX_LOCAL_SURVEYOR_ID');

class LoginFailure implements Exception {
  final String message;
  const LoginFailure(this.message);
}

class FieldSession {
  final String id;
  final String username;
  final String role;
  final String email;
  final String? assignedArea;
  final DateTime expiresAt;
  String? _token;

  FieldSession._(this.id, this.username, this.role, this.email,
      this.assignedArea, this.expiresAt, this._token);

  bool get expired =>
      _token == null || !expiresAt.isAfter(DateTime.now().toUtc());

  void signOut() {
    _token = null;
    unawaited(AuthService.clearStoredToken());
  }
}

class AuthService {
  static const _storage = FlutterSecureStorage();
  static const _tokenKey = 'gridx_jwt_access_token';

  static Future<String?> readStoredToken() => _storage.read(key: _tokenKey);

  static Future<void> clearStoredToken() async {
    try {
      await _storage.delete(key: _tokenKey);
    } catch (_) {
      // Ignore storage errors on platforms/tests without secure storage channel.
    }
  }
  static const _base = String.fromEnvironment(
    'GRIDX_API_BASE',
    defaultValue: 'http://127.0.0.1:8000/api/v1',
  );

  final Uri _api;
  AuthService({String base = _base})
      : _api = Uri.parse(base.replaceFirst(RegExp(r'/+$'), '')) {
    final loopback = _api.host == '127.0.0.1' ||
        _api.host == 'localhost' ||
        _api.host == '10.0.2.2';
    if (_api.host.isEmpty ||
        _api.userInfo.isNotEmpty ||
        _api.hasQuery ||
        _api.hasFragment ||
        (_api.scheme != 'https' &&
            !(kDebugMode && loopback && _api.scheme == 'http'))) {
      throw const LoginFailure('Set GRIDX_API_BASE to the HTTPS API URL.');
    }
  }

  String get server => _api.toString();

  static const _missingApi = LoginFailure(
    'This server does not offer verified login. Use the database backend '
    'with /auth/login and /auth/me, or start local test mode.',
  );

  Future<(int, String)> _request(
    String path, {
    String? method,
    Map<String, Object?>? body,
    String? token,
  }) async {
    final client = HttpClient()..connectionTimeout = const Duration(seconds: 6);
    if (_api.host == '127.0.0.1' || _api.host == 'localhost') {
      client.findProxy = (_) => 'DIRECT';
    }
    Future<(int, String)> send() async {
      final url = Uri.parse('$_api$path');
      final req = await client.openUrl(method ?? (body == null ? 'GET' : 'POST'), url);
      req.followRedirects = false;
      req.headers.set(HttpHeaders.acceptHeader, 'application/json');
      if (token != null) {
        req.headers.set(HttpHeaders.authorizationHeader, 'Bearer $token');
      }
      if (body != null) {
        req.headers.contentType = ContentType.json;
        req.add(utf8.encode(jsonEncode(body)));
      }
      final res = await req.close();
      final bytes = BytesBuilder(copy: false);
      await for (final chunk in res) {
        if (bytes.length + chunk.length > 65536) {
          throw const LoginFailure('Unexpected response from the API.');
        }
        bytes.add(chunk);
      }
      return (res.statusCode, utf8.decode(bytes.takeBytes()));
    }

    try {
      return await send().timeout(const Duration(seconds: 12));
    } on TimeoutException {
      throw const LoginFailure('The server timed out. Try again.');
    } on IOException {
      throw const LoginFailure('Cannot reach GridX. Check the API and USB connection.');
    } on FormatException {
      throw const LoginFailure('Invalid data from the login server.');
    } finally {
      client.close(force: true);
    }
  }

  Map<String, dynamic> _json((int, String) response) {
    final (status, body) = response;
    if (status == 404 || status == 405) throw _missingApi;
    if (status == 401) throw const LoginFailure('Sign in again with your email and password.');
    if (status == 403) throw const LoginFailure('This account is disabled or access was denied.');
    if (status == 429) throw const LoginFailure('Too many attempts. Please wait and retry.');
    if (status != 200) throw LoginFailure('GridX returned HTTP $status.');
    try {
      final data = jsonDecode(body);
      if (data is Map<String, dynamic>) return data;
    } on FormatException {
      throw const LoginFailure('Invalid data from the login server.');
    }
    throw const LoginFailure('Invalid sign-in response.');
  }

  Future<FieldSession> signIn(String email, String password) async {
    // The earlier mock API has no /me. Don't send it any credentials.
    final preflight = await _request('/auth/me');
    if (preflight.$1 != 401) {
      if (preflight.$1 >= 500) throw LoginFailure('GridX returned HTTP ${preflight.$1}.');
      throw _missingApi;
    }
    final response = await _request('/auth/login', body: {
      'email': email.trim().toLowerCase(),
      'password': password,
    });
    if (response.$1 == 401) throw const LoginFailure('Incorrect email or password.');
    final data = _json(response);
    final token = data['access_token'];
    final id = data['user_id'];
    final expiry = DateTime.tryParse(data['expires_at']?.toString() ?? '');
    if (data['token_type'] != 'bearer' ||
        token is! String ||
        !RegExp(r'^[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$').hasMatch(token) ||
        id is! String ||
        !RegExp(r'^[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$').hasMatch(id) ||
        expiry == null || !expiry.isUtc || !expiry.isAfter(DateTime.now().toUtc())) {
      throw const LoginFailure('The server returned an invalid or expired session.');
    }
    // Only the authenticated profile authorizes access. Never trust JWT text alone.
    final profile = _json(await _request('/auth/me', token: token));
    final role = profile['role'];
    final username = profile['username'];
    final address = profile['email'];
    if (profile['id'] != id || profile['is_active'] != true ||
        username is! String || username.trim().isEmpty ||
        address is! String || address.trim().toLowerCase() != email.trim().toLowerCase()) {
      throw const LoginFailure('Could not verify your GridX profile.');
    }
    if (role is! String || (role != 'FIELD_SURVEYOR' && role != 'SUPER_ADMIN')) {
      throw const LoginFailure('A field surveyor or administrator account is required.');
    }
    if (!expiry.isAfter(DateTime.now().toUtc())) {
      throw const LoginFailure('Your session expired. Please sign in again.');
    }
    try {
      await _storage.write(key: _tokenKey, value: token);
    } catch (_) {
      // Keep in-memory session active if secure storage channel is unavailable.
    }
    return FieldSession._(id, username, role, address,
        profile['assigned_area']?.toString(), expiry, token);
  }

  Future<void> verify(FieldSession session) async {
    if (session.expired) throw const LoginFailure('Session expired.');
    final response = await _request('/auth/me', token: session._token);
    if (response.$1 == 401 || response.$1 == 403) session.signOut();
    final profile = _json(response);
    if (profile['id'] != session.id || profile['is_active'] != true ||
        profile['role'] != session.role) {
      session.signOut();
      throw const LoginFailure('Account access changed. Please sign in again.');
    }
  }

  Future<(int, String)> authorizedRequest(
    String path,
    FieldSession session, {
    String method = 'GET',
    Map<String, Object?>? body,
  }) async {
    if (session.expired) {
      session.signOut();
      throw const LoginFailure('Your session has expired. Sign in again.');
    }
    final response = await _request(
      path,
      method: method,
      body: body,
      token: session._token,
    );
    if (response.$1 == 401 || response.$1 == 403) {
      session.signOut();
      throw const LoginFailure('Session rejected by server. Sign in again.');
    }
    return response;
  }
}