import 'package:maplibre_gl/maplibre_gl.dart';

import 'location_result.dart';

/// A map marker representing a locally saved field survey record.
class SavedAsset {
  final Map<String, Object?> survey;
  final double latitude;
  final double longitude;

  const SavedAsset(this.survey, this.latitude, this.longitude);

  String get id => survey['id'] as String;
  String get assetId => survey['asset_id']?.toString() ?? 'Unknown';
  String get type => survey['asset_type']?.toString() ?? '';
  bool get isDemo => survey['sync_status'] == 'DEMO';
  LatLng get point => LatLng(latitude, longitude);

  String get typeName => switch (type) {
    'pole' => 'Spun Concrete Pole',
    'transformer' => 'Transformer',
    'meter' => 'Meter',
    _ => 'Unknown asset',
  };

  String get color => switch (type) {
    'pole' => '#1769D1',
    'transformer' => '#EA580C',
    'meter' => '#16A34A',
    _ => '#64748B',
  };

  static SavedAsset? fromRow(Map<String, Object?> row) {
    final lat = row['latitude'];
    final lon = row['longitude'];
    if (row['id'] is! String || !LocationResult.validCoordinates(lat, lon)) {
      return null;
    }
    return SavedAsset(row, (lat as num).toDouble(), (lon as num).toDouble());
  }
}