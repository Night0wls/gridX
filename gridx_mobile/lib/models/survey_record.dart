import '../database/survey_database.dart';

/// API §10.1 payload item for `POST /api/v1/sync/batch`.
class SurveyRecord {
  final String clientId;
  final String assetType;
  final String code;
  final double longitude;
  final double latitude;
  final double? accuracyMeters;
  final String capturedAt;
  final Map<String, Object?> properties;
  final bool photoExifVerified;
  final String notes;

  const SurveyRecord({
    required this.clientId,
    required this.assetType,
    required this.code,
    required this.longitude,
    required this.latitude,
    required this.accuracyMeters,
    required this.capturedAt,
    required this.properties,
    required this.photoExifVerified,
    required this.notes,
  });

  factory SurveyRecord.fromRow(
    Map<String, Object?> row, {
    required bool photoExifVerified,
  }) {
    final rawAccuracy = row['accuracy'];
    final double? accuracyMeters =
        rawAccuracy is num && rawAccuracy.isFinite && rawAccuracy >= 0
            ? rawAccuracy.toDouble()
            : null;

    final rawTime = (row['captured_at'] ?? row['created_at'])?.toString();
    final parsed = rawTime == null ? null : DateTime.tryParse(rawTime);
    final capturedAtUtc = (parsed ?? DateTime.now()).toUtc().toIso8601String();

    return SurveyRecord(
      clientId: row['id'] as String,
      assetType: (row['asset_type'] as String).toUpperCase(),
      code: row['asset_id'] as String,
      longitude: (row['longitude'] as num).toDouble(),
      latitude: (row['latitude'] as num).toDouble(),
      accuracyMeters: accuracyMeters,
      capturedAt: capturedAtUtc,
      properties: SurveyDatabase.propertiesOf(row),
      photoExifVerified: photoExifVerified,
      notes: (row['notes'] as String?) ?? '',
    );
  }

  Map<String, Object?> toJson() => {
        'client_id': clientId,
        'asset_type': assetType,
        'code': code,
        'longitude': longitude,
        'latitude': latitude,
        'accuracy_meters': accuracyMeters,
        'captured_at': capturedAt,
        'properties': properties,
        'photo_exif_verified': photoExifVerified,
        'notes': notes,
      };
}