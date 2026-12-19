import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:dukkan_mobile/ui/app_ui.dart';

void main() {
  test('Dukkan Ui provides RTL-friendly theme and touch-friendly inputs', () {
    final theme = DukkanUi.theme();
    expect(theme.useMaterial3, isTrue);
    expect(theme.inputDecorationTheme.border?.borderRadius, isNotNull);
    expect(theme.navigationBarTheme.height, 70);
  });

  testWidgets('empty state renders title, message and action', (tester) async {
    await tester.pumpWidget(const MaterialApp(
      home: Scaffold(
        body: DukkanEmptyState(
          icon: Icons.shopping_basket_outlined,
          title: 'الفاتورة فارغة',
          message: 'اختر صنفًا',
          action: Text('متابعة'),
        ),
      ),
    ));

    expect(find.text('الفاتورة فارغة'), findsOneWidget);
    expect(find.text('اختر صنفًا'), findsOneWidget);
    expect(find.text('متابعة'), findsOneWidget);
  });

  testWidgets('status banner exposes close action', (tester) async {
    var closed = false;
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: DukkanStatusBanner(
          message: 'تم حفظ الفاتورة',
          icon: Icons.check_circle_outline,
          kind: DukkanStatusKind.success,
          onClose: () => closed = true,
        ),
      ),
    ));

    await tester.tap(find.byIcon(Icons.close));
    expect(closed, isTrue);
  });
}
