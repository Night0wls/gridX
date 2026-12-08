import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:maplibre_gl/maplibre_gl.dart';
import 'package:geolocator/geolocator.dart';
import 'package:connectivity_plus/connectivity_plus.dart';

import '../models/asset.dart';
import '../theme/app_theme.dart';
import 'asset_capture_screen.dart';
import 'sync_queue_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  MapLibreMapController? _mapController;

  final _searchController = TextEditingController();

  StreamSubscription<List<ConnectivityResult>>? _subscription;

  bool? _isOffline;
  bool _mapReady = false;
  bool _updatingMarkers = false;
  bool _locating = false;

  AssetType? _selectedType;

  // Synthetic locations for development only.
  final List<GridAsset> _assets = const [
    GridAsset(
      id: 'PL-001',
      type: AssetType.pole,
      latitude: 6.9290,
      longitude: 79.8590,
    ),
    GridAsset(
      id: 'TR-001',
      type: AssetType.transformer,
      latitude: 6.9260,
      longitude: 79.8630,
    ),
    GridAsset(
      id: 'MT-001',
      type: AssetType.meter,
      latitude: 6.9240,
      longitude: 79.8595,
    ),
    GridAsset(
      id: 'PL-002',
      type: AssetType.pole,
      latitude: 6.9300,
      longitude: 79.8640,
    ),
  ];

  @override
  void initState() {
    super.initState();
    _checkConnection();

    _subscription = Connectivity().onConnectivityChanged.listen(
      _updateConnection,
    );
  }

  Future<void> _checkConnection() async {
    final result = await Connectivity().checkConnectivity();
    _updateConnection(result);
  }

  void _updateConnection(List<ConnectivityResult> result) {
    if (!mounted) return;

    setState(() {
      _isOffline = result.contains(ConnectivityResult.none);
    });
  }

  void _showMessage(String message) {
    if (!mounted) return;

    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  void dispose() {
    _subscription?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  void _onMapCreated(MapLibreMapController controller) {
    _mapController = controller;

    controller.onCircleTapped.add((circle) {
      if (!mounted) return;

      final id = circle.data?['id'];

      for (final asset in _assets) {
        if (asset.id == id) {
          _showAssetDetails(asset);
          break;
        }
      }
    });
  }

  Future<void> _onStyleLoaded() async {
    if (!mounted) return;

    setState(() => _mapReady = true);

    await _displayAssets();
  }

  Future<void> _displayAssets() async {
    final controller = _mapController;

    if (!_mapReady || controller == null || _updatingMarkers) {
      return;
    }

    setState(() => _updatingMarkers = true);

    final filtered = _assets.where((asset) {
      return _selectedType == null || asset.type == _selectedType;
    }).toList();

    try {
      await controller.clearCircles();

      for (final asset in filtered) {
        if (!mounted) return;

        await controller.addCircle(
          CircleOptions(
            geometry: LatLng(asset.latitude, asset.longitude),
            circleRadius: 9,
            circleColor: asset.markerColor,
            circleStrokeColor: '#FFFFFF',
            circleStrokeWidth: 3,
          ),
          {'id': asset.id},
        );
      }
    } catch (error) {
      _showMessage('Unable to display asset markers.');
    } finally {
      if (mounted) {
        setState(() => _updatingMarkers = false);
      }
    }
  }

  Future<void> _searchAsset() async {
    if (!_mapReady || _updatingMarkers) {
      _showMessage('Map is not ready yet.');
      return;
    }

    final query = _searchController.text.trim().toLowerCase();

    if (query.isEmpty) return;

    FocusScope.of(context).unfocus();

    for (final asset in _assets) {
      if (asset.id.toLowerCase().contains(query)) {
        setState(() => _selectedType = null);

        await _displayAssets();

        if (!mounted) return;

        await _mapController?.animateCamera(
          CameraUpdate.newLatLngZoom(
            LatLng(asset.latitude, asset.longitude),
            17,
          ),
        );

        if (mounted) {
          _showAssetDetails(asset);
        }
        return;
      }
    }

    _showMessage('No matching asset found.');
  }

  Future<void> _getCurrentLocation() async {
    if (_locating || !_mapReady) return;

    setState(() => _locating = true);

    try {
      final enabled = await Geolocator.isLocationServiceEnabled();

      if (!enabled) {
        _showMessage('Please enable location services.');
        return;
      }

      var permission = await Geolocator.checkPermission();

      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }

      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        _showMessage('Allow location access in your phone settings.');
        return;
      }

      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 20),
        ),
      );

      if (!mounted) return;

      await _mapController?.animateCamera(
        CameraUpdate.newLatLngZoom(
          LatLng(position.latitude, position.longitude),
          17,
        ),
      );

      _showMessage(
        'Location found. Accuracy: '
        '${position.accuracy.toStringAsFixed(1)} m',
      );
    } catch (error) {
      _showMessage('Unable to get your location.');
    } finally {
      if (mounted) {
        setState(() => _locating = false);
      }
    }
  }

  void _showAssetDetails(GridAsset asset) {
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (context) {
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  asset.typeName,
                  style: const TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: 12),
                Text('Asset ID: ${asset.id}'),
                const SizedBox(height: 8),
                Text('Latitude: ${asset.latitude}'),
                Text('Longitude: ${asset.longitude}'),
                const SizedBox(height: 16),
                const Text('Sample asset — not a real survey'),
                const SizedBox(height: 16),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton(
                    onPressed: () => Navigator.pop(context),
                    child: const Text('Close'),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  void _openCaptureForm() {
    Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => const AssetCaptureScreen()),
    );
  }

  void _openSyncQueue() {
    Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => const SyncQueueScreen()),
    );
  }

  Widget _filterChip(String label, AssetType? type) {
    return ChoiceChip(
      label: Text(label),
      selected: _selectedType == type,
      onSelected: _updatingMarkers
          ? null
          : (_) {
              setState(() => _selectedType = type);
              _displayAssets();
            },
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Image.asset(
          'assets/images/gridx_logo.png',
          height: 38,
          fit: BoxFit.contain,
        ),
        actions: [
          IconButton(
            tooltip: 'Account',
            icon: const Icon(Icons.account_circle_outlined),
            onPressed: () {
              _showMessage('Demo surveyor account');
            },
          ),
        ],
      ),
      body: Column(
        children: [
          if (_isOffline == true)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              color: const Color(0xFFFFF2DC),
              child: const Row(
                children: [
                  Icon(Icons.wifi_off, color: Color(0xFFB45309)),
                  SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Offline Mode Active',
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            color: Color(0xFF92400E),
                          ),
                        ),
                        Text(
                          'Offline map download required.',
                          style: TextStyle(fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),

          Padding(
            padding: const EdgeInsets.all(12),
            child: TextField(
              controller: _searchController,
              textInputAction: TextInputAction.search,
              onSubmitted: (_) => _searchAsset(),
              decoration: InputDecoration(
                hintText: 'Search asset ID',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: IconButton(
                  tooltip: 'Find asset',
                  icon: const Icon(Icons.arrow_forward),
                  onPressed: _searchAsset,
                ),
              ),
            ),
          ),

          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Row(
              children: [
                _filterChip('All', null),
                const SizedBox(width: 8),
                _filterChip('Poles', AssetType.pole),
                const SizedBox(width: 8),
                _filterChip('Transformers', AssetType.transformer),
                const SizedBox(width: 8),
                _filterChip('Meters', AssetType.meter),
              ],
            ),
          ),

          const SizedBox(height: 8),

          Expanded(
            child: Stack(
              children: [
                MapLibreMap(
                  styleString: 'https://tiles.openfreemap.org/styles/liberty',
                  initialCameraPosition: const CameraPosition(
                    target: LatLng(6.9271, 79.8612),
                    zoom: 14,
                  ),
                  onMapCreated: _onMapCreated,
                  onStyleLoadedCallback: _onStyleLoaded,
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
                          'Waiting for map. '
                          'Internet required for first load.',
                        ),
                      ),
                    ),
                  ),

                const Positioned(
                  top: 80,
                  left: 12,
                  child: Card(
                    child: Padding(
                      padding: EdgeInsets.all(8),
                      child: Text(
                        'Sample assets',
                        style: TextStyle(fontSize: 12),
                      ),
                    ),
                  ),
                ),

                Positioned(
                  bottom: 90,
                  right: 16,
                  child: FloatingActionButton.small(
                    heroTag: 'location',
                    tooltip: 'My location',
                    backgroundColor: Colors.white,
                    foregroundColor: AppTheme.primary,
                    onPressed: _locating || !_mapReady
                        ? null
                        : _getCurrentLocation,
                    child: _locating
                        ? const SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Icon(Icons.my_location),
                  ),
                ),

                Positioned(
                  bottom: 24,
                  right: 16,
                  child: FloatingActionButton.extended(
                    heroTag: 'addAsset',
                    backgroundColor: AppTheme.primary,
                    foregroundColor: Colors.white,
                    onPressed: _openCaptureForm,
                    icon: const Icon(Icons.add),
                    label: const Text('Add Asset'),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),

      bottomNavigationBar: NavigationBar(
        selectedIndex: 0,
        onDestinationSelected: (index) {
          if (index == 1) {
            _showMessage('Saved surveys will be added with SQLite.');
          } else if (index == 2) {
            _openSyncQueue();
          }
        },
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.map_outlined),
            selectedIcon: Icon(Icons.map),
            label: 'Map',
          ),
          NavigationDestination(
            icon: Icon(Icons.assignment_outlined),
            label: 'Surveys',
          ),
          NavigationDestination(icon: Icon(Icons.sync), label: 'Sync'),
        ],
      ),
    );
  }
}
