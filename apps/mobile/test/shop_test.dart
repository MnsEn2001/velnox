import "package:flutter/material.dart";
import "package:flutter/services.dart";
import "package:flutter_test/flutter_test.dart";
import "package:velnox/src/features/shop/shop.dart";

void main() {
  testWidgets("preview storefront filters, opens a product and adds to cart",
      (tester) async {
    await tester.pumpWidget(const ShopApp(preview: true, origin: ""));
    await tester.pumpAndSettle();
    expect(find.text("ช้อปในแบบของคุณ"), findsOneWidget);
    await tester.tap(find.widgetWithText(ChoiceChip, "ไอที"));
    await tester.pumpAndSettle();
    expect(find.text("Sound Loop หูฟังไร้สาย"), findsOneWidget);
    expect(find.text("Metro Carry กระเป๋าสะพาย"), findsNothing);
    await tester.ensureVisible(find.text("Sound Loop หูฟังไร้สาย"));
    await tester.pumpAndSettle();
    await tester.tap(find.text("Sound Loop หูฟังไร้สาย"));
    await tester.pumpAndSettle();
    await tester.tap(find.text("เพิ่มลงตะกร้า"));
    await tester.pumpAndSettle();
    expect(find.text("ตะกร้าของฉัน"), findsOneWidget);
    expect(find.text("ยอดสินค้า ฿899"), findsOneWidget);
  });

  testWidgets("unconfigured live app never silently shows demo products",
      (tester) async {
    await tester.pumpWidget(const ShopApp(preview: false, origin: ""));
    await tester.pumpAndSettle();
    expect(find.text("ยังไม่ได้เชื่อม API แค็ตตาล็อก"), findsOneWidget);
    expect(find.text("Sound Loop หูฟังไร้สาย"), findsNothing);
  });
  for (final size in const [
    Size(320, 640),
    Size(360, 800),
    Size(430, 932),
    Size(768, 1024),
    Size(844, 390),
    Size(1280, 800)
  ]) {
    testWidgets("no overflow at ${size.width} x ${size.height}",
        (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = size;
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      tester.platformDispatcher.textScaleFactorTestValue = 1.25;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      rootBundle.evict("assets/shop/catalog.json");
      await tester.pumpWidget(const ShopApp(preview: true, origin: ""));
      await tester.pump(const Duration(milliseconds: 550));
      await tester.pump();
      expect(find.byType(NavigationBar), findsOneWidget);
      expect(find.byType(TextField), findsOneWidget);
      if (find.text("สินค้าแนะนำ").evaluate().isEmpty) {
        final vertical = find
            .descendant(
              of: find.byType(CustomScrollView),
              matching: find.byWidgetPredicate((w) =>
                  w is Scrollable && w.axisDirection == AxisDirection.down),
            )
            .first;
        await tester.scrollUntilVisible(find.text("สินค้าแนะนำ"), 150,
            scrollable: vertical, maxScrolls: 8);
      }
      expect(find.text("สินค้าแนะนำ"), findsOneWidget);
      expect(tester.takeException(), isNull);
      await tester.tap(find.descendant(
          of: find.byType(NavigationBar), matching: find.text("ตะกร้า")));
      await tester.pumpAndSettle();
      expect(find.text("ตะกร้าของฉัน"), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
}
