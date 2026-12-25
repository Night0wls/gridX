import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:image_picker/image_picker.dart';

import '../models/asset.dart';
import '../models/location_result.dart';
import '../theme/app_theme.dart';

class CaptureSectionHeading extends StatelessWidget {
  final String title;

  const CaptureSectionHeading(this.title, {super.key});

  @override
  Widget build(BuildContext context) {
    return Text(
      title,
      style: const TextStyle(
        fontSize: 16,
        fontWeight: FontWeight.bold,
        color: AppTheme.navy,
      ),
    );
  }
}

class CaptureAssetFields extends StatelessWidget {
  final AssetType assetType;
  final bool busy;
  final TextEditingController feeder;
  final TextEditingController pole;
  final TextEditingController transformer;
  final TextEditingController account;
  final TextEditingController customer;
  final TextEditingController demand;
  final TextEditingController detail;
  final String detailLabel;
  final String? Function(String? value, String label, {int limit}) requiredValidator;

  const CaptureAssetFields({
    super.key,
    required this.assetType,
    required this.busy,
    required this.feeder,
    required this.pole,
    required this.transformer,
    required this.account,
    required this.customer,
    required this.demand,
    required this.detail,
    required this.detailLabel,
    required this.requiredValidator,
  });

  Widget _field(TextEditingController controller, String label,
      {int limit = 30}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: TextFormField(
        key: ValueKey(label),
        controller: controller,
        enabled: !busy,
        autocorrect: false,
        enableSuggestions: false,
        decoration: InputDecoration(labelText: '$label *'),
        validator: (value) =>
            requiredValidator(value, label.toLowerCase(), limit: limit),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (assetType == AssetType.pole) _field(feeder, 'Feeder code'),
        if (assetType == AssetType.transformer) _field(pole, 'Pole code'),
        if (assetType == AssetType.meter) ...[
          _field(transformer, 'Transformer code'),
          _field(account, 'Account number'),
          _field(customer, 'Customer name', limit: 100),
          Padding(
            padding: const EdgeInsets.only(bottom: 16),
            child: TextFormField(
              key: const ValueKey('contract_demand_kva'),
              controller: demand,
              enabled: !busy,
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
          key: ValueKey(assetType),
          controller: detail,
          enabled: !busy,
          keyboardType: assetType == AssetType.meter
              ? TextInputType.text
              : const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(labelText: detailLabel),
          validator: (value) {
            if (assetType == AssetType.meter) return null;
            final text = value?.trim() ?? '';
            if (text.isEmpty) {
              return assetType == AssetType.transformer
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
      ],
    );
  }
}

class CaptureLocationCard extends StatelessWidget {
  final LocationResult? location;
  final bool busy;
  final VoidCallback onPickLocation;

  const CaptureLocationCard({
    super.key,
    required this.location,
    required this.busy,
    required this.onPickLocation,
  });

  @override
  Widget build(BuildContext context) {
    final loc = location;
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
            if (loc == null)
              const Text('Location not captured', textAlign: TextAlign.center)
            else ...[
              Text('Latitude: ${loc.latitude.toStringAsFixed(7)}'),
              Text('Longitude: ${loc.longitude.toStringAsFixed(7)}'),
              Text('Accuracy: ${loc.accuracyLabel}'),
              const SizedBox(height: 8),
              Text(
                loc.sourceLabel,
                style: TextStyle(
                  fontWeight: FontWeight.bold,
                  color: loc.source == 'device_gps'
                      ? Colors.green.shade800
                      : Colors.orange.shade900,
                ),
              ),
              if (loc.source == 'device_gps' &&
                  (loc.accuracy == null || loc.accuracy! > 1.0))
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
              if (loc.source != 'device_gps')
                const Padding(
                  padding: EdgeInsets.only(top: 6),
                  child: Text(
                    'This location will be saved for demo or review.',
                  ),
                ),
            ],
            const SizedBox(height: 12),
            ElevatedButton.icon(
              onPressed: busy ? null : onPickLocation,
              icon: const Icon(Icons.map_outlined),
              label: Text(
                loc == null ? 'Select Asset Location' : 'Change Location',
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class CapturePhotosSection extends StatelessWidget {
  final List<XFile> photos;
  final bool busy;
  final ValueChanged<ImageSource> onPickPhoto;
  final ValueChanged<XFile> onRemovePhoto;

  const CapturePhotosSection({
    super.key,
    required this.photos,
    required this.busy,
    required this.onPickPhoto,
    required this.onRemovePhoto,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: OutlinedButton.icon(
                onPressed: busy ? null : () => onPickPhoto(ImageSource.camera),
                icon: const Icon(Icons.camera_alt_outlined),
                label: const Text('Camera'),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: OutlinedButton.icon(
                onPressed: busy ? null : () => onPickPhoto(ImageSource.gallery),
                icon: const Icon(Icons.photo_library_outlined),
                label: const Text('Gallery'),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Text('${photos.length} photo(s) added'),
        const SizedBox(height: 12),
        Wrap(
          spacing: 12,
          runSpacing: 12,
          children: photos.map((photo) => _photoPreview(photo)).toList(),
        ),
      ],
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
          onPressed: busy ? null : () => onRemovePhoto(photo),
          icon: const Icon(Icons.cancel),
          color: Colors.white,
          style: IconButton.styleFrom(backgroundColor: Colors.black54),
        ),
      ),
    ],
  );
}