import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:material_ui/material_ui.dart';

import '../database/survey_database.dart';
import '../services/auth_service.dart';
import '../services/sync_service.dart';
import 'asset_details_screen.dart';

typedef _Row = Map<String, Object?>;

class SyncQueueScreen extends StatefulWidget {
  final bool showAll;
  final AuthService? authService;
  final FieldSession? session;

  const SyncQueueScreen({
    super.key,
    this.showAll = false,
    this.authService,
    this.session,
  });

  @override
  State<SyncQueueScreen> createState() => _SyncQueueScreenState();
}

class _SyncQueueScreenState extends State<SyncQueueScreen> {
  final _db = SurveyDatabase.instance;
  late Future<List<_Row>> _rows = _db.getSurveys();
  late String _filter = widget.showAll ? 'All' : 'Pending';
  bool _busy = false;

  bool get _hasServerAuth =>
      widget.authService != null && widget.session != null;

  bool get _canSync => localTestMode || _hasServerAuth;

  bool _eligible(_Row row) =>
      row['sync_status'] == 'PENDING' && row['location_source'] == 'device_gps';

  Future<void> _refresh() async {
    final next = _db.getSurveys();
    setState(() {
      _rows = next;
    });
    try {
      await next;
    } catch (_) {
      // FutureBuilder shows Retry.
    }
  }

  _Row _record(_Row row) {
    final accuracy = row['accuracy'] as num;
    return {
      'client_id': row['id'],
      'asset_type': (row['asset_type'] as String).toUpperCase(),
      'code': row['asset_id'],
      'latitude': row['latitude'],
      'longitude': row['longitude'],
      'accuracy_meters': accuracy >= 0 ? accuracy : null,
      'notes': [
        if ((row['notes'] as String?)?.trim().isNotEmpty ?? false)
          row['notes'],
        "Condition: ${row['condition']}",
        if ((row['asset_detail'] as String?)?.trim().isNotEmpty ?? false)
          "Detail: ${row['asset_detail']}",
      ].join(' | '),
      'photo_exif_verified': false,
    };
  }

  Future<Set<String>> _uploadLocalTest(HttpClient client, List<_Row> sent) async {
    final url = Uri.parse('http://127.0.0.1:8000/api/v1/sync/batch');
    final request = await client.postUrl(url);
    request.followRedirects = false;
    request.headers.contentType = ContentType.json;
    request.add(utf8.encode(jsonEncode({
      'surveyor_id': localSurveyorId,
      'client_timestamp': DateTime.now().toUtc().toIso8601String(),
      'records': sent.map(_record).toList(),
    })));
    final response = await request.close();
    final body = await response.transform(utf8.decoder).join();
    if (response.statusCode != 200) {
      throw HttpException('Server returned HTTP ${response.statusCode}.');
    }
    final data = jsonDecode(body);
    if (data is! Map ||
        data['status'] != 'COMPLETED' ||
        data['surveyor_id'] != localSurveyorId ||
        data['conflicts_detected'] != 0 ||
        data['saved_client_ids'] is! List) {
      throw const FormatException();
    }
    final ids = data['saved_client_ids'] as List;
    final submitted = sent.map((row) => row['id']).toSet();
    if (ids.any((id) => id is! String || !submitted.contains(id))) {
      throw const FormatException();
    }
    return ids.cast<String>().toSet();
  }

