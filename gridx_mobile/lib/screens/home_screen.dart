import 'dart:async';

import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:geolocator/geolocator.dart';
import 'package:maplibre_gl/maplibre_gl.dart';
import 'package:material_ui/material_ui.dart';

import '../database/survey_database.dart';
import '../models/saved_asset.dart';
import '../services/auth_service.dart';
import '../theme/app_theme.dart';
import '../widgets/home_map_widgets.dart';
import 'asset_capture_screen.dart';
import 'asset_details_screen.dart';
import 'sync_queue_screen.dart';

class HomeScreen extends StatefulWidget {
  final VoidCallback? onAccount;
  final AuthService? authService;
  final FieldSession? session;

  const HomeScreen({super.key, this.onAccount, this.authService, this.session});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> with WidgetsBindingObserver {
  final _searchController = TextEditingController();
  MapLibreMapController? _mapController;
  StreamSubscription<List<ConnectivityResult>>? _subscription;

  List<SavedAsset> _assets = [];
  int _pendingCount = 0;
  int _invalidCount = 0;
  String? _selectedType;
  bool _showDemo = false;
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

  List<SavedAsset> get _visible => _assets
      .where(
        (a) =>
            (_selectedType == null || a.type == _selectedType) &&
            (_showDemo || !a.isDemo),
      )
      .toList();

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
    _mapController = null;
    super.dispose();
  }

