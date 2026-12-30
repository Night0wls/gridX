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
  final List<String> rejectionMessages;

  const ParsedBatchResponse({
    required this.created,
    required this.updated,
    required this.conflictsDetected,
    required this.rejected,
    required this.statusByClientId,
    this.rejectionMessages = const [],
  });
}

/// Upload dependency order: poles must exist before transformers, and
/// transformers must exist before meters.
const Map<String, int> assetUploadOrder = {
  'POLE': 0,
  'TRANSFORMER': 1,
  'METER': 2,
};

/// Fallback rank for any unrecognized asset type so known dependencies go first.
const int unknownAssetUploadRank = 99;

/// Maximum records sent per HTTP batch so responses stay well under the 64 KB
/// response limit on the phone.
const int syncBatchSize = 25;

class SyncService {
  final AuthService _auth;
  const SyncService(this._auth);

  /// Returns a new list ordered POLE -> TRANSFORMER -> METER so parent assets
  /// are created before child assets reference them during a batch sync.
  @visibleForTesting
  static List<Map<String, Object?>> sortRecordsForUpload(
    List<Map<String, Object?>> records,
  ) {
    final sorted = List<Map<String, Object?>>.from(records);
    sorted.sort((a, b) {
      final aType = (a['asset_type']?.toString() ?? '').toUpperCase();
      final bType = (b['asset_type']?.toString() ?? '').toUpperCase();
      final aRank = assetUploadOrder[aType] ?? unknownAssetUploadRank;
      final bRank = assetUploadOrder[bType] ?? unknownAssetUploadRank;
      return aRank.compareTo(bRank);
    });
    return sorted;
  }

  /// Sorts records by dependency order and splits them into small batches so
  /// each server response stays well under the 64 KB phone limit.
  @visibleForTesting
  static List<List<Map<String, Object?>>> chunkRecordsForUpload(
    List<Map<String, Object?>> records, {
    int batchSize = syncBatchSize,
  }) {
    if (batchSize <= 0) {
      throw ArgumentError.value(batchSize, 'batchSize', 'Must be positive.');
    }
    final ordered = sortRecordsForUpload(records);
    final chunks = <List<Map<String, Object?>>>[];
    for (var i = 0; i < ordered.length; i += batchSize) {
      final end = (i + batchSize < ordered.length) ? i + batchSize : ordered.length;
      chunks.add(ordered.sublist(i, end));
    }
    return chunks;
  }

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
      'records': sortRecordsForUpload(records),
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
    final rejectionMessages = <String>[];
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
          final msg = map['message']?.toString().trim();
          if (msg != null && msg.isNotEmpty) {
            rejectionMessages.add('${map['asset_code'] ?? clientId}: $msg');
          }
          break;
      }
    }

    return ParsedBatchResponse(
      created: (decoded['created'] as num?)?.toInt() ?? 0,
      updated: (decoded['updated'] as num?)?.toInt() ?? 0,
      conflictsDetected: (decoded['conflicts_detected'] as num?)?.toInt() ?? 0,
      rejected: (decoded['rejected'] as num?)?.toInt() ?? 0,
      statusByClientId: statusByClientId,
      rejectionMessages: rejectionMessages,
    );
  }

  Future<SyncOutcome> uploadPending(FieldSession session) async {
    final allRows = await SurveyDatabase.instance.getSurveys();
    // Upload all PENDING surveys (including map-picked/test locations).
    final pending = allRows
        .where((row) => row['sync_status'] == 'PENDING')
        .toList();

    if (pending.isEmpty) {
      return const SyncOutcome(
        markedSynced: 0,
        createdCount: 0,
        updatedCount: 0,
        conflictCount: 0,
        rejectedCount: 0,
        message: 'No pending surveys to upload.',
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

    final chunks = chunkRecordsForUpload(records);
    final pendingById = {for (final row in pending) row['id'] as String: row};
    var remaining = pending.length;
    var totalUpdatedRows = 0;
    var totalCreated = 0;
    var totalUpdated = 0;
    var totalConflicts = 0;
    var totalRejected = 0;
    final allRejectionMessages = <String>[];

    for (final chunk in chunks) {
      final payload = buildBatchPayload(
        deviceId: Platform.operatingSystem,
        queuedRecords: remaining,
        records: chunk,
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

      final chunkRows = chunk
          .map((record) => pendingById[record['client_id']])
          .whereType<Map<String, Object?>>()
          .toList();

      totalUpdatedRows += await SurveyDatabase.instance.applySyncResults(
        chunkRows,
        parsed.statusByClientId,
      );
      totalCreated += parsed.created;
      totalUpdated += parsed.updated;
      totalConflicts += parsed.conflictsDetected;
      totalRejected += parsed.rejected;
      allRejectionMessages.addAll(parsed.rejectionMessages);
      remaining -= chunk.length;
    }

    final summary =
        'Processed $totalUpdatedRows survey(s): $totalCreated new, $totalUpdated updated, $totalConflicts conflict(s), $totalRejected rejected.';
    return SyncOutcome(
      markedSynced: totalUpdatedRows,
      createdCount: totalCreated,
      updatedCount: totalUpdated,
      conflictCount: totalConflicts,
      rejectedCount: totalRejected,
      message: allRejectionMessages.isEmpty
          ? summary
          : '$summary Reason: ${allRejectionMessages.first}',
    );
  }
}