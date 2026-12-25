import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:maplibre_gl/maplibre_gl.dart';
import 'package:geolocator/geolocator.dart';
import 'package:connectivity_plus/connectivity_plus.dart';

import '../database/survey_database.dart';
import '../services/auth_service.dart';
import '../models/location_result.dart';
import '../theme/app_theme.dart';
import 'asset_capture_screen.dart';
import 'asset_details_screen.dart';
import 'sync_queue_screen.dart';

// A map marker represents a saved survey, not a hardcoded grid asset.
class _SavedAsset {
  final Map<String, Object?> survey;
  final double latitude;
  final double longitude;

  const _SavedAsset(this.survey, this.latitude, this.longitude);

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

  static _SavedAsset? fromRow(Map<String, Object?> row) {
    final lat = row['latitude'];
    final lon = row['longitude'];
    if (row['id'] is! String || !LocationResult.validCoordinates(lat, lon)) {
      return null;
    }
    return _SavedAsset(row, (lat as num).toDouble(), (lon as num).toDouble());
  }
}

class HomeScreen extends StatefulWidget {
  final VoidCallback? onAccount;
  final AuthService? authService;
  final FieldSession? session;

  const HomeScreen({
    super.key,
    this.onAccount,
    this.authService,
    this.session,
  });

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen>
    with WidgetsBindingObserver {
  final _searchController = TextEditingController();
  MapLibreMapController? _mapController;
  StreamSubscription<List<ConnectivityResult>>? _subscription;

  List<_SavedAsset> _assets = [];
  int _pendingCount = 0;
  int _invalidCount = 0;
  String? _selectedType;
  bool _showDemo = true;
  bool? _offline;
  bool _mapReady = false;
  bool _loading = true;
  bool _loadFailed = false;
  bool _locating = false;
  bool _openingRoute = false;
  bool _rendering = false;
  bool _renderRequested = false;
  bool _renderFailed = false;
  bool _initialLoad = true;
  int _loadGeneration = 0;
  LatLng? _focusAfterRender;
  String? _requestedSurveyId;

  List<_SavedAsset> get _visible => _assets.where((asset) {
    return (_selectedType == null || asset.type == _selectedType) &&
        (_showDemo || !asset.isDemo);
  }).toList();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _subscription = Connectivity().onConnectivityChanged.listen(
      _updateConnectivity,
      onError: (Object _) {},
    );
    unawaited(_checkConnection());
    unawaited(_loadAssets());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      unawaited(_checkConnection());
      if (!_openingRoute) unawaited(_loadAssets());
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _subscription?.cancel();
    _searchController.dispose();
    // The MapLibreMap widget owns its controller's lifecycle.
    _mapController = null;
    super.dispose();
  }

