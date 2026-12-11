import 'dart:io';

import 'package:material_ui/material_ui.dart';

import '../database/survey_database.dart';
import '../theme/app_theme.dart';
import '../models/location_result.dart';

class AssetDetailsScreen extends StatefulWidget {
  final Map<String, Object?> survey;

  const AssetDetailsScreen({super.key, required this.survey});

  @override
  State<AssetDetailsScreen> createState() => _AssetDetailsScreenState();
}

class _AssetDetailsScreenState extends State<AssetDetailsScreen> {
  late final Future<List<Map<String, Object?>>> _photos;

  @override
  void initState() {
    super.initState();
    _photos = SurveyDatabase.instance.getPhotos(widget.survey['id'] as String);
  }

  String get _assetType => switch (widget.survey['asset_type']) {
    'pole' => 'Spun Concrete Pole',
    'transformer' => 'Transformer',
    'meter' => 'Meter',
    _ => 'Unknown asset',
  };

  String get _detailLabel => switch (widget.survey['asset_type']) {
    'pole' => 'Pole height (m)',
    'transformer' => 'Rated capacity (kVA)',
    'meter' => 'Meter model',
    _ => 'Details',
  };

  String _statusText(Object? status) => switch (status) {
    'PENDING' => 'Pending upload',
    'DEMO' => 'Demo / review survey',
    'SYNCED' => 'Uploaded',
    'CONFLICT_FLAGGED' => 'Needs review',
    _ => status?.toString() ?? 'Unknown',
  };

  Widget _detail(String label, Object? value) {
    final text = value?.toString() ?? '';
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(color: Colors.grey, fontSize: 13)),
          const SizedBox(height: 4),
          Text(
            text.isEmpty ? 'Not provided' : text,
            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w500),
          ),
        ],
      ),
    );
  }

  void _openPhoto(String path) {
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => Scaffold(
          appBar: AppBar(title: const Text('Asset Photo')),
          backgroundColor: Colors.black,
          body: Center(
            child: InteractiveViewer(
              minScale: 1,
              maxScale: 5,
              child: Image.file(
                File(path),
                errorBuilder: (_, _, _) => const Text(
                  'Photo unavailable',
                  style: TextStyle(color: Colors.white),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final survey = widget.survey;
    final rawLat = survey['latitude'];
    final rawLon = survey['longitude'];
    final location = LocationResult.validCoordinates(rawLat, rawLon)
        ? LocationResult(
            latitude: (rawLat as num).toDouble(),
            longitude: (rawLon as num).toDouble(),
            accuracy: (survey['accuracy'] as num?)?.toDouble(),
            source: survey['location_source']?.toString() ?? '',
          )
        : null;

    return Scaffold(
      appBar: AppBar(title: const Text('Asset Details')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              '${survey['asset_id']}',
              style: const TextStyle(
                fontSize: 28,
                fontWeight: FontWeight.bold,
                color: AppTheme.navy,
              ),
            ),
            Text(_assetType, style: const TextStyle(fontSize: 16, color: Colors.grey)),
            const SizedBox(height: 16),
            Align(
              alignment: Alignment.centerLeft,
              child: Chip(
                avatar: const Icon(Icons.cloud_upload_outlined),
                label: Text(_statusText(survey['sync_status'])),
              ),
            ),
            const Divider(),
            _detail('Condition', survey['condition']),
            _detail(_detailLabel, survey['asset_detail']),
            _detail('Notes', survey['notes']),
            const SizedBox(height: 16),
            const Text('Asset Location', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
            Card(
              color: const Color(0xFFF5F8FC),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (location == null)
                      const Text('This survey has no valid map coordinates.')
                    else ...[
                      _detail('Latitude', location.latitude.toStringAsFixed(7)),
                      _detail('Longitude', location.longitude.toStringAsFixed(7)),
                      _detail('Accuracy', location.accuracyLabel),
                      _detail('Location source', location.sourceLabel),
                      OutlinedButton.icon(
                        onPressed: () => Navigator.pop(context, survey['id'] as String),
                        icon: const Icon(Icons.map_outlined),
                        label: const Text('Show on map'),
                      ),
                    ],
                  ],
                ),
              ),
            ),
            const SizedBox(height: 24),
            const Text('Asset Photos', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
            const SizedBox(height: 12),
            FutureBuilder<List<Map<String, Object?>>>(
              future: _photos,
              builder: (context, snapshot) {
                if (snapshot.hasError) {
                  return const Text('Unable to load photos');
                }
                if (!snapshot.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }
                final photos = snapshot.data!;
                if (photos.isEmpty) return const Text('No photos available');
                return GridView.builder(
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  itemCount: photos.length,
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 2,
                    crossAxisSpacing: 12,
                    mainAxisSpacing: 12,
                  ),
                  itemBuilder: (context, index) {
                    final path = photos[index]['file_path'] as String;
                    return InkWell(
                      onTap: () => _openPhoto(path),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: Image.file(
                          File(path),
                          fit: BoxFit.cover,
                          errorBuilder: (_, _, _) => const Center(child: Icon(Icons.broken_image)),
                        ),
                      ),
                    );
                  },
                );
              },
            ),
            const SizedBox(height: 20),
            _detail('Created at (UTC)', survey['created_at']),
          ],
        ),
      ),
    );
  }
}
