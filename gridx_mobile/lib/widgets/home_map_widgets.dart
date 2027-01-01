import 'package:material_ui/material_ui.dart';

class OfflineBanner extends StatelessWidget {
  const OfflineBanner({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      color: const Color(0xFFFFF2DC),
      padding: const EdgeInsets.all(12),
      child: const Row(children: [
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
                'Saved surveys are available. Map tiles may be unavailable.',
                style: TextStyle(fontSize: 12),
              ),
            ],
          ),
        ),
      ]),
    );
  }
}

class AssetFilterBar extends StatelessWidget {
  final String? selectedType;
  final ValueChanged<String?> onSelected;

  const AssetFilterBar({
    super.key,
    required this.selectedType,
    required this.onSelected,
  });

  Widget _chip(String label, String? type) => Padding(
    padding: const EdgeInsets.only(right: 8),
    child: ChoiceChip(
      label: Text(label),
      selected: selectedType == type,
      onSelected: (_) => onSelected(type),
    ),
  );

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.symmetric(horizontal: 12),
      child: Row(children: [
        _chip('All', null),
        _chip('Poles', 'pole'),
        _chip('Transformers', 'transformer'),
        _chip('Meters', 'meter'),
      ]),
    );
  }
}

class AssetLegendRow extends StatelessWidget {
  const AssetLegendRow({super.key});

  Widget _item(Color color, String label, {bool demo = false}) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(
        width: 12,
        height: 12,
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

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 8),
      child: Wrap(spacing: 12, runSpacing: 4, children: [
        _item(const Color(0xFF1769D1), 'Pole'),
        _item(const Color(0xFFEA580C), 'Transformer'),
        _item(const Color(0xFF16A34A), 'Meter'),
        _item(const Color(0xFF64748B), 'Demo / review ring', demo: true),
      ]),
    );
  }
}

class MapNoticeCard extends StatelessWidget {
  final String text;
  final VoidCallback? retry;

  const MapNoticeCard({super.key, required this.text, this.retry});

  @override
  Widget build(BuildContext context) {
    return Positioned(
      top: 8,
      left: 8,
      right: 8,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(children: [
            Expanded(child: Text(text, style: const TextStyle(fontSize: 13))),
            if (retry != null)
              TextButton(onPressed: retry, child: const Text('Retry')),
          ]),
        ),
      ),
    );
  }
}

class AssetSearchBar extends StatelessWidget {
  final TextEditingController controller;
  final bool loading;
  final VoidCallback onSearch;

  const AssetSearchBar({
    super.key,
    required this.controller,
    required this.loading,
    required this.onSearch,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
      child: TextField(
        controller: controller,
        textInputAction: TextInputAction.search,
        onSubmitted: (_) => onSearch(),
        decoration: InputDecoration(
          hintText: 'Search saved asset ID',
          prefixIcon: const Icon(Icons.search),
          suffixIcon: IconButton(
            tooltip: 'Find asset',
            onPressed: loading ? null : onSearch,
            icon: const Icon(Icons.arrow_forward),
          ),
        ),
      ),
    );
  }
}

class DemoToggleBar extends StatelessWidget {
  final bool loading;
  final int visibleCount;
  final bool showDemo;
  final ValueChanged<bool> onChanged;

  const DemoToggleBar({
    super.key,
    required this.loading,
    required this.visibleCount,
    required this.showDemo,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 12),
      child: Row(children: [
        Expanded(
          child: Text(
            loading ? 'Loading surveys…' : '$visibleCount saved surveys shown',
            style: const TextStyle(fontSize: 12),
          ),
        ),
        const Text('Demo / review', style: TextStyle(fontSize: 12)),
        Switch(value: showDemo, onChanged: onChanged),
      ]),
    );
  }
}