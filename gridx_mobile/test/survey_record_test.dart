import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:gridx_mobile/models/survey_record.dart';

void main() {
  const expectedKeys = {
    'client_id',
    'asset_type',
    'code',
    'longitude',
    'latitude',
    'accuracy_meters',
    'captured_at',
    'properties',
    'photo_exif_verified',
    'notes',
  };

  group('mapPoleConditionToStatus', () {
    test('maps Good -> GOOD, Damaged -> DAMAGED, Not sure -> null', () {
      expect(mapPoleConditionToStatus('Good'), 'GOOD');
      expect(mapPoleConditionToStatus('Damaged'), 'DAMAGED');
      expect(mapPoleConditionToStatus('Not sure'), isNull);
      expect(mapPoleConditionToStatus(null), isNull);
    });
  });

  group('SurveyRecord.toJson() — API §10.1 contract', () {
    test('serializes POLE record with exact keys and uppercase asset_type', () {
      final record = SurveyRecord.fromRow({
        'id': '11111111-1111-4111-8111-111111111111',
        'asset_type': 'pole',
        'asset_id': 'P-106',
        'longitude': 79.9013,
        'latitude': 6.7984,
        'accuracy': 0.8,
        'condition': 'Good',
        'captured_at': '2026-12-22T08:00:00Z',
        'properties_json': jsonEncode({
          'feeder_code': '11kV-F04',
          'pole_type': 'SPUN_CONCRETE',
          'height_meters': 10.0,
          'status': 'GOOD',
        }),
        'notes': 'Clear line of sight',
      }, photoExifVerified: true);

      final json = record.toJson();
      expect(json.keys.toSet(), expectedKeys);
      expect(json['asset_type'], 'POLE');
      expect(json['code'], 'P-106');
      expect(json['accuracy_meters'], 0.8);
      expect(json['captured_at'], endsWith('Z'));
      expect(json['photo_exif_verified'], isTrue);
      final props = json['properties'] as Map;
      expect(props['feeder_code'], '11kV-F04');
      expect(props['status'], 'GOOD');
    });

    test('serializes POLE with Damaged condition as DAMAGED', () {
      final record = SurveyRecord.fromRow({
        'id': '11111111-1111-4111-8111-111111111112',
        'asset_type': 'pole',
        'asset_id': 'P-107',
        'longitude': 79.9014,
        'latitude': 6.7985,
        'accuracy': 0.6,
        'condition': 'Damaged',
        'captured_at': '2026-12-22T08:05:00Z',
        'properties_json': jsonEncode({
          'feeder_code': '11kV-F04',
          'pole_type': 'SPUN_CONCRETE',
          'status': 'DAMAGED',
        }),
        'notes': 'Cracked base',
      }, photoExifVerified: true);

      expect((record.toJson()['properties'] as Map)['status'], 'DAMAGED');
    });

    test('omits status for POLE with Not sure condition', () {
      final record = SurveyRecord.fromRow({
        'id': '11111111-1111-4111-8111-111111111113',
        'asset_type': 'pole',
        'asset_id': 'P-108',
        'longitude': 79.9015,
        'latitude': 6.7986,
        'accuracy': 0.9,
        'condition': 'Not sure',
        'captured_at': '2026-12-22T08:10:00Z',
        'properties_json': jsonEncode({
          'feeder_code': '11kV-F04',
          'pole_type': 'SPUN_CONCRETE',
        }),
        'notes': '',
      }, photoExifVerified: false);

      expect((record.toJson()['properties'] as Map).containsKey('status'), isFalse);
    });

    test('backfills status for an older unsynced pole survey without status in properties_json', () {
      final record = SurveyRecord.fromRow({
        'id': '11111111-1111-4111-8111-111111111114',
        'asset_type': 'pole',
        'asset_id': 'P-109',
        'longitude': 79.9016,
        'latitude': 6.7987,
        'accuracy': 0.7,
        'condition': 'Damaged',
        'captured_at': '2026-12-20T08:10:00Z',
        'properties_json': jsonEncode({
          'feeder_code': '11kV-F04',
          'pole_type': 'SPUN_CONCRETE',
        }),
        'notes': 'Saved before status mapping existed',
      }, photoExifVerified: true);

      expect((record.toJson()['properties'] as Map)['status'], 'DAMAGED');
    });

    test('serializes TRANSFORMER record without status even when condition is Damaged', () {
      final record = SurveyRecord.fromRow({
        'id': '22222222-2222-4222-8222-222222222222',
        'asset_type': 'transformer',
        'asset_id': 'TR-04',
        'longitude': 79.9005,
        'latitude': 6.7975,
        'accuracy': -1.0, // internal unknown sentinel
        'condition': 'Damaged',
        'captured_at': '2026-12-22T13:30:00+05:30',
        'properties_json': jsonEncode({
          'pole_code': 'P-102',
          'rated_kva': 250.0,
        }),
        'notes': null,
      }, photoExifVerified: false);

      final json = record.toJson();
      expect(json.keys.toSet(), expectedKeys);
      expect(json['asset_type'], 'TRANSFORMER');
      expect(json['accuracy_meters'], isNull);
      expect(json['captured_at'], '2026-12-22T08:00:00.000Z');
      expect(json['notes'], '');
      final props = json['properties'] as Map;
      expect(props['pole_code'], 'P-102');
      expect(props['rated_kva'], 250.0);
      expect(props.containsKey('status'), isFalse);
    });

    test('serializes METER record with required consumer properties and no status', () {
      final record = SurveyRecord.fromRow({
        'id': '33333333-3333-4333-8333-333333333333',
        'asset_type': 'meter',
        'asset_id': 'MTR-904',
        'longitude': 79.9007,
        'latitude': 6.7978,
        'accuracy': 1.5,
        'condition': 'Good',
        'created_at': '2026-12-22T09:15:00Z',
        'properties_json': jsonEncode({
          'transformer_code': 'TR-04',
          'account_no': 'ACC-10099',
          'customer_name': 'Nimal Perera',
          'contract_demand_kva': 5.0,
        }),
        'notes': 'Domestic supply',
      }, photoExifVerified: true);

      final json = record.toJson();
      expect(json.keys.toSet(), expectedKeys);
      expect(json['asset_type'], 'METER');
      final props = json['properties'] as Map;
      expect(props['transformer_code'], 'TR-04');
      expect(props['account_no'], 'ACC-10099');
      expect(props['customer_name'], 'Nimal Perera');
      expect(props['contract_demand_kva'], 5.0);
      expect(props.containsKey('status'), isFalse);
    });
  });
}