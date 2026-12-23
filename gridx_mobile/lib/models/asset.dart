enum AssetType { pole, transformer, meter }

class GridAsset {
  final String id;
  final AssetType type;
  final double latitude;
  final double longitude;

  const GridAsset({
    required this.id,
    required this.type,
    required this.latitude,
    required this.longitude,
  });

  String get typeName {
    switch (type) {
      case AssetType.pole:
        return 'Spun Concrete Pole';
      case AssetType.transformer:
        return 'Transformer';
      case AssetType.meter:
        return 'Meter';
    }
  }

  String get markerColor {
    switch (type) {
      case AssetType.pole:
        return '#1769D1';
      case AssetType.transformer:
        return '#EA580C';
      case AssetType.meter:
        return '#16A34A';
    }
  }
}
