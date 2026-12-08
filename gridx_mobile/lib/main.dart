import 'package:material_ui/material_ui.dart';

import 'screens/login_screen.dart';
import 'theme/app_theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const GridXApp());
}

class GridXApp extends StatelessWidget {
  const GridXApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'GridX',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.lightTheme,
      home: const LoginScreen(),
    );
  }
}
