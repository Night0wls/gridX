import 'dart:convert';
import 'dart:io';

import '../database/survey_database.dart';
import 'auth_service.dart';

class SyncFailure implements Exception {
  final String message;
  const SyncFailure(this.message);
}

class SyncOutcome {
  final int markedSynced;
  final int createdCount;
  final int updatedCount;
  final int conflictCount;
  final int rejectedCount;
  final String message;

  const SyncOutcome({
    required this.markedSynced,
    required this.createdCount,
    required this.updatedCount,
    required this.conflictCount,
    required this.rejectedCount,
    required this.message,
  });
}

class SyncService {
  final AuthService _auth;
  const SyncService(this._auth);

  Future<SyncOutcome> uploadPending(FieldSession session) async {
    final allRows = await SurveyDatabase.instance.getSurveys();
    final pending = allRows
        .where(
          (row) =>
              row['sync_status'] == 'PENDING' &&
              row['location_source'] == 'device_gps',
        )
        .toList();

    if (pending.isEmpty) {
      return const SyncOutcome(
        markedSynced: 0,
        createdCount: 0,
        updatedCount: 0,
        conflictCount: 0,
        rejectedCount: 0,
        message: 'No pending GPS surveys to upload.',
      );
    }

    final records = <Map<String, Object?>>[];
    for (final row in pending) {
      final photos = await SurveyDatabase.instance.getPhotos(
        row['id'] as String,
      );
      records.add({
        'client_id': row['id'],
        'asset_type': row['asset_type'],
        'code': row['asset_id'],
        'latitude': row['latitude'],
        'longitude': row['longitude'],
        'accuracy_meters': row['accuracy'],
        'captured_at': row['captured_at'] ?? row['created_at'],
        'notes': (row['notes'] as String?) ?? '',
        'photo_exif_verified': photos.isNotEmpty,
        'properties': SurveyDatabase.propertiesOf(row),
      });
    }

    final payload = <String, Object?>{
      'records': records,
      'device_id': Platform.operatingSystem,
      'queued_records': pending.length,
      'client_timestamp': DateTime.now().toUtc().toIso8601String(),
    };

    final (statusCode, rawBody) = await _auth.authorizedRequest(
      '/sync/batch',
      session,
      method: 'POST',
      body: payload,
    );

    if (statusCode < 200 || statusCode >= 300) {
      throw SyncFailure('Sync failed (HTTP $statusCode): $rawBody');
    }

    final decoded = jsonDecode(rawBody) as Map<String, dynamic>;
    if (decoded['status'] != 'COMPLETED') {
      throw const SyncFailure('Server did not confirm batch sync completion.');
    }

    // Confirm everything accepted by the server (never mark REJECTED as synced).
    final results = (decoded['results'] as List<dynamic>? ?? const []);
    final confirmedIds = <String>{};
    for (final item in results) {
      final map = item as Map<String, dynamic>;
      final result = map['result']?.toString();
      final clientId = map['client_id']?.toString();
      if (clientId != null &&
          const {'ACCEPTED_CREATED', 'ACCEPTED_UPDATED', 'CONFLICT', 'DUPLICATE'}
              .contains(result)) {
        confirmedIds.add(clientId);
      }
    }

    final marked = await SurveyDatabase.instance.markConfirmed(
      pending,
      confirmedIds,
    );
    final created = (decoded['created_count'] as num?)?.toInt() ?? 0;
    final updated = (decoded['updated_count'] as num?)?.toInt() ?? 0;
    final conflicts = (decoded['conflicts_detected'] as num?)?.toInt() ?? 0;
    final rejected = (decoded['rejected_count'] as num?)?.toInt() ?? 0;

    return SyncOutcome(
      markedSynced: marked,
      createdCount: created,
      updatedCount: updated,
      conflictCount: conflicts,
      rejectedCount: rejected,
      message:
          'Uploaded $marked survey(s): $created new, $updated updated, $conflicts conflict(s), $rejected rejected.',
    );
  }
}