import 'package:material_ui/material_ui.dart';

class AssetCaptureScreen extends StatelessWidget {
  const AssetCaptureScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('New Asset Survey')),
      body: const Center(child: Text('Asset Capture Form')),
    );
  }
}
