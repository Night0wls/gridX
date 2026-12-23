import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../database/survey_database.dart';
import '../services/auth_service.dart';
import 'home_screen.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> with WidgetsBindingObserver {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  Timer? _expiry;
  FieldSession? _session;
  AuthService? _api;
  bool _busy = false;
  bool _hidden = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _expiry?.cancel();
    _session?.signOut();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && _session != null) {
      unawaited(_checkAccount());
    }
  }

  Future<void> _checkAccount() async {
    final session = _session;
    if (session == null) return;
    try {
      await _api!.verify(session);
    } on LoginFailure {
      // Losing connectivity alone doesn't invalidate an unexpired session.
    }
    if (mounted && identical(session, _session) && session.expired) {
      _signOut(expired: true);
    }
  }

  void _signOut({bool expired = false}) {
    if (!mounted || _session == null) return;
    _expiry?.cancel();
    _session!.signOut();
    Navigator.of(context).popUntil((route) => route.isFirst);
    ScaffoldMessenger.of(context).clearSnackBars();
    FocusScope.of(context).unfocus();
    _password.clear();
    _email.clear();
    setState(() {
      _session = null;
      _api = null;
      _hidden = true;
      _error = expired ? 'Session ended. Sign in to reopen your saved surveys.' : null;
    });
  }

  Future<void> _login() async {
    if (_busy || !_form.currentState!.validate()) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final api = AuthService();
      final session = await api.signIn(_email.text, _password.text);
      if (!mounted) {
        session.signOut();
        return;
      }
      SurveyDatabase.useAccount(api.server, session.id);
      _api = api;
      _session = session;
      _expiry = Timer(session.expiresAt.difference(DateTime.now().toUtc()), () {
        if (mounted && identical(_session, session)) _signOut(expired: true);
      });
    } on LoginFailure catch (error) {
      _error = error.message;
    } catch (_) {
      _error = 'Sign-in failed. Check your API configuration.';
    } finally {
      if (mounted) {
        _password.clear();
        setState(() => _busy = false);
      }
    }
  }

  Future<void> _account() async {
    final session = _session;
    final logout = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(session?.username ?? 'Local test mode'),
        content: SingleChildScrollView(
          child: session == null
              ? const Text('Original phone surveys only. Restart without '
                  'GRIDX_LOCAL_TEST to use a verified account.')
              : Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(session.email),
                    Text(session.role.replaceAll('_', ' ')),
                    if (session.assignedArea != null) Text(session.assignedArea!),
                    const SizedBox(height: 12),
                    const Text('Surveyor ID'),
                    SelectableText(session.id),
                    const SizedBox(height: 12),
                    Text('Session ends ${session.expiresAt.toLocal().toString().split(".").first}'),
                    const SizedBox(height: 8),
                    const Text('Saved surveys stay on this phone after sign-out.'),
                  ],
                ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialog, false),
              child: const Text('Close')),
          if (session != null)
            FilledButton(onPressed: () => Navigator.pop(dialog, true),
                child: const Text('Sign out')),
        ],
      ),
    );
    if (mounted && logout == true && identical(_session, session)) _signOut();
  }

  @override
  Widget build(BuildContext context) {
    if (localTestMode || _session != null) {
      return HomeScreen(
        onAccount: _account,
        authService: _api,
        session: _session,
      );
    }
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Form(
                key: _form,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Image.asset('assets/images/gridx_logo.png', height: 95),
                    const SizedBox(height: 28),
                    const Text('Welcome to GridX',
                      textAlign: TextAlign.center,
                      style: TextStyle(fontSize: 27, fontWeight: FontWeight.bold,
                          color: Color(0xFF17324D))),
                    const SizedBox(height: 8),
                    const Text('Power Grid Field Survey', textAlign: TextAlign.center),
                    const SizedBox(height: 32),
                    TextFormField(
                      enabled: !_busy,
                      controller: _email,
                      keyboardType: TextInputType.emailAddress,
                      autocorrect: false,
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Email',
                        prefixIcon: Icon(Icons.email_outlined),
                      ),
                      validator: (v) => RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')
                          .hasMatch(v?.trim() ?? '') ? null : 'Enter your email address',
                    ),
                    const SizedBox(height: 20),
                    TextFormField(
                      enabled: !_busy,
                      controller: _password,
                      obscureText: _hidden,
                      enableSuggestions: false,
                      autocorrect: false,
                      onFieldSubmitted: (_) => _login(),
                      decoration: InputDecoration(
                        labelText: 'Password',
                        prefixIcon: const Icon(Icons.lock_outline),
                        suffixIcon: IconButton(
                          tooltip: _hidden ? 'Show password' : 'Hide password',
                          onPressed: () => setState(() => _hidden = !_hidden),
                          icon: Icon(_hidden ? Icons.visibility : Icons.visibility_off),
                        ),
                      ),
                      validator: (v) => v == null || v.isEmpty ? 'Enter your password' : null,
                    ),
                    if (_error != null) ...[
                      const SizedBox(height: 12),
                      Semantics(liveRegion: true, child: Text(_error!,
                          style: TextStyle(color: Theme.of(context).colorScheme.error))),
                    ],
                    const SizedBox(height: 24),
                    SizedBox(
                      height: 54,
                      child: FilledButton(
                        onPressed: _busy ? null : _login,
                        child: _busy
                            ? const SizedBox.square(dimension: 22,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2, color: Colors.white))
                            : const Text('Log In'),
                      ),
                    ),
                    const SizedBox(height: 18),
                    const Text('Sign in online. Save surveys offline during your session.',
                      textAlign: TextAlign.center),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}