import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gridx_mobile/main.dart';

void main() {
  testWidgets('GridX login screen displays correctly',
          (WidgetTester tester) async {
        await tester.pumpWidget(const GridXApp());

        expect(find.text('Welcome to GridX'), findsOneWidget);
        expect(find.text('Username'), findsOneWidget);
        expect(find.text('Password'), findsOneWidget);
        expect(find.text('Log In'), findsOneWidget);

        expect(find.byType(TextFormField), findsNWidgets(2));
      });
}
