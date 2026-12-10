import 'package:material_ui/material_ui.dart';
import 'package:maplibre_gl/maplibre_gl.dart';
import 'package:geolocator/geolocator.dart';

import '../theme/app_theme.dart';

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

  String get accuracyLabel => accuracy == null || accuracy! < 0
      ? 'Unknown'
      : '±${accuracy!.toStringAsFixed(2)} m';
}

class GnssPickerScreen extends StatefulWidget {
  final double? initialLatitude;
  final double? initialLongitude;
  final double? initialAccuracy;
  final String? initialSource;

  const GnssPickerScreen({
    super.key,
    this.initialLatitude,
    this.initialLongitude,
    this.initialAccuracy,
    this.initialSource,
  });

  @override
  State<GnssPickerScreen> createState() => _GnssPickerScreenState();
}

class _GnssPickerScreenState extends State<GnssPickerScreen> {
  static const _defaultPoint = LatLng(6.9271, 79.8612);
  MapLibreMapController? _mapController;
  LocationResult? _selection;
  bool _mapReady = false;
  bool _busy = false;

  // Serialize marker updates to avoid overlapping native map operations.
  Future<void> _markerUpdates = Future<void>.value();

  @override
  void initState() {
    super.initState();
    final lat = widget.initialLatitude;
    final lon = widget.initialLongitude;
    final accuracy = widget.initialAccuracy;
    if (lat != null && lon != null) {
      _selection = LocationResult(
        latitude: lat,
        longitude: lon,
        accuracy: accuracy != null && accuracy >= 0 ? accuracy : null,
        source: widget.initialSource ?? 'manual_map',
      );
    }
  }

