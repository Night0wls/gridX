class LocationResult {
  final double latitude;
  final double longitude;
  final double? accuracy;
  final String source;

  const LocationResult({
    required this.latitude,
    required this.longitude,
    required this.accuracy,
    required this.source,
  });

  String get sourceLabel => switch (source) {
    'device_gps' => 'Device GPS',
    'mock_gps' => 'Mock GPS',
    'simulated_Fixed' => 'RTK Fixed (Simulated)',
    'simulated_Float' => 'RTK Float (Simulated)',
    'manual_map' => 'Manual map selection',
    _ => 'Unknown source',
  };

  static bool validCoordinates(Object? latitude, Object? longitude) =>
      latitude is num &&
      longitude is num &&
      latitude.isFinite &&
      longitude.isFinite &&
      latitude >= -90 &&
      latitude <= 90 &&
      longitude >= -180 &&
      longitude <= 180;

  static LocationResult? fromSurvey(Map<String, Object?> survey) {
    final lat = survey['latitude'];
    final lon = survey['longitude'];
    if (!validCoordinates(lat, lon)) return null;
    final accuracy = survey['accuracy'];
    return LocationResult(
      latitude: (lat as num).toDouble(),
      longitude: (lon as num).toDouble(),
      accuracy: accuracy is num && accuracy.isFinite && accuracy >= 0
          ? accuracy.toDouble()
          : null,
      source: survey['location_source']?.toString() ?? '',
    );
  }

  String get accuracyLabel {
    final meters = accuracy;
    if (meters == null || !meters.isFinite || meters < 0) return 'Unknown';
    final estimate = '±${meters.toStringAsFixed(2)} m';
    if (source != 'device_gps') return estimate;
    if (meters <= 0.5) return '$estimate · Meets 0.5 m target';
    if (meters >= 1.0) return '$estimate · Low precision (target 0.5 m)';
    return '$estimate · Above 0.5 m target';
  }
}