  void _message(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(message)));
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
    final offline =
        results.isEmpty ||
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
      final rows = await SurveyDatabase.instance.getSurveys();
      if (!mounted || generation != _loadGeneration) return;
      final assets = rows
          .map(SavedAsset.fromRow)
          .whereType<SavedAsset>()
          .toList();
      setState(() {
        _assets = assets;
        _pendingCount = rows.where((r) => r['sync_status'] == 'PENDING').length;
        _invalidCount = rows.length - assets.length;
        _loading = false;
        if (focusNewest) {
          _selectedType = null;
        }
        if ((_initialLoad || focusNewest) && _visible.isNotEmpty) {
          _focusAfterRender = _visible.first.point;
        }
        if (_requestedSurveyId != null) {
          for (final asset in assets) {
            if (asset.id == _requestedSurveyId) {
              if (_selectedType != asset.type) _selectedType = null;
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
            visible
                .map(
                  (a) => CircleOptions(
                    geometry: a.point,
                    circleRadius: 9,
                    circleColor: a.color,
                    circleOpacity: a.isDemo ? 0.65 : 1.0,
                    circleStrokeColor: a.isDemo ? '#F59E0B' : '#FFFFFF',
                    circleStrokeWidth: a.isDemo ? 4 : 2,
                  ),
                )
                .toList(),
            visible.map((a) => <String, dynamic>{'survey_id': a.id}).toList(),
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

  Future<void> _openDetails(SavedAsset asset) async {
    if (_openingRoute || !mounted) return;
    _openingRoute = true;
    String? focusId;
    try {
      focusId = await Navigator.push<String>(
        context,
        MaterialPageRoute(
          builder: (_) => AssetDetailsScreen(survey: asset.survey),
        ),
      );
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
      saved = await Navigator.push<bool>(
        context,
        MaterialPageRoute(builder: (_) => const AssetCaptureScreen()),
      );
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
      focusId = await Navigator.push<String>(
        context,
        MaterialPageRoute(
          builder: (_) => SyncQueueScreen(
            showAll: showAll,
            authService: widget.authService,
            session: widget.session,
          ),
        ),
      );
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
    final matches = _assets
        .where((a) => a.assetId.toLowerCase().contains(query))
        .toList();
    if (matches.isEmpty) {
      _message('No saved asset matches that ID.');
      return;
    }
    SavedAsset? selected = matches.length == 1 ? matches.first : null;
    if (selected == null) {
      _openingRoute = true;
      try {
        selected = await showModalBottomSheet<SavedAsset>(
          context: context,
          showDragHandle: true,
          builder: (ctx) => SafeArea(
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                const Text(
                  'Matching surveys',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
                ),
                for (final asset in matches)
                  ListTile(
                    title: Text(asset.assetId),
                    subtitle: Text(
                      '${asset.typeName}\n${asset.survey['created_at'] ?? ''}',
                    ),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => Navigator.pop(ctx, asset),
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
    setState(() {
      _selectedType = null;
      _focusAfterRender = selected!.point;
    });
    await _renderMarkers();
    if (mounted) await _openDetails(selected);
  }

  Future<void> _getCurrentLocation() async {
    if (_locating || !_mapReady) return;
    setState(() => _locating = true);
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        _message('Enable location services first.');
        return;
      }
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied ||
          perm == LocationPermission.deniedForever) {
        _message('Allow location access in your device settings.');
        return;
      }
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 20),
        ),
      );
      if (!mounted) return;
      _focusAfterRender = null;
      await _mapController?.animateCamera(
        CameraUpdate.newLatLngZoom(LatLng(pos.latitude, pos.longitude), 17),
      );
      _message(
        'Location found. Accuracy: ${pos.accuracy.toStringAsFixed(1)} m',
      );
    } catch (_) {
      _message('Unable to get your location.');
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final visibleCount = _visible.length;
    return Scaffold(
      appBar: AppBar(
        title: localTestMode
            ? const Text('GridX • Local test', style: TextStyle(fontSize: 18))
            : Image.asset(
                'assets/images/gridx_logo.png',
                height: 38,
                fit: BoxFit.contain,
              ),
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
        child: Column(
          children: [
            if (_offline == true) const OfflineBanner(),
            AssetSearchBar(
              controller: _searchController,
              loading: _loading,
              onSearch: _searchAsset,
            ),
            AssetFilterBar(
              selectedType: _selectedType,
              onSelected: (type) {
                setState(() => _selectedType = type);
                unawaited(_renderMarkers());
              },
            ),
            DemoToggleBar(
              loading: _loading,
              visibleCount: visibleCount,
              showDemo: _showDemo,
              onChanged: (v) {
                setState(() => _showDemo = v);
                unawaited(_renderMarkers());
              },
            ),
            const AssetLegendRow(),
            if (_loading) const LinearProgressIndicator(minHeight: 2),
            if (_invalidCount > 0)
              Padding(
                padding: const EdgeInsets.all(6),
                child: Text(
                  '$_invalidCount survey(s) have invalid map coordinates.',
                  style: const TextStyle(fontSize: 12),
                ),
              ),
            Expanded(
              child: Stack(
                children: [
                  MapLibreMap(
                    styleString: 'https://tiles.openfreemap.org/styles/liberty',
                    initialCameraPosition: const CameraPosition(
                      target: LatLng(6.9271, 79.8612),
                      zoom: 12,
                    ),
                    onMapCreated: _onMapCreated,
                    onStyleLoadedCallback: _onStyleLoaded,
                  ),
                  if (_loadFailed)
                    MapNoticeCard(
                      text: 'Could not refresh saved surveys.',
                      retry: () => _loadAssets(),
                    )
                  else if (!_mapReady)
                    const MapNoticeCard(
                      text: 'Basemap loading or unavailable. You can still add assets or view Surveys.',
                    )
                  else if (_renderFailed)
                    MapNoticeCard(
                      text: 'Could not draw saved markers.',
                      retry: () => _renderMarkers(),
                    )
                  else if (!_loading && visibleCount == 0)
                    MapNoticeCard(
                      text: _assets.isEmpty
                          ? 'No saved assets yet. Tap Add Asset to start.'
                          : 'No saved assets match these filters.',
                    ),
                  Positioned(
                    right: 16,
                    bottom: 86,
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
                    right: 16,
                    bottom: 20,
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
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: 0,
        onDestinationSelected: (i) => i == 1
            ? _openSyncQueue(showAll: true)
            : (i == 2 ? _openSyncQueue() : null),
        destinations: [
          const NavigationDestination(
            icon: Icon(Icons.map_outlined),
            selectedIcon: Icon(Icons.map),
            label: 'Map',
          ),
          const NavigationDestination(
            icon: Icon(Icons.assignment_outlined),
            label: 'Surveys',
          ),
          NavigationDestination(
            icon: Badge(
              isLabelVisible: _pendingCount > 0,
              label: Text('$_pendingCount'),
              child: const Icon(Icons.sync),
            ),
            label: 'Sync',
          ),
        ],
      ),
    );
  }
}
