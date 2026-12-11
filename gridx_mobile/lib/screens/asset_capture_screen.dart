import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:image_picker/image_picker.dart';

import '../models/asset.dart';
import '../models/location_result.dart';
import '../database/survey_database.dart';
import '../theme/app_theme.dart';
import 'gnss_picker_screen.dart';

class AssetCaptureScreen extends StatefulWidget {
  const AssetCaptureScreen({super.key});

  @override
  State<AssetCaptureScreen> createState() => _AssetCaptureScreenState();
}

class _AssetCaptureScreenState extends State<AssetCaptureScreen> {
  final _formKey = GlobalKey<FormState>();
  final _idController = TextEditingController();
  final _detailController = TextEditingController();
  final _notesController = TextEditingController();
  final _picker = ImagePicker();
  final List<XFile> _photos = [];

  AssetType _assetType = AssetType.pole;
  String _condition = 'Not sure';
  LocationResult? _location;
  bool _busy = false;
  bool _saving = false;

  String get _detailLabel => switch (_assetType) {
    AssetType.pole => 'Pole height (m)',
    AssetType.transformer => 'Rated capacity (kVA)',
    AssetType.meter => 'Meter model',
  };

  String get _assetIdLabel => switch (_assetType) {
    AssetType.pole => 'Pole number',
    AssetType.transformer => 'Transformer ID',
    AssetType.meter => 'Meter serial number',
  };

  @override
  void dispose() {
    _idController.dispose();
    _detailController.dispose();
    _notesController.dispose();
    super.dispose();
  }

  void _message(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  Future<void> _openLocationPicker() async {
    if (_busy) return;
    final previous = _location;
    final result = await Navigator.push<LocationResult>(
      context,
      MaterialPageRoute(
        builder: (_) => GnssPickerScreen(
          initialLatitude: previous?.latitude,
          initialLongitude: previous?.longitude,
          initialAccuracy: previous?.accuracy,
          initialSource: previous?.source,
        ),
      ),
    );
    if (!mounted || result == null) return;
    setState(() => _location = result);
    _message('Asset location confirmed.');
  }

  Future<void> _pickPhoto(ImageSource source) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      final photo = await _picker.pickImage(
        source: source,
        imageQuality: 85,
        maxWidth: 1920,
      );
      if (!mounted || photo == null) return;
      setState(() => _photos.add(photo));
    } catch (_) {
      _message('Unable to open camera or gallery.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _saveSurvey() async {
    if (_busy || !_formKey.currentState!.validate()) return;
    final location = _location;
    if (location == null) {
      _message('Please select the asset location.');
      return;
    }
    if (_photos.isEmpty) {
      _message('Please add at least one asset photo.');
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _saving = true;
    });
    try {
      await SurveyDatabase.instance.saveSurvey(
        survey: {
          'asset_id': _idController.text.trim(),
          'asset_type': _assetType.name,
          'asset_detail': _detailController.text.trim(),
          'condition': _condition,
          'latitude': location.latitude,
          'longitude': location.longitude,
          // Existing schema has accuracy REAL NOT NULL.
          // -1.0 is an internal sentinel for unknown accuracy.
          'accuracy': location.accuracy ?? -1.0,
          'location_source': location.source,
          'notes': _notesController.text.trim(),
        },
        photoPaths: _photos.map((photo) => photo.path).toList(),
      );
      if (!mounted) return;
      setState(() {
        _saving = false;
        _busy = false;
      });
      _message(location.source == 'device_gps'
          ? 'Asset saved on this phone.'
          : 'Demo / review survey saved on this phone.');
      Navigator.pop(context, true);
    } catch (_) {
      _message('Unable to save survey. Please try again.');
    } finally {
      if (mounted && _busy) {
        setState(() {
          _busy = false;
          _saving = false;
        });
      }
    }
  }

  Widget _heading(String title) => Text(
    title,
    style: const TextStyle(
      fontSize: 16,
      fontWeight: FontWeight.bold,
      color: AppTheme.navy,
    ),
  );

