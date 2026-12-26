import 'dart:convert';

import 'package:material_ui/material_ui.dart';
import 'package:image_picker/image_picker.dart';

import '../models/asset.dart';
import '../models/location_result.dart';
import '../models/survey_record.dart';
import '../database/survey_database.dart';
import '../theme/app_theme.dart';
import '../widgets/asset_capture_widgets.dart';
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
        final status = mapPoleConditionToStatus(_condition);
        return {
          'feeder_code': _feeder.text.trim(),
          'pole_type': 'SPUN_CONCRETE',
          if (detail.isNotEmpty) 'height_meters': double.parse(detail),
          statusPropertyKey: ?status,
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
                  const CaptureSectionHeading('Asset details'),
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
                  CaptureAssetFields(
                    assetType: _assetType,
                    busy: _busy,
                    feeder: _feeder,
                    pole: _pole,
                    transformer: _transformer,
                    account: _account,
                    customer: _customer,
                    demand: _demand,
                    detail: _detailController,
                    detailLabel: _detailLabel,
                    requiredValidator: _required,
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
                  const CaptureSectionHeading('Asset location *'),
                  const SizedBox(height: 12),
                  CaptureLocationCard(
                    location: _location,
                    busy: _busy,
                    onPickLocation: _openLocationPicker,
                  ),
                  const SizedBox(height: 24),
                  const CaptureSectionHeading('Asset photos *'),
                  const SizedBox(height: 12),
                  CapturePhotosSection(
                    photos: _photos,
                    busy: _busy,
                    onPickPhoto: _pickPhoto,
                    onRemovePhoto: (photo) =>
                        setState(() => _photos.remove(photo)),
                  ),
                  const SizedBox(height: 24),
                  const CaptureSectionHeading('Additional notes'),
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