  Future<void> _sync() async {
    if (!_canSync || _busy) return;

    if (localTestMode && !_hasServerAuth && localSurveyorId.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Set GRIDX_LOCAL_SURVEYOR_ID to your original test surveyor ID.'),
        ),
      );
      return;
    }

    setState(() => _busy = true);
    HttpClient? client;
    String message;

    try {
      if (_hasServerAuth) {
        final outcome = await SyncService(widget.authService!)
            .uploadPending(widget.session!)
            .timeout(const Duration(seconds: 20));
        if (mounted && outcome.markedSynced > 0) {
          if (outcome.conflictCount > 0) {
            _filter = 'Conflict';
          } else if (outcome.rejectedCount > 0) {
            _filter = 'Rejected';
          } else {
            _filter = 'Synced';
          }
        }
        message = outcome.message;
      } else {
        client = HttpClient();
        final sent = (await _db.getSurveys()).where(_eligible).toList();
        if (sent.isEmpty) {
          message = 'No GPS surveys waiting.';
        } else {
          final ids = await _uploadLocalTest(client, sent)
              .timeout(const Duration(seconds: 20));
          final count = await _db.markConfirmed(sent, ids);
          if (mounted && count > 0) {
            _filter = count == sent.length ? 'Synced' : 'Pending';
          }
          message = 'Synced $count of ${sent.length}. Photos stay on this phone.';
        }
      }
    } on LoginFailure catch (e) {
      message = e.message;
    } on SyncFailure catch (e) {
      message = '${e.message} Surveys kept on phone.';
    } on HttpException catch (e) {
      message = '${e.message} Surveys kept on phone.';
    } on TimeoutException {
      message = 'Server timed out. Retry Sync Now.';
    } on SocketException {
      message = 'Check the USB connection, adb reverse and FastAPI.';
    } on FormatException {
      message = 'Server did not confirm the survey IDs. Please retry.';
    } catch (_) {
      message = 'Could not finish sync. Refresh and retry.';
    } finally {
      client?.close(force: true);
      if (mounted) {
        setState(() => _busy = false);
        await _refresh();
      }
    }

    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  Future<void> _open(_Row row) async {
    final focusId = await Navigator.push<String>(
      context,
      MaterialPageRoute(builder: (_) => AssetDetailsScreen(survey: row)),
    );
    if (!mounted) return;
    if (focusId != null) {
      Navigator.pop(context, focusId);
    } else {
      await _refresh();
    }
  }

  @override
  Widget build(BuildContext context) {
    final footerText = localTestMode && !_hasServerAuth
        ? 'Local test sync sends basic details only. Photos stay on this phone.'
        : _hasServerAuth
            ? 'Ready to upload GPS surveys to the GridX server. Photos stay on this phone.'
            : 'Saved on this phone. Uploads will be available when the '
              'team survey API is connected.';

    return PopScope(
      canPop: !_busy,
      child: Scaffold(
        appBar: AppBar(
          title: Text(widget.showAll ? 'My Surveys' : 'Sync Queue'),
          actions: [
            IconButton(
              onPressed: _busy ? null : _refresh,
              icon: const Icon(Icons.refresh),
              tooltip: 'Refresh',
            ),
          ],
        ),
        body: SafeArea(
          child: FutureBuilder<List<_Row>>(
            future: _rows,
            builder: (context, snapshot) {
              if (snapshot.hasError) {
                return Center(
                  child: TextButton(
                    onPressed: _refresh,
                    child: const Text('Unable to load surveys. Retry'),
                  ),
                );
              }
              if (!snapshot.hasData) {
                return const Center(child: CircularProgressIndicator());
              }
              final all = snapshot.data!;
              final pending = all.where(_eligible).length;
              final visible = all
                  .where((row) =>
                      _filter == 'All' ||
                      row['sync_status'] == _filter.toUpperCase())
                  .toList();
              return Column(children: [
                Text('$pending GPS surveys waiting'),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(children: [
                    for (final name in ['All', 'Pending', 'Synced', 'Conflict', 'Rejected', 'Demo'])
                      Padding(
                        padding: const EdgeInsets.all(4),
                        child: ChoiceChip(
                          label: Text(name),
                          selected: name == _filter,
                          onSelected: _busy
                              ? null
                              : (_) => setState(() => _filter = name),
                        ),
                      ),
                  ]),
                ),
                Expanded(
                  child: RefreshIndicator(
                    onRefresh: _refresh,
                    child: ListView.builder(
                      physics: const AlwaysScrollableScrollPhysics(),
                      itemCount: visible.isEmpty ? 1 : visible.length,
                      itemBuilder: (context, index) {
                        if (visible.isEmpty) {
                          return const Center(
                            child: Text('No surveys in this category'),
                          );
                        }
                        final row = visible[index];
                        final status = row['sync_status']?.toString() ?? '';
                        final (icon, iconColor) = switch (status) {
                          'SYNCED' => (Icons.check_circle, Colors.green),
                          'CONFLICT' => (Icons.warning_amber_rounded, Colors.orange),
                          'REJECTED' => (Icons.error_outline, Colors.red),
                          _ => (Icons.assignment_outlined, null),
                        };
                        return Card(
                          child: ListTile(
                            leading: Icon(icon, color: iconColor),
                            title: Text('${row['asset_id']}'),
                            subtitle: Text("${row['asset_type']} • ${row['sync_status']}"),
                            trailing: const Icon(Icons.chevron_right),
                            onTap: _busy ? null : () => _open(row),
                          ),
                        );
                      },
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(footerText, textAlign: TextAlign.center),
                ),
                if (_canSync && !widget.showAll)
                  Padding(
                    padding: const EdgeInsets.all(16),
                    child: SizedBox(
                      width: double.infinity,
                      height: 52,
                      child: ElevatedButton.icon(
                        onPressed: _busy || pending == 0 ? null : _sync,
                        icon: const Icon(Icons.sync),
                        label: Text(_busy ? 'Syncing...' : 'Sync Now ($pending)'),
                      ),
                    ),
                  ),
              ]);
            },
          ),
        ),
      ),
    );
  }
}