  void _message(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  Future<void> _checkConnection() async {
    try {
      _updateConnectivity(await Connectivity().checkConnectivity());
    } catch (_) {
      // Connectivity is advisory; local surveys remain available.
    }
  }

  void _updateConnectivity(List<ConnectivityResult> results) {
    if (!mounted) return;
    final offline = results.isEmpty ||
        results.every((result) => result == ConnectivityResult.none);
    if (_offline != offline) setState(() => _offline = offline);
  }

  Future<void> _loadAssets({bool focusNewest = false, String? focusId}) async {
    if (!mounted) return;
    if (focusId != null) _requestedSurveyId = focusId;
    final generation = ++_loadGeneration;
    setState(() {
      _loading = true;
      _loadFailed = false;
    });
    try {
      // getSurveys() returns the newest saved records first.
      final rows = await SurveyDatabase.instance.getSurveys();
      if (!mounted || generation != _loadGeneration) return;
      final assets = rows.map(_SavedAsset.fromRow)
          .whereType<_SavedAsset>().toList();
      setState(() {
        _assets = assets;
        _pendingCount = rows.where((row) =>
        row['sync_status'] == 'PENDING').length;
        _invalidCount = rows.length - assets.length;
        _loading = false;
        if (focusNewest) {
          _selectedType = null;
          // Keep a newly saved demo/review record visible during testing.
          _showDemo = true;
        }
        if ((_initialLoad || focusNewest) && _visible.isNotEmpty) {
          _focusAfterRender = _visible.first.point;
        }
        if (_requestedSurveyId != null) {
          for (final asset in assets) {
            if (asset.id == _requestedSurveyId) {
              if (_selectedType != asset.type) _selectedType = null;
              if (asset.isDemo) _showDemo = true;
              _focusAfterRender = asset.point;
              break;
            }
          }
          _requestedSurveyId = null;
        }
        _initialLoad = false;
      });
      await _renderMarkers();
    } catch (_) {
      if (!mounted || generation != _loadGeneration) return;
      setState(() {
        _loading = false;
        _loadFailed = true;
      });
      _message('Unable to read saved surveys. Tap Refresh to retry.');
    }
  }

  void _onMapCreated(MapLibreMapController controller) {
    _mapController = controller;
    controller.onCircleTapped.add((circle) {
      if (!mounted || _openingRoute) return;
      final id = circle.data?['survey_id'];
      for (final asset in _assets) {
        if (asset.id == id) {
          unawaited(_openDetails(asset));
          return;
        }
      }
    });
  }

  void _onStyleLoaded() {
    if (!mounted) return;
    setState(() => _mapReady = true);
    unawaited(_renderMarkers());
  }

  // Serialize redraws so rapid filter changes do not leave old markers.
  Future<void> _renderMarkers() async {
    _renderRequested = true;
    if (!_mapReady || _mapController == null || _rendering) return;
    _rendering = true;
    try {
      while (mounted && _renderRequested && _mapReady) {
        _renderRequested = false;
        final controller = _mapController;
        if (controller == null) break;
        final visible = _visible;
        await controller.clearCircles();
        if (!mounted) return;
        if (visible.isNotEmpty) {
          await controller.addCircles(
            visible.map((asset) => CircleOptions(
              geometry: asset.point,
              circleRadius: 9,
              circleColor: asset.color,
              circleOpacity: asset.isDemo ? 0.65 : 1.0,
              circleStrokeColor: asset.isDemo ? '#F59E0B' : '#FFFFFF',
              circleStrokeWidth: asset.isDemo ? 4 : 2,
            )).toList(),
            visible.map((asset) => <String, dynamic>{
              'survey_id': asset.id,
            }).toList(),
          );
        }
        if (!mounted) return;
        final focus = _focusAfterRender;
        if (focus != null) {
          await controller.animateCamera(CameraUpdate.newLatLngZoom(focus, 17));
          if (_focusAfterRender == focus) _focusAfterRender = null;
        }
        if (mounted && _renderFailed) setState(() => _renderFailed = false);
      }
    } catch (_) {
      if (mounted) {
        setState(() => _renderFailed = true);
        _message('Unable to draw markers. Saved surveys are still available.');
      }
    } finally {
      _rendering = false;
    }
  }

  Future<void> _openDetails(_SavedAsset asset) async {
    if (_openingRoute || !mounted) return;
    _openingRoute = true;
    String? focusId;
    try {
      focusId = await Navigator.push<String>(context, MaterialPageRoute(
        builder: (_) => AssetDetailsScreen(survey: asset.survey),
      ));
    } finally {
      _openingRoute = false;
    }
    if (mounted) await _loadAssets(focusId: focusId);
  }

  Future<void> _openCaptureForm() async {
    if (_openingRoute) return;
    _openingRoute = true;
    bool? saved;
    try {
      saved = await Navigator.push<bool>(context, MaterialPageRoute(
        builder: (_) => const AssetCaptureScreen(),
      ));
    } finally {
      _openingRoute = false;
    }
    if (mounted) await _loadAssets(focusNewest: saved == true);
  }

  Future<void> _openSyncQueue({bool showAll = false}) async {
    if (_openingRoute) return;
    _openingRoute = true;
    String? focusId;
    try {
      focusId = await Navigator.push<String>(context, MaterialPageRoute(
        builder: (_) => SyncQueueScreen(
          showAll: showAll,
          authService: widget.authService,
          session: widget.session,
        ),
      ));
    } finally {
      _openingRoute = false;
    }
    if (mounted) await _loadAssets(focusId: focusId);
  }

  Future<void> _searchAsset() async {
    if (_openingRoute) return;
    final query = _searchController.text.trim().toLowerCase();
    if (query.isEmpty) {
      _message('Enter an asset ID to search.');
      return;
    }
    FocusScope.of(context).unfocus();
    final matches = _assets.where((asset) =>
        asset.assetId.toLowerCase().contains(query),
    ).toList();
    if (matches.isEmpty) {
      _message('No saved asset matches that ID.');
      return;
    }
    _SavedAsset? selected;
    if (matches.length == 1) {
      selected = matches.first;
    } else {
      _openingRoute = true;
      try {
        selected = await showModalBottomSheet<_SavedAsset>(
          context: context,
          showDragHandle: true,
          builder: (context) => SafeArea(
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                const Text('Matching surveys', style: TextStyle(
                  fontSize: 20, fontWeight: FontWeight.bold,
                )),
                for (final asset in matches)
                  ListTile(
                    title: Text(asset.assetId),
                    subtitle: Text('${asset.typeName}\n'
                        '${asset.isDemo ? 'Demo / review · ' : ''}'
                        '${asset.survey['created_at'] ?? ''}'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => Navigator.pop(context, asset),
                  ),
              ],
            ),
          ),
        );
      } finally {
        _openingRoute = false;
      }
    }
    if (!mounted || selected == null) return;
    final asset = selected;
    setState(() {
      _selectedType = null;
      if (asset.isDemo) _showDemo = true;
      _focusAfterRender = asset.point;
    });
    await _renderMarkers();
    // Details also open if the basemap is unavailable offline.
    if (mounted) await _openDetails(asset);
  }

