import 'dart:io';

import 'package:material_ui/material_ui.dart';

import '../database/survey_database.dart';
import '../theme/app_theme.dart';
import '../models/location_result.dart';
import 'asset_capture_screen.dart';

class AssetDetailsScreen extends StatefulWidget {
  final Map<String, Object?> survey;

  const AssetDetailsScreen({super.key, required this.survey});

  @override
  State<AssetDetailsScreen> createState() => _AssetDetailsScreenState();
}

class _AssetDetailsScreenState extends State<AssetDetailsScreen> {
  late Map<String, Object?> _survey;
  late Future<List<Map<String, Object?>>> _photos;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _survey = widget.survey;
    _photos = SurveyDatabase.instance.getPhotos(_survey['id'] as String);
  }

  Future<void> _edit() async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final photos = await _photos;
      if (!mounted) return;
      final updated = await Navigator.push<Map<String, Object?>>(
        context,
        MaterialPageRoute(
          builder: (_) => AssetCaptureScreen.edit(
            survey: _survey,
            originalPhotoPaths: photos
                .map((row) => row['file_path'] as String)
                .toList(),
          ),
        ),
      );
      if (!mounted || updated == null) return;
      setState(() {
        _survey = updated;
        _photos = SurveyDatabase.instance.getPhotos(updated['id'] as String);
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Survey updated on this phone.')),
      );
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _photos = SurveyDatabase.instance.getPhotos(_survey['id'] as String);
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Unable to open the survey. Please try again.'),
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _delete() async {
    if (_busy) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Delete survey?'),
        content: Text(
          'This permanently removes the survey for ${_survey['asset_id']} '
          'and its saved photo copies from this phone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(context).colorScheme.error,
            ),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (!mounted || confirmed != true || _busy) return;
    setState(() => _busy = true);
    try {
      await SurveyDatabase.instance.deleteSurvey(_survey);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Survey deleted from this phone.')),
      );
      Navigator.pop(context);
    } catch (error) {
      if (!mounted) return;
      setState(() => _busy = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            error is SurveyChanged
                ? 'This survey changed. Reopen it before deleting.'
                : 'Could not delete this survey. Please try again.',
          ),
        ),
      );
    }
  }

  String get _assetType => switch (_survey['asset_type']) {
    'pole' => 'Spun Concrete Pole',
    'transformer' => 'Transformer',
    'meter' => 'Meter',
    _ => 'Unknown asset',
  };

  String get _detailLabel => switch (_survey['asset_type']) {
    'pole' => 'Pole height (m)',
    'transformer' => 'Rated capacity (kVA)',
    'meter' => 'Meter model',
    _ => 'Details',
  };

  String _statusText(Object? status) => switch (status) {
    'PENDING' => 'Pending upload',
    'DEMO' => 'Demo / review survey',
    'SYNCED' => 'Synced',
    'CONFLICT' => 'Needs review (conflict)',
    'CONFLICT_FLAGGED' => 'Needs review (conflict)',
    'REJECTED' => 'Rejected',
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
    final survey = _survey;
    final properties = SurveyDatabase.propertiesOf(survey);
    final location = LocationResult.fromSurvey(survey);
    return PopScope(
      canPop: !_busy,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Asset Details'),
          actions: [
            IconButton(
              tooltip: 'Edit survey',
              onPressed: _busy ? null : _edit,
              icon: const Icon(Icons.edit_outlined),
            ),
            IconButton(
              tooltip: 'Delete survey',
              onPressed: _busy ? null : _delete,
              icon: const Icon(Icons.delete_outline),
              color: Theme.of(context).colorScheme.error,
            ),
          ],
        ),
        body: AbsorbPointer(
          absorbing: _busy,
          child: SafeArea(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_busy) const LinearProgressIndicator(),
                  Text(
                    '${survey['asset_id']}',
                    style: const TextStyle(
                      fontSize: 28,
                      fontWeight: FontWeight.bold,
                      color: AppTheme.navy,
                    ),
                  ),
                  Text(
                    _assetType,
                    style: const TextStyle(fontSize: 16, color: Colors.grey),
                  ),
                  const SizedBox(height: 16),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: Chip(
                      avatar: const Icon(Icons.cloud_upload_outlined),
                      label: Text(_statusText(survey['sync_status'])),
                    ),
                  ),
                  const Divider(),
                  if (survey['asset_type'] == 'pole')
                    _detail('Feeder code', properties['feeder_code']),
                  if (survey['asset_type'] == 'transformer')
                    _detail('Pole code', properties['pole_code']),
                  if (survey['asset_type'] == 'meter') ...[
                    _detail('Transformer code', properties['transformer_code']),
                    _detail('Account number', properties['account_no']),
                    _detail('Customer name', properties['customer_name']),
                    _detail(
                      'Contract demand (kVA)',
                      properties['contract_demand_kva'],
                    ),
                  ],
                  if (survey['properties_json'] == null)
                    const Text('Open Edit to complete the asset fields.'),
                  _detail('Condition', survey['condition']),
                  _detail(_detailLabel, survey['asset_detail']),
                  _detail('Notes', survey['notes']),
                  _detail(
                    'Recorded (UTC)',
                    survey['captured_at'] ?? survey['created_at'],
                  ),
                  const SizedBox(height: 16),
                  const Text(
                    'Asset Location',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                  ),
                  Card(
                    color: const Color(0xFFF5F8FC),
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (location == null)
                            const Text(
                              'This survey has no valid map coordinates.',
                            )
                          else ...[
                            _detail(
                              'Latitude',
                              location.latitude.toStringAsFixed(7),
                            ),
                            _detail(
                              'Longitude',
                              location.longitude.toStringAsFixed(7),
                            ),
                            _detail('Accuracy', location.accuracyLabel),
                            _detail('Location source', location.sourceLabel),
                            OutlinedButton.icon(
                              onPressed: () => Navigator.pop(
                                context,
                                survey['id'] as String,
                              ),
                              icon: const Icon(Icons.map_outlined),
                              label: const Text('Show on map'),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 24),
                  const Text(
                    'Asset Photos',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                  ),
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
                      if (photos.isEmpty) {
                        return const Text('No photos available');
                      }
                      return GridView.builder(
                        shrinkWrap: true,
                        physics: const NeverScrollableScrollPhysics(),
                        itemCount: photos.length,
                        gridDelegate:
                            const SliverGridDelegateWithFixedCrossAxisCount(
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
                                errorBuilder: (_, _, _) => const Center(
                                  child: Icon(Icons.broken_image),
                                ),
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
          ),
        ),
      ),
    );
  }
}