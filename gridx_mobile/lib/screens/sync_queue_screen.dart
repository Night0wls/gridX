import 'package:material_ui/material_ui.dart';

class SyncQueueScreen extends StatelessWidget {
  const SyncQueueScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Pending Sync')),
      body: const Center(child: Text('No pending surveys')),
    );
  }
}