  void _message(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  Future<void> _renderSelection({bool recenter = false}) {
    _markerUpdates = _markerUpdates.then((_) async {
      final controller = _mapController;
      final selection = _selection;
      if (!mounted || !_mapReady || controller == null) return;

      try {
        await controller.clearCircles();
        if (!mounted || selection == null) return;
        final point = LatLng(selection.latitude, selection.longitude);
        await controller.addCircle(
          CircleOptions(
            geometry: point,
            circleRadius: 11,
            circleColor: '#1769D1',
            circleStrokeColor: '#FFFFFF',
            circleStrokeWidth: 3,
          ),
        );
        if (mounted && recenter) {
          await controller.moveCamera(CameraUpdate.newLatLngZoom(point, 18));
        }
      } catch (_) {
        _message('Unable to update the map marker.');
      }
    });
    return _markerUpdates;
  }

  Future<void> _onStyleLoaded() async {
    if (!mounted) return;
    setState(() => _mapReady = true);
    await _renderSelection(recenter: true);
  }

  Future<void> _selectManualLocation(LatLng point) async {
    if (_busy || !_mapReady) return;
    setState(() {
      _busy = true;
      _selection = LocationResult(
        latitude: point.latitude,
        longitude: point.longitude,
        accuracy: null,
        source: 'manual_map',
      );
    });
    try {
      await _renderSelection();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _captureGPS() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        _message('Please enable location services.');
        return;
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        _message('Allow location access in your phone settings.');
        return;
      }
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 20),
        ),
      );
      if (!mounted) return;
      setState(() {
        _selection = LocationResult(
          latitude: position.latitude,
          longitude: position.longitude,
          accuracy: position.accuracy >= 0 ? position.accuracy : null,
          source: position.isMocked ? 'mock_gps' : 'device_gps',
        );
      });
      await _renderSelection(recenter: true);
    } catch (_) {
      _message('Unable to capture GPS. Please try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _simulateRTK() async {
    if (_busy) return;
    final result = await showDialog<String>(
      context: context,
      builder: (context) => SimpleDialog(
        title: const Text('Simulate RTK GNSS'),
        children: [
          const Padding(
            padding: EdgeInsets.fromLTRB(24, 0, 24, 12),
            child: Text('Demonstration only. Not a measured RTK fix.'),
          ),
          SimpleDialogOption(
            onPressed: () => Navigator.pop(context, 'Fixed'),
            child: const Text('RTK Fixed — 0.02 m'),
          ),
          SimpleDialogOption(
            onPressed: () => Navigator.pop(context, 'Float'),
            child: const Text('RTK Float — 0.50 m'),
          ),
          SimpleDialogOption(
            onPressed: () => Navigator.pop(context, 'No Signal'),
            child: const Text('No Signal'),
          ),
        ],
      ),
    );
    if (!mounted || result == null) return;
    setState(() {
      _busy = true;
      _selection = result == 'No Signal'
          ? null
          : LocationResult(
        latitude: _defaultPoint.latitude,
        longitude: _defaultPoint.longitude,
        accuracy: result == 'Fixed' ? 0.02 : 0.50,
        source: 'simulated_$result',
      );
    });
    try {
      await _renderSelection(recenter: true);
      if (result == 'No Signal') {
        _message('Simulated GNSS signal unavailable.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _confirmLocation() {
    final selection = _selection;
    if (selection == null || _busy) return;
    Navigator.pop(context, selection);
  }

  @override
  Widget build(BuildContext context) {
    final selection = _selection;
    return Scaffold(
      appBar: AppBar(title: const Text('Confirm Asset Location')),
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) => Column(
            children: [
              Container(
                width: double.infinity,
                color: const Color(0xFFEAF2FC),
                padding: const EdgeInsets.all(12),
                child: const Text(
                  'Capture GPS or tap the map to select the asset location.',
                  style: TextStyle(color: AppTheme.primary),
                ),
              ),
              Expanded(
                child: Stack(
                  children: [
                    MapLibreMap(
                      styleString: 'https://tiles.openfreemap.org/styles/liberty',
                      initialCameraPosition: CameraPosition(
                        target: LatLng(
                          widget.initialLatitude ?? _defaultPoint.latitude,
                          widget.initialLongitude ?? _defaultPoint.longitude,
                        ),
                        zoom: 16,
                      ),
                      onMapCreated: (controller) => _mapController = controller,
                      onStyleLoadedCallback: _onStyleLoaded,
                      onMapClick: (_, point) => _selectManualLocation(point),
                    ),
                    if (!_mapReady)
                      const Positioned(
                        top: 12,
                        left: 12,
                        right: 12,
                        child: Card(
                          child: Padding(
                            padding: EdgeInsets.all(12),
                            child: Text(
                              'Map loading. If unavailable, you can still capture GPS.',
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              ConstrainedBox(
                constraints: BoxConstraints(maxHeight: constraints.maxHeight * 0.55),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Text(
                        'Selected Coordinates',
                        style: TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 16,
                          color: AppTheme.navy,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Card(
                        color: const Color(0xFFF5F8FC),
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              if (selection == null)
                                const Text('No location selected')
                              else ...[
                                Text('Latitude: ${selection.latitude.toStringAsFixed(7)}'),
                                Text('Longitude: ${selection.longitude.toStringAsFixed(7)}'),
                                Text('Accuracy: ${selection.accuracyLabel}'),
                                const SizedBox(height: 8),
                                Text(
                                  selection.sourceLabel,
                                  style: TextStyle(
                                    fontWeight: FontWeight.bold,
                                    color: selection.source == 'device_gps'
                                        ? Colors.green.shade800
                                        : Colors.orange.shade900,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 8),
                      OutlinedButton.icon(
                        onPressed: _busy ? null : _captureGPS,
                        icon: const Icon(Icons.my_location),
                        label: const Text('Capture GPS'),
                      ),
                      OutlinedButton.icon(
                        onPressed: _busy ? null : _simulateRTK,
                        icon: const Icon(Icons.satellite_alt),
                        label: const Text('Simulate RTK GNSS'),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
      bottomNavigationBar: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: SizedBox(
            height: 54,
            child: ElevatedButton.icon(
              onPressed: selection == null || _busy ? null : _confirmLocation,
              style: ElevatedButton.styleFrom(
                backgroundColor: AppTheme.primary,
                foregroundColor: Colors.white,
              ),
              icon: _busy
                  ? const SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(strokeWidth: 2),
              )
                  : const Icon(Icons.check_circle_outline),
              label: Text(_busy ? 'Please wait...' : 'Confirm Location'),
            ),
          ),
        ),
      ),
    );
  }
}
