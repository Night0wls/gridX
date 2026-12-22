import 'dart:convert';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:image_picker/image_picker.dart';

import '../models/asset.dart';
import '../models/location_result.dart';
import '../database/survey_database.dart';
import '../theme/app_theme.dart';
import 'gnss_picker_screen.dart';

class AssetCaptureScreen extends StatefulWidget {
  final Map<String, Object?>? original;
  final List<String> originalPhotoPaths;

  const AssetCaptureScreen({super.key})
    : original = null,
      originalPhotoPaths = const [];

  const AssetCaptureScreen.edit({
    super.key,
    required Map<String, Object?> survey,
    required this.originalPhotoPaths,
  }) : original = survey;

  @override
  State<AssetCaptureScreen> createState() => _AssetCaptureScreenState();
}

class _AssetCaptureScreenState extends State<AssetCaptureScreen> {
  final _formKey = GlobalKey<FormState>();
  final _idController = TextEditingController();
  final _detailController = TextEditingController();
  final _notesController = TextEditingController();
  final _feeder = TextEditingController();
  final _pole = TextEditingController();
  final _transformer = TextEditingController();
  final _account = TextEditingController();
  final _customer = TextEditingController();
  final _demand = TextEditingController();
  String? _capturedAt;
  final _picker = ImagePicker();
  final List<XFile> _photos = [];

  AssetType _assetType = AssetType.pole;
  String _condition = 'Not sure';
  LocationResult? _location;
  bool _busy = false;
  bool _saving = false;

  bool get _editing => widget.original != null;

  @override
  void initState() {
    super.initState();
    final survey = widget.original;
    if (survey == null) return;
    final type = AssetType.values.asNameMap()[survey['asset_type']];
    if (type != null) _assetType = type;
    _idController.text = survey['asset_id']?.toString() ?? '';
    _detailController.text = survey['asset_detail']?.toString() ?? '';
    _notesController.text = survey['notes']?.toString() ?? '';
    final properties = SurveyDatabase.propertiesOf(survey);
    _feeder.text = properties['feeder_code']?.toString() ?? '';
    _pole.text = properties['pole_code']?.toString() ?? '';
    _transformer.text = properties['transformer_code']?.toString() ?? '';
    _account.text = properties['account_no']?.toString() ?? '';
    _customer.text = properties['customer_name']?.toString() ?? '';
    _demand.text = properties['contract_demand_kva']?.toString() ?? '';
    _capturedAt = (survey['captured_at'] ?? survey['created_at'])?.toString();
    _condition = survey['condition']?.toString() ?? 'Not sure';
    _location = LocationResult.fromSurvey(survey);
    _photos.addAll(widget.originalPhotoPaths.map((path) => XFile(path)));
  }

  String get _detailLabel => switch (_assetType) {
    AssetType.pole => 'Pole height (m)',
    AssetType.transformer => 'Rated capacity (kVA) *',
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
    _feeder.dispose();
    _pole.dispose();
    _transformer.dispose();
    _account.dispose();
    _customer.dispose();
    _demand.dispose();
    super.dispose();
  }

  void _message(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context)
        .showSnackBar(SnackBar(content: Text(message)));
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
    setState(() {
      _location = result;
      _capturedAt = DateTime.now().toUtc().toIso8601String();
    });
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

  Map<String, Object?> _properties() {
    final detail = _detailController.text.trim();
    switch (_assetType) {
      case AssetType.pole:
        return {
          'feeder_code': _feeder.text.trim(),
          'pole_type': 'SPUN_CONCRETE',
          if (detail.isNotEmpty) 'height_meters': double.parse(detail),
        };
      case AssetType.transformer:
        return {
          'pole_code': _pole.text.trim(),
          'rated_kva': double.parse(detail),
        };
      case AssetType.meter:
        return {
          'transformer_code': _transformer.text.trim(),
          'account_no': _account.text.trim(),
          'customer_name': _customer.text.trim(),
          'contract_demand_kva': double.parse(_demand.text.trim()),
        };
    }
  }

  String? _required(String? value, String label, {int limit = 30}) {
    final text = value?.trim() ?? '';
    if (text.isEmpty) return 'Enter the $label';
    if (text.runes.length > limit) return 'Use at most $limit characters';
    return null;
  }