  Widget _locationCard() {
    final location = _location;
    return Card(
      color: const Color(0xFFF5F8FC),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Icon(Icons.location_on_outlined,
                color: AppTheme.primary, size: 32),
            const SizedBox(height: 12),
            if (location == null)
              const Text('Location not captured', textAlign: TextAlign.center)
            else ...[
              Text('Latitude: ${location.latitude.toStringAsFixed(7)}'),
              Text('Longitude: ${location.longitude.toStringAsFixed(7)}'),
              Text('Accuracy: ${location.accuracyLabel}'),
              const SizedBox(height: 8),
              Text(
                location.sourceLabel,
                style: TextStyle(
                  fontWeight: FontWeight.bold,
                  color: location.source == 'device_gps'
                      ? Colors.green.shade800
                      : Colors.orange.shade900,
                ),
              ),
              if (location.source != 'device_gps')
                const Padding(
                  padding: EdgeInsets.only(top: 6),
                  child: Text('Saved for demo or review; not eligible for upload yet.'),
                ),
            ],
            const SizedBox(height: 12),
            ElevatedButton.icon(
              onPressed: _busy ? null : _openLocationPicker,
              icon: const Icon(Icons.map_outlined),
              label: Text(location == null ? 'Select Asset Location' : 'Change Location'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _photoPreview(XFile photo) => Stack(
    children: [
      ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: Image.file(
          File(photo.path),
          width: 136,
          height: 110,
          fit: BoxFit.cover,
          errorBuilder: (_, _, _) => const SizedBox(
            width: 136,
            height: 110,
            child: Icon(Icons.broken_image),
          ),
        ),
      ),
      Positioned(
        top: 0,
        right: 0,
        child: IconButton(
          tooltip: 'Remove photo',
          onPressed: _busy ? null : () => setState(() => _photos.remove(photo)),
          icon: const Icon(Icons.cancel),
          color: Colors.white,
          style: IconButton.styleFrom(backgroundColor: Colors.black54),
        ),
      ),
    ],
  );

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_saving,
      child: Scaffold(
        appBar: AppBar(title: const Text('New Asset Survey')),
        body: SafeArea(
          child: Form(
            key: _formKey,
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                _heading('Asset details'),
                const SizedBox(height: 12),
                DropdownButtonFormField<AssetType>(
                  initialValue: _assetType,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Asset type *',
                    prefixIcon: Icon(Icons.category_outlined),
                  ),
                  items: const [
                    DropdownMenuItem(value: AssetType.pole, child: Text('Spun Concrete Pole')),
                    DropdownMenuItem(value: AssetType.transformer, child: Text('Transformer')),
                    DropdownMenuItem(value: AssetType.meter, child: Text('Meter')),
                  ],
                  onChanged: _busy ? null : (value) {
                    if (value == null || value == _assetType) return;
                    setState(() {
                      _assetType = value;
                      _idController.clear();
                      _detailController.clear();
                    });
                  },
                ),
                const SizedBox(height: 16),
                TextFormField(
                  controller: _idController,
                  enabled: !_busy,
                  decoration: InputDecoration(
                    labelText: '$_assetIdLabel *',
                    prefixIcon: const Icon(Icons.tag),
                  ),
                  validator: (value) => value == null || value.trim().isEmpty
                      ? 'Please enter the asset ID'
                      : null,
                ),
                const SizedBox(height: 16),
                TextFormField(
                  controller: _detailController,
                  enabled: !_busy,
                  keyboardType: _assetType == AssetType.meter
                      ? TextInputType.text
                      : const TextInputType.numberWithOptions(decimal: true),
                  decoration: InputDecoration(labelText: _detailLabel),
                  validator: (value) {
                    if (_assetType == AssetType.meter || value == null || value.trim().isEmpty) {
                      return null;
                    }
                    final number = double.tryParse(value.trim());
                    if (number == null || !number.isFinite || number <= 0) {
                      return 'Enter a valid positive number';
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 16),
                DropdownButtonFormField<String>(
                  initialValue: _condition,
                  decoration: const InputDecoration(labelText: 'Condition'),
                  items: ['Good', 'Damaged', 'Not sure']
                      .map((condition) => DropdownMenuItem(value: condition, child: Text(condition)))
                      .toList(),
                  onChanged: _busy ? null : (value) {
                    if (value != null) setState(() => _condition = value);
                  },
                ),
                const SizedBox(height: 24),
                _heading('Asset location *'),
                const SizedBox(height: 12),
                _locationCard(),
                const SizedBox(height: 24),
                _heading('Asset photos *'),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: _busy ? null : () => _pickPhoto(ImageSource.camera),
                        icon: const Icon(Icons.camera_alt_outlined),
                        label: const Text('Camera'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: _busy ? null : () => _pickPhoto(ImageSource.gallery),
                        icon: const Icon(Icons.photo_library_outlined),
                        label: const Text('Gallery'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Text('${_photos.length} photo(s) added'),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 12,
                  runSpacing: 12,
                  children: _photos.map(_photoPreview).toList(),
                ),
                const SizedBox(height: 24),
                _heading('Additional notes'),
                const SizedBox(height: 12),
                TextFormField(
                  controller: _notesController,
                  enabled: !_busy,
                  maxLines: 3,
                  decoration: const InputDecoration(hintText: 'Enter observations (optional)'),
                ),
                const SizedBox(height: 24),
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFFF2DC),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Row(
                    children: [
                      Icon(Icons.info_outline, color: Color(0xFF92400E)),
                      SizedBox(width: 10),
                      Expanded(child: Text('Your survey and photos will be saved on this phone, even without internet.')),
                    ],
                  ),
                ),
                const SizedBox(height: 16),
                SizedBox(
                  height: 54,
                  child: ElevatedButton.icon(
                    onPressed: _busy ? null : _saveSurvey,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppTheme.primary,
                      foregroundColor: Colors.white,
                    ),
                    icon: _busy
                        ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                        : const Icon(Icons.save_outlined),
                    label: Text(_busy ? 'Please wait...' : 'Save Asset'),
                  ),
                ),
                const SizedBox(height: 20),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
