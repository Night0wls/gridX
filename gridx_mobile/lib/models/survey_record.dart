import '../database/survey_database.dart';

/// API §10.1 asset type value for poles.
const String poleAssetType = 'POLE';

/// JSON property key used by the backend for pole condition.
const String statusPropertyKey = 'status';

/// Maps mobile UI pole condition labels to API §10.1 `status` values.
/// `Not sure` and unknown labels are omitted so the server keeps its default.
const Map<String, String> poleConditionToApiStatus = {
  'Good': 'GOOD',
  'Damaged': 'DAMAGED',
};

/// Returns the API `status` for a pole condition, or `null` to omit the key.
String? mapPoleConditionToStatus(Object? condition) {
  if (condition is! String) return null;
  return poleConditionToApiStatus[condition.trim()];
}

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

    final assetType = (row['asset_type'] as String).toUpperCase();
    final properties = Map<String, Object?>.from(
      SurveyDatabase.propertiesOf(row),
    );

    // Backfill `status` for older unsynced pole surveys saved before this change.
    if (assetType == poleAssetType && !properties.containsKey(statusPropertyKey)) {
      final mappedStatus = mapPoleConditionToStatus(row['condition']);
      if (mappedStatus != null) {
        properties[statusPropertyKey] = mappedStatus;
      }
    }

    return SurveyRecord(
      clientId: row['id'] as String,
      assetType: assetType,
      code: row['asset_id'] as String,
      longitude: (row['longitude'] as num).toDouble(),
      latitude: (row['latitude'] as num).toDouble(),
      accuracyMeters: accuracyMeters,
      capturedAt: capturedAtUtc,
      properties: properties,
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