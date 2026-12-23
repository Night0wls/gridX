import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';

import '../database/survey_database.dart';
import '../models/survey_record.dart';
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

class ParsedBatchResponse {
  final int created;
  final int updated;
  final int conflictsDetected;
  final int rejected;
  final Map<String, String> statusByClientId;

  const ParsedBatchResponse({
    required this.created,
    required this.updated,
    required this.conflictsDetected,
    required this.rejected,
    required this.statusByClientId,
  });
}

class SyncService {
  final AuthService _auth;
  const SyncService(this._auth);

  /// Builds the exact API §10.1 `BatchSyncRequest` payload.
  @visibleForTesting
  static Map<String, Object?> buildBatchPayload({
    required String deviceId,
    required int queuedRecords,
    required List<Map<String, Object?>> records,
    String appVersion = '1.0.0',
    DateTime? clientTimestamp,
  }) {
    return {
      'device': {
        'device_id': deviceId,
        'queued_records': queuedRecords,
        'app_version': appVersion,
      },
      'client_timestamp': (clientTimestamp ?? DateTime.now()).toUtc().toIso8601String(),
      'records': records,
    };
  }

  /// Parses an API §10.1 `BatchSyncResponse` (accepting `COMPLETED` and `PARTIAL`).
  @visibleForTesting
  static ParsedBatchResponse parseBatchResponse(Map<String, dynamic> decoded) {
    final status = decoded['status']?.toString();
    if (status != 'COMPLETED' && status != 'PARTIAL') {
      throw const SyncFailure('Server did not confirm batch sync completion.');
    }

    final results = (decoded['results'] as List<dynamic>? ?? const []);
    final statusByClientId = <String, String>{};
    for (final item in results) {
      final map = item as Map<String, dynamic>;
      final clientId = map['client_id']?.toString();
      if (clientId == null) continue;
      switch (map['result']?.toString()) {
        case 'ACCEPTED_CREATED':
        case 'ACCEPTED_UPDATED':
          statusByClientId[clientId] = 'SYNCED';
          break;
        case 'CONFLICT':
          statusByClientId[clientId] = 'CONFLICT';
          break;
        case 'REJECTED':
          statusByClientId[clientId] = 'REJECTED';
          break;
      }
    }

    return ParsedBatchResponse(
      created: (decoded['created'] as num?)?.toInt() ?? 0,
      updated: (decoded['updated'] as num?)?.toInt() ?? 0,
      conflictsDetected: (decoded['conflicts_detected'] as num?)?.toInt() ?? 0,
      rejected: (decoded['rejected'] as num?)?.toInt() ?? 0,
      statusByClientId: statusByClientId,
    );
  }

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
      records.add(
        SurveyRecord.fromRow(
          row,
          photoExifVerified: photos.isNotEmpty,
        ).toJson(),
      );
    }

    final payload = buildBatchPayload(
      deviceId: Platform.operatingSystem,
      queuedRecords: pending.length,
      records: records,
    );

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
    final parsed = parseBatchResponse(decoded);

    final updatedRows = await SurveyDatabase.instance.applySyncResults(
      pending,
      parsed.statusByClientId,
    );

    return SyncOutcome(
      markedSynced: updatedRows,
      createdCount: parsed.created,
      updatedCount: parsed.updated,
      conflictCount: parsed.conflictsDetected,
      rejectedCount: parsed.rejected,
      message:
          'Processed $updatedRows survey(s): ${parsed.created} new, ${parsed.updated} updated, ${parsed.conflictsDetected} conflict(s), ${parsed.rejected} rejected.',
    );
  }
}