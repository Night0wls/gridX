import 'package:flutter_test/flutter_test.dart';
import 'package:gridx_mobile/models/survey_record.dart';
import 'package:gridx_mobile/services/sync_service.dart';

void main() {
  group('SyncService API §10.1 contract', () {
    test('buildBatchPayload nests telemetry under device object', () {
      final payload = SyncService.buildBatchPayload(
        deviceId: 'android',
        queuedRecords: 2,
        appVersion: '1.0.0',
        clientTimestamp: DateTime.utc(2026, 12, 23, 10, 0, 0),
        records: const [
          {'client_id': 'c-1', 'asset_type': 'POLE'},
          {'client_id': 'c-2', 'asset_type': 'METER'},
        ],
      );

      expect(payload.containsKey('device_id'), isFalse);
      expect(payload.containsKey('queued_records'), isFalse);
      expect(payload['client_timestamp'], '2026-12-23T10:00:00.000Z');
      expect((payload['records'] as List).length, 2);

      final device = payload['device'] as Map<String, Object?>;
      expect(device['device_id'], 'android');
      expect(device['queued_records'], 2);
      expect(device['app_version'], '1.0.0');
    });

    test('parseBatchResponse handles COMPLETED with §10.1 counter names', () {
      final parsed = SyncService.parseBatchResponse({
        'status': 'COMPLETED',
        'created': 1,
        'updated': 1,
        'conflicts_detected': 0,
        'rejected': 0,
        'results': [
          {'client_id': 'id-1', 'result': 'ACCEPTED_CREATED'},
          {'client_id': 'id-2', 'result': 'ACCEPTED_UPDATED'},
        ],
      });

      expect(parsed.created, 1);
      expect(parsed.updated, 1);
      expect(parsed.conflictsDetected, 0);
      expect(parsed.rejected, 0);
      expect(parsed.statusByClientId['id-1'], 'SYNCED');
      expect(parsed.statusByClientId['id-2'], 'SYNCED');
    });

    test('parseBatchResponse accepts PARTIAL and maps CONFLICT and REJECTED', () {
      final parsed = SyncService.parseBatchResponse({
        'status': 'PARTIAL',
        'created': 1,
        'updated': 0,
        'conflicts_detected': 1,
        'rejected': 1,
        'results': [
          {'client_id': 'id-1', 'result': 'ACCEPTED_CREATED'},
          {'client_id': 'id-2', 'result': 'CONFLICT'},
          {'client_id': 'id-3', 'result': 'REJECTED'},
        ],
      });

      expect(parsed.created, 1);
      expect(parsed.conflictsDetected, 1);
      expect(parsed.rejected, 1);
      expect(parsed.statusByClientId['id-1'], 'SYNCED');
      expect(parsed.statusByClientId['id-2'], 'CONFLICT');
      expect(parsed.statusByClientId['id-3'], 'REJECTED');
    });

    test('parseBatchResponse throws on unexpected status', () {
      expect(
        () => SyncService.parseBatchResponse({'status': 'FAILED'}),
        throwsA(isA<SyncFailure>()),
      );
    });

    test('sortRecordsForUpload orders POLE, TRANSFORMER, then METER', () {
      final sorted = SyncService.sortRecordsForUpload(const [
        {'client_id': 'm-1', 'asset_type': 'METER'},
        {'client_id': 't-1', 'asset_type': 'TRANSFORMER'},
        {'client_id': 'p-1', 'asset_type': 'POLE'},
        {'client_id': 'x-1', 'asset_type': 'OTHER'},
      ]);

      expect(
        sorted.map((r) => r['asset_type']).toList(),
        ['POLE', 'TRANSFORMER', 'METER', 'OTHER'],
      );
    });

    test('buildBatchPayload sorts mixed records into dependency order', () {
      final payload = SyncService.buildBatchPayload(
        deviceId: 'android',
        queuedRecords: 3,
        clientTimestamp: DateTime.utc(2026, 12, 29, 10, 0, 0),
        records: const [
          {'client_id': 'm-1', 'asset_type': 'METER'},
          {'client_id': 'p-1', 'asset_type': 'POLE'},
          {'client_id': 't-1', 'asset_type': 'TRANSFORMER'},
        ],
      );

      final ordered = payload['records'] as List<Map<String, Object?>>;
      expect(
        ordered.map((r) => r['client_id']).toList(),
        ['p-1', 't-1', 'm-1'],
      );
    });

    test('chunkRecordsForUpload sorts first and splits by batchSize', () {
      final chunks = SyncService.chunkRecordsForUpload(
        const [
          {'client_id': 'm-1', 'asset_type': 'METER'},
          {'client_id': 'p-1', 'asset_type': 'POLE'},
          {'client_id': 't-1', 'asset_type': 'TRANSFORMER'},
          {'client_id': 'p-2', 'asset_type': 'POLE'},
          {'client_id': 'm-2', 'asset_type': 'METER'},
        ],
        batchSize: 2,
      );

      expect(chunks.length, 3);
      expect(chunks[0].map((r) => r['asset_type']).toList(), ['POLE', 'POLE']);
      expect(chunks[1].map((r) => r['asset_type']).toList(), ['TRANSFORMER', 'METER']);
      expect(chunks[2].map((r) => r['asset_type']).toList(), ['METER']);
    });

    test('never uploads mock_gps or simulated_* locations', () {
      expect(
        isUploadableSurveyRow({'sync_status': 'PENDING', 'location_source': 'mock_gps'}),
        isFalse,
      );
      expect(
        isUploadableSurveyRow({'sync_status': 'PENDING', 'location_source': 'simulated_gps'}),
        isFalse,
      );
      expect(
        isUploadableSurveyRow({'sync_status': 'PENDING', 'location_source': 'simulated_route'}),
        isFalse,
      );
      expect(
        isUploadableSurveyRow({'sync_status': 'PENDING', 'location_source': 'device_gps'}),
        isTrue,
      );
      expect(
        isUploadableSurveyRow({'sync_status': 'PENDING', 'location_source': 'map_picked'}),
        isTrue,
      );
    });

    test('marks map_picked records in notes without duplicating the tag', () {
      final baseRow = <String, Object?>{
        'id': 'rec-1',
        'asset_type': 'pole',
        'asset_id': 'P-901',
        'latitude': 6.79724,
        'longitude': 79.90014,
        'accuracy': 1.5,
        'created_at': '2026-12-30T10:00:00Z',
        'location_source': 'map_picked',
        'condition': 'Good',
        'properties_json': '{"feeder_code":"11kV-F04"}',
        'notes': 'Near bus stop',
      };

      final tagged = SurveyRecord.fromRow(baseRow, photoExifVerified: true);
      expect(tagged.notes, 'Near bus stop $mapPickedNoteTag');

      final alreadyTagged = SurveyRecord.fromRow(
        {...baseRow, 'notes': tagged.notes},
        photoExifVerified: true,
      );
      expect(alreadyTagged.notes, tagged.notes);

      final gpsRecord = SurveyRecord.fromRow(
        {...baseRow, 'location_source': 'device_gps'},
        photoExifVerified: true,
      );
      expect(gpsRecord.notes, 'Near bus stop');
    });
  });
}