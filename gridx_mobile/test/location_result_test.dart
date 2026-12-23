import 'package:flutter_test/flutter_test.dart';
import 'package:gridx_mobile/models/location_result.dart';

void main() {
  String accuracyLabel(double? meters, {String source = 'device_gps'}) {
    return LocationResult(
      latitude: 6.93,
      longitude: 79.86,
      accuracy: meters,
      source: source,
    ).accuracyLabel;
  }

  test('device GPS reports the survey target and warning boundaries', () {
    expect(accuracyLabel(0.50), contains('Meets'));
    expect(accuracyLabel(0.51), contains('Above'));
    expect(accuracyLabel(0.99), contains('Above'));
    expect(accuracyLabel(1.00), contains('Low precision'));
  });

  test('unknown and simulated accuracy do not imply measured precision', () {
    for (final value in [null, -1.0, double.nan, double.infinity]) {
      expect(accuracyLabel(value), 'Unknown');
    }
    expect(accuracyLabel(0.02, source: 'simulated_Fixed'), '±0.02 m');
    expect(accuracyLabel(0.20, source: 'mock_gps'), '±0.20 m');
    expect(accuracyLabel(null, source: 'manual_map'), 'Unknown');
  });

  test('map locations require finite coordinates within geographic bounds', () {
    expect(LocationResult.validCoordinates(-90, 180), isTrue);
    expect(LocationResult.validCoordinates(90, -180), isTrue);
    expect(LocationResult.validCoordinates(6.93, 79.86), isTrue);
    expect(LocationResult.validCoordinates(91, 0), isFalse);
    expect(LocationResult.validCoordinates(0, -181), isFalse);
    expect(LocationResult.validCoordinates(null, 0), isFalse);
    expect(LocationResult.validCoordinates(0, double.nan), isFalse);
  });
}
