import "dart:convert";

import "package:flutter/material.dart";
import "package:http/http.dart" as http;
import "package:http/testing.dart";
import "package:flutter/services.dart";
import "package:flutter_test/flutter_test.dart";
import "package:velnox/src/features/shop/shop.dart";

void main() {
  testWidgets("preview storefront filters, opens a product and adds to cart",
      (tester) async {
    await tester.pumpWidget(const ShopApp(preview: true, origin: ""));
    await tester.pumpAndSettle();
    expect(find.text("ช้อปในแบบของคุณ"), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey("category-tech")));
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

  testWidgets("inline search lives in the header and clear restores browse",
      (tester) async {
    await tester.pumpWidget(const ShopApp(preview: true, origin: ""));
    await tester.pump();
    final search = find.descendant(
        of: find.byType(AppBar), matching: find.byType(TextField));
    expect(search, findsOneWidget);
    expect(find.byTooltip("ล้างคำค้น"), findsNothing);
    await tester.enterText(search, "หัวข้อที่ไม่มีในแค็ตตาล็อก");
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pump();
    expect(find.text("ผลการค้นหา"), findsOneWidget);
    await tester.tap(find.byTooltip("ล้างคำค้น"));
    await tester.pump(const Duration(milliseconds: 300));
    await tester.pump();
    expect(find.text("ช้อปในแบบของคุณ"), findsOneWidget);
  });

  testWidgets("unconfigured live app never silently shows demo products",
      (tester) async {
    await tester.pumpWidget(const ShopApp(preview: false, origin: ""));
    await tester.pumpAndSettle();
    expect(find.text("ยังไม่ได้เชื่อม API แค็ตตาล็อก"), findsOneWidget);
    expect(find.text("Sound Loop หูฟังไร้สาย"), findsNothing);
  });
  testWidgets("connected catalog reads/searches without exposing cart or demo",
      (tester) async {
    const id = "12345678-1234-4234-8234-123456789abc";
    final requests = <Uri>[];
    final methods = <String>[];
    final client = MockClient((request) async {
      requests.add(request.url);
      methods.add(request.method);
      if (requests.length == 1) return http.Response("", 503);
      final data = request.url.path.endsWith(id)
          ? {
              "id": id,
              "variants": [
                {
                  "id": "v1",
                  "sku": "CAT-01",
                  "priceSatang": 19950,
                  "available": true
                }
              ],
            }
          : {
              "items": [
                {
                  "id": id,
                  "title": "เก้าอี้ทดสอบ",
                  "priceSatang": 19950,
                  "available": true,
                  "category": "home"
                }
              ],
            };
      return http.Response.bytes(utf8.encode(jsonEncode(data)), 200);
    });
    await http.runWithClient(() async {
      await tester.pumpWidget(const ShopApp(
          preview: true,
          origin: "https://catalog.example.test",
          catalogOnly: true));
      await tester.pumpAndSettle();
      expect(requests.single.path, "/v1/catalog/products");
      expect(find.text("ยังโหลดสินค้าไม่ได้"), findsOneWidget);
      await tester.ensureVisible(find.text("ลองใหม่"));
      await tester.tap(find.text("ลองใหม่"));
      await tester.pumpAndSettle();
      expect(find.text("ยังโหลดสินค้าไม่ได้"), findsNothing);
      expect(requests.length, 2);
      expect(find.text("ตะกร้า"), findsNothing);
      expect(find.text("ฐานทดสอบ"), findsNothing);
      await tester.enterText(find.byType(TextField), "เก้าอี้");
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pumpAndSettle();
      expect(requests.last.queryParameters["q"], "เก้าอี้");
      await tester.ensureVisible(find.byKey(const ValueKey("category-home")));
      await tester.tap(find.byKey(const ValueKey("category-home")));
      await tester.pumpAndSettle();
      expect(requests.last.queryParameters["category"], "home");
      await tester.ensureVisible(find.text("เก้าอี้ทดสอบ"));
      await tester.tap(find.text("เก้าอี้ทดสอบ"));
      await tester.pumpAndSettle();
      expect(requests.last.path, "/v1/catalog/products/$id");
      expect(find.text("CAT-01"), findsOneWidget);
      expect(find.text("เพิ่มลงตะกร้า"), findsNothing);
      expect(methods.every((method) => method == "GET"), isTrue);
    }, () => client);
  });

  testWidgets("legacy market filters apply and clear, and favorites reopen",
      (tester) async {
    const first = "12345678-1234-4234-8234-123456789abc";
    const second = "22345678-1234-4234-8234-123456789abc";
    final client = MockClient((request) async {
      final data = request.url.path.endsWith(first)
          ? {"id": first, "variants": []}
          : {
              "items": [
                {
                  "id": first,
                  "title": "สินค้าทดสอบราคากลาง",
                  "category": "fashion",
                  "priceSatang": 45900,
                  "available": true
                },
                {
                  "id": second,
                  "title": "สินค้าทดสอบราคาสูง",
                  "category": "tech",
                  "priceSatang": 89900,
                  "available": true
                }
              ]
            };
      return http.Response.bytes(utf8.encode(jsonEncode(data)), 200);
    });
    await http.runWithClient(() async {
      await tester.pumpWidget(const ShopApp(
          preview: false,
          origin: "https://catalog.example.test",
          catalogOnly: true));
      await tester.pumpAndSettle();
      await tester.tap(find.text("ตลาด"));
      await tester.pumpAndSettle();
      await tester.tap(find.text("ตัวกรอง"));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text("฿200–499.99"));
      await tester.tap(find.text("฿200–499.99"));
      await tester.ensureVisible(find.text("แสดงผล"));
      await tester.tap(find.text("แสดงผล"));
      await tester.pumpAndSettle();
      expect(find.widgetWithText(InputChip, "฿200–499.99"), findsOneWidget);
      expect(find.text("สินค้าทดสอบราคาสูง"), findsNothing);
      final item = find.text("สินค้าทดสอบราคากลาง");
      await tester.ensureVisible(item);
      await tester.pumpAndSettle();
      if (item.hitTestable().evaluate().isEmpty) {
        await tester.drag(find.byType(CustomScrollView), const Offset(0, -180));
        await tester.pumpAndSettle();
      }
      await tester.tap(item);
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.text("เก็บในรายการโปรด"));
      await tester.pumpAndSettle();
      await tester.tap(find.text("เก็บในรายการโปรด"));
      await tester.pumpAndSettle();
      expect(find.text("นำออกจากรายการโปรด"), findsOneWidget);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      await tester.tap(find.text("รายการโปรด"));
      await tester.pumpAndSettle();
      expect(item, findsOneWidget);
      await tester.tap(find.byTooltip("นำออกจากรายการโปรด"));
      await tester.pumpAndSettle();
      expect(find.text("ยังไม่มีสินค้าในรายการโปรด"), findsOneWidget);
      await tester.tap(find.text("ตลาด"));
      await tester.pumpAndSettle();
      final chip = tester
          .widget<InputChip>(find.widgetWithText(InputChip, "฿200–499.99"));
      chip.onDeleted!();
      await tester.pumpAndSettle();
      expect(find.widgetWithText(InputChip, "฿200–499.99"), findsNothing);
      expect(tester.takeException(), isNull);
    }, () => client);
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