  Widget _field(TextEditingController controller, String label,
      {int limit = 30}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: TextFormField(
        key: ValueKey(label),
        controller: controller,
        enabled: !_busy,
        autocorrect: false,
        enableSuggestions: false,
        decoration: InputDecoration(labelText: '$label *'),
        validator: (value) => _required(value, label.toLowerCase(), limit: limit),
      ),
    );
  }

  Future<void> _saveSurvey() async {
    if (_busy) return;
    if (_editing && _photos.isEmpty) {
      _message('Please add at least one asset photo.');
      return;
    }
    final invalid = _formKey.currentState!.validateGranularly();
    if (invalid.isNotEmpty) {
      await Scrollable.ensureVisible(
        invalid.first.context,
        duration: const Duration(milliseconds: 250),
        alignment: 0.2,
      );
      return;
    }
    final location = _location;
    if (location == null ||
        !LocationResult.validCoordinates(
          location.latitude,
          location.longitude,
        )) {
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
      final saved = await SurveyDatabase.instance.saveSurvey(
        original: widget.original,
        originalPhotoPaths: widget.originalPhotoPaths,
        survey: {
          'asset_id': _idController.text.trim(),
          'asset_type': _assetType.name,
          'properties_json': jsonEncode(_properties()),
          'captured_at': _capturedAt ?? DateTime.now().toUtc().toIso8601String(),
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
      if (_editing) {
        Navigator.pop(context, saved);
        return;
      }
      _message(
        location.source == 'device_gps'
            ? 'Asset saved on this phone.'
            : 'Demo / review survey saved on this phone.',
      );
      Navigator.pop(context, true);
    } on SurveyChanged {
      _message('This survey changed. Reopen it before editing.');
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
            const Icon(
              Icons.location_on_outlined,
              color: AppTheme.primary,
              size: 32,
            ),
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
              if (location.source == 'device_gps' &&
                  (location.accuracy == null || location.accuracy! > 1.0))
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    'Warning: GPS accuracy exceeds ±1.0 m target. Try moving to an open area for better precision.',
                    style: TextStyle(
                      color: Colors.amber.shade900,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              if (location.source != 'device_gps')
                const Padding(
                  padding: EdgeInsets.only(top: 6),
                  child: Text(
                    'This location will be saved for demo or review.',
                  ),
                ),
            ],
            const SizedBox(height: 12),
            ElevatedButton.icon(
              onPressed: _busy ? null : _openLocationPicker,
              icon: const Icon(Icons.map_outlined),
              label: Text(
                location == null ? 'Select Asset Location' : 'Change Location',
              ),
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
        appBar: AppBar(
          title: Text(_editing ? 'Edit Survey' : 'New Asset Survey'),
        ),
        body: SafeArea(
          child: Form(
            key: _formKey,
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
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
                      DropdownMenuItem(
                        value: AssetType.pole,
                        child: Text('Spun Concrete Pole'),
                      ),
                      DropdownMenuItem(
                        value: AssetType.transformer,
                        child: Text('Transformer'),
                      ),
                      DropdownMenuItem(
                        value: AssetType.meter,
                        child: Text('Meter'),
                      ),
                    ],
                    onChanged: _busy
                        ? null
                        : (value) {
                            if (value == null || value == _assetType) return;
                            setState(() {
                              _assetType = value;
                              if (!_editing) _idController.clear();
                              _detailController.clear();
                              _feeder.clear();
                              _pole.clear();
                              _transformer.clear();
                              _account.clear();
                              _customer.clear();
                              _demand.clear();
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
                    validator: (value) => _required(value, 'asset ID'),
                  ),
                  const SizedBox(height: 16),
                  if (_assetType == AssetType.pole)
                    _field(_feeder, 'Feeder code'),
                  if (_assetType == AssetType.transformer)
                    _field(_pole, 'Pole code'),
                  if (_assetType == AssetType.meter) ...[
                    _field(_transformer, 'Transformer code'),
                    _field(_account, 'Account number'),
                    _field(_customer, 'Customer name', limit: 100),
                    Padding(
                      padding: const EdgeInsets.only(bottom: 16),
                      child: TextFormField(
                        key: const ValueKey('contract_demand_kva'),
                        controller: _demand,
                        enabled: !_busy,
                        keyboardType: const TextInputType.numberWithOptions(
                          decimal: true,
                        ),
                        decoration: const InputDecoration(
                          labelText: 'Contract demand (kVA) *',
                        ),
                        validator: (value) {
                          final text = value?.trim() ?? '';
                          if (text.isEmpty) {
                            return 'Enter the contract demand in kVA';
                          }
                          final number = double.tryParse(text);
                          if (number == null || !number.isFinite || number <= 0) {
                            return 'Enter a valid positive number';
                          }
                          return null;
                        },
                      ),
                    ),
                  ],
                  TextFormField(
                    key: ValueKey(_assetType),
                    controller: _detailController,
                    enabled: !_busy,
                    keyboardType: _assetType == AssetType.meter
                        ? TextInputType.text
                        : const TextInputType.numberWithOptions(decimal: true),
                    decoration: InputDecoration(labelText: _detailLabel),
                    validator: (value) {
                      if (_assetType == AssetType.meter) return null;
                      final text = value?.trim() ?? '';
                      if (text.isEmpty) {
                        return _assetType == AssetType.transformer
                            ? 'Enter the rated capacity in kVA'
                            : null;
                      }
                      final number = double.tryParse(text);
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
                    items: {'Good', 'Damaged', 'Not sure', _condition}
                        .map(
                          (condition) => DropdownMenuItem(
                            value: condition,
                            child: Text(condition),
                          ),
                        )
                        .toList(),
                    onChanged: _busy
                        ? null
                        : (value) {
                            if (value != null) {
                              setState(() => _condition = value);
                            }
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
                          onPressed: _busy
                              ? null
                              : () => _pickPhoto(ImageSource.camera),
                          icon: const Icon(Icons.camera_alt_outlined),
                          label: const Text('Camera'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: _busy
                              ? null
                              : () => _pickPhoto(ImageSource.gallery),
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
                    decoration: const InputDecoration(
                      hintText: 'Enter observations (optional)',
                    ),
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
                        Expanded(
                          child: Text(
                            'The new asset fields and photos stay on this phone. Test sync sends basic survey details only.',
                          ),
                        ),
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
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(strokeWidth: 2),
                            )
                          : const Icon(Icons.save_outlined),
                      label: Text(
                        _busy
                            ? 'Please wait...'
                            : (_editing ? 'Save Changes' : 'Save Asset'),
                      ),
                    ),
                  ),
                  const SizedBox(height: 20),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}