  Future<void> _getCurrentLocation() async {
    if (_locating || !_mapReady) return;
    setState(() => _locating = true);
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        _message('Enable location services first.');
        return;
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        _message('Allow location access in your device settings.');
        return;
      }
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 20),
        ),
      );
      if (!mounted) return;
      _focusAfterRender = null;
      await _mapController?.animateCamera(CameraUpdate.newLatLngZoom(
        LatLng(position.latitude, position.longitude), 17,
      ));
      _message('Location found. Accuracy: '
          '${position.accuracy.toStringAsFixed(1)} m');
    } catch (_) {
      _message('Unable to get your location.');
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  Widget _filterChip(String label, String? type) => Padding(
    padding: const EdgeInsets.only(right: 8),
    child: ChoiceChip(
      label: Text(label),
      selected: _selectedType == type,
      onSelected: (_) {
        setState(() => _selectedType = type);
        unawaited(_renderMarkers());
      },
    ),
  );

  Widget _legendItem(Color color, String label, {bool demo = false}) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(
        width: 12, height: 12,
        decoration: BoxDecoration(
          color: color,
          shape: BoxShape.circle,
          border: demo ? Border.all(color: const Color(0xFFF59E0B), width: 3) : null,
        ),
      ),
      const SizedBox(width: 5),
      Text(label, style: const TextStyle(fontSize: 11)),
    ],
  );

  Widget _mapNotice(String text, {VoidCallback? retry}) => Positioned(
    top: 8, left: 8, right: 8,
    child: Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Row(children: [
          Expanded(child: Text(text, style: const TextStyle(fontSize: 13))),
          if (retry != null) TextButton(onPressed: retry, child: const Text('Retry')),
        ]),
      ),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final visibleCount = _visible.length;
    return Scaffold(
      appBar: AppBar(
        title: localTestMode
            ? const Text('GridX • Local test', style: TextStyle(fontSize: 18))
            : Image.asset('assets/images/gridx_logo.png', height: 38, fit: BoxFit.contain),
        actions: [
          IconButton(
            tooltip: 'Refresh saved assets',
            onPressed: _loading ? null : () => _loadAssets(),
            icon: const Icon(Icons.refresh),
          ),
          IconButton(
            tooltip: 'Account',
            onPressed: widget.onAccount,
            icon: const Icon(Icons.account_circle_outlined),
          ),
        ],
      ),
      body: SafeArea(
        bottom: false,
        child: Column(children: [
          if (_offline == true)
            Container(
              width: double.infinity,
              color: const Color(0xFFFFF2DC),
              padding: const EdgeInsets.all(12),
              child: const Row(children: [
                Icon(Icons.wifi_off, color: Color(0xFFB45309)),
                SizedBox(width: 12),
                Expanded(child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Offline Mode Active', style: TextStyle(
                      fontWeight: FontWeight.bold, color: Color(0xFF92400E),
                    )),
                    Text('Saved surveys are available. Map tiles may be unavailable.',
                        style: TextStyle(fontSize: 12)),
                  ],
                )),
              ]),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
            child: TextField(
              controller: _searchController,
              textInputAction: TextInputAction.search,
              onSubmitted: (_) => _searchAsset(),
              decoration: InputDecoration(
                hintText: 'Search saved asset ID',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: IconButton(
                  tooltip: 'Find asset',
                  onPressed: _loading ? null : _searchAsset,
                  icon: const Icon(Icons.arrow_forward),
                ),
              ),
            ),
          ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Row(children: [
              _filterChip('All', null),
              _filterChip('Poles', 'pole'),
              _filterChip('Transformers', 'transformer'),
              _filterChip('Meters', 'meter'),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Row(children: [
              Expanded(child: Text(
                _loading ? 'Loading surveys…' : '$visibleCount saved surveys shown',
                style: const TextStyle(fontSize: 12),
              )),
              const Text('Demo / review', style: TextStyle(fontSize: 12)),
              Switch(
                value: _showDemo,
                onChanged: (value) {
                  setState(() => _showDemo = value);
                  unawaited(_renderMarkers());
                },
              ),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
            child: Wrap(spacing: 12, runSpacing: 4, children: [
              _legendItem(const Color(0xFF1769D1), 'Pole'),
              _legendItem(const Color(0xFFEA580C), 'Transformer'),
              _legendItem(const Color(0xFF16A34A), 'Meter'),
              _legendItem(const Color(0xFF64748B), 'Demo / review ring', demo: true),
            ]),
          ),
          if (_loading) const LinearProgressIndicator(minHeight: 2),
          if (_invalidCount > 0)
            Padding(
              padding: const EdgeInsets.all(6),
              child: Text('$_invalidCount survey(s) have invalid map coordinates.',
                  style: const TextStyle(fontSize: 12)),
            ),
          Expanded(child: Stack(children: [
            MapLibreMap(
              styleString: 'https://tiles.openfreemap.org/styles/liberty',
              initialCameraPosition: const CameraPosition(
                target: LatLng(6.9271, 79.8612), zoom: 12,
              ),
              onMapCreated: _onMapCreated,
              onStyleLoadedCallback: _onStyleLoaded,
            ),
            if (_loadFailed)
              _mapNotice('Could not refresh saved surveys.', retry: () => _loadAssets())
            else if (!_mapReady)
              _mapNotice('Basemap loading or unavailable. You can still add assets or view Surveys.')
            else if (_renderFailed)
                _mapNotice('Could not draw saved markers.', retry: () => _renderMarkers())
              else if (!_loading && visibleCount == 0)
                  _mapNotice(_assets.isEmpty
                      ? 'No saved assets yet. Tap Add Asset to start.'
                      : 'No saved assets match these filters.'),
            Positioned(
              right: 16, bottom: 86,
              child: FloatingActionButton.small(
                heroTag: 'location',
                tooltip: 'My location',
                backgroundColor: Colors.white,
                foregroundColor: AppTheme.primary,
                onPressed: _locating || !_mapReady ? null : _getCurrentLocation,
                child: _locating ? const SizedBox(
                  width: 20, height: 20,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ) : const Icon(Icons.my_location),
              ),
            ),
            Positioned(
              right: 16, bottom: 20,
              child: FloatingActionButton.extended(
                heroTag: 'addAsset',
                backgroundColor: AppTheme.primary,
                foregroundColor: Colors.white,
                onPressed: _openCaptureForm,
                icon: const Icon(Icons.add),
                label: const Text('Add Asset'),
              ),
            ),
          ])),
        ]),
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: 0,
        onDestinationSelected: (index) {
          if (index == 1) {
            _openSyncQueue(showAll: true);
          } else if (index == 2) {
            _openSyncQueue();
          }
        },
        destinations: [
          const NavigationDestination(icon: Icon(Icons.map_outlined),
              selectedIcon: Icon(Icons.map), label: 'Map'),
          const NavigationDestination(icon: Icon(Icons.assignment_outlined),
              label: 'Surveys'),
          NavigationDestination(icon: Badge(
            isLabelVisible: _pendingCount > 0,
            label: Text('$_pendingCount'),
            child: const Icon(Icons.sync),
          ), label: 'Sync'),
        ],
      ),
    );
  }
}