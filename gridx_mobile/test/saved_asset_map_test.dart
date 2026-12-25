import 'package:flutter_test/flutter_test.dart';
import 'package:gridx_mobile/screens/asset_details_screen.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  Future<void> openSurvey(
    WidgetTester tester, {
    required double latitude,
  }) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) {
            return Scaffold(
              body: TextButton(
                onPressed: () async {
                  final id = await Navigator.push<String>(
                    context,
                    MaterialPageRoute(
                      builder: (_) => AssetDetailsScreen(
                        survey: {
                          'id': 'survey-42',
                          'asset_id': 'Pole 42',
                          'asset_type': 'pole',
                          'latitude': latitude,
                          'longitude': 79.86,
                          'accuracy': 1.5,
                          'location_source': 'device_gps',
                        },
                      ),
                    ),
                  );
                  if (context.mounted && id != null) {
                    ScaffoldMessenger.of(context)
                        .showSnackBar(SnackBar(content: Text(id)));
                  }
                },
                child: const Text('Open survey'),
              ),
            );
          },
        ),
      ),
    );
    await tester.tap(find.text('Open survey'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
  }

  testWidgets('Show on map returns the survey ID for the selected asset', (
    tester,
  ) async {
    await openSurvey(tester, latitude: 6.93);
    final button = find.text('Show on map');
    await tester.scrollUntilVisible(button.hitTestable(), 150);
    await tester.pump();
    await tester.tap(button);
    await tester.pumpAndSettle();
    expect(find.text('survey-42'), findsOneWidget);
  });

  testWidgets('a saved survey with invalid coordinates stays readable', (
    tester,
  ) async {
    await openSurvey(tester, latitude: 91);
    final warning = find.text('This survey has no valid map coordinates.');
    await tester.scrollUntilVisible(warning, 200);
    expect(warning, findsOneWidget);
    expect(find.text('Show on map'), findsNothing);
  });
}
