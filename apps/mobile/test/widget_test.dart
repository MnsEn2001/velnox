import "dart:async";

import "package:flutter/material.dart";
import "package:flutter_test/flutter_test.dart";
import "package:velnox/src/app.dart";
import "package:velnox/src/core/health_api.dart";
import "package:velnox/src/theme/tokens.dart";

class _FakeHealthApi implements HealthApi {
  _FakeHealthApi(this.responses);

  final List<FutureOr<HealthStatus> Function()> responses;
  int calls = 0;

  @override
  Future<HealthStatus> fetch() async {
    final index = calls < responses.length ? calls : responses.length - 1;
    calls++;
    return responses[index]();
  }
}

HealthStatus _ok() =>
    const HealthStatus(status: "ok", service: "velnox-api", env: "staging");

void main() {
  testWidgets("แสดงโลโก้ Velnox จาก velnox-logo-pack และสถานะปกติจาก API",
      (tester) async {
    final completer = Completer<HealthStatus>();
    final api = _FakeHealthApi([() => completer.future]);

    await tester.pumpWidget(VelnoxApp(healthApi: api));

    expect(find.byKey(const Key("velnox-wordmark")), findsOneWidget);
    final logo = tester.widget<Image>(find.byKey(const Key("velnox-wordmark")));
    expect(
      (logo.image as AssetImage).assetName,
      VelnoxTokens.horizontalLightLogoAsset,
    );
    expect(
      VelnoxTokens.horizontalLightLogoAsset,
      "assets/brand/velnox-horizontal-light-1200.png",
    );
    expect(find.byKey(const Key("health-loading")), findsOneWidget);

    completer.complete(_ok());
    await tester.pumpAndSettle();

    expect(find.byKey(const Key("health-ok")), findsOneWidget);
    expect(find.text("ระบบทำงานปกติ"), findsOneWidget);
    expect(find.text("velnox-api • staging"), findsOneWidget);
    expect(api.calls, 1);
  });

  testWidgets("แสดงข้อความ error และกดลองใหม่แล้วกลับมาปกติ", (tester) async {
    final api = _FakeHealthApi([
      () => throw const HealthApiException("network_error"),
      _ok,
    ]);

    await tester.pumpWidget(VelnoxApp(healthApi: api));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key("health-error")), findsOneWidget);
    expect(find.text("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้"), findsOneWidget);

    await tester.tap(find.byKey(const Key("health-retry")));
    await tester.pumpAndSettle();

    expect(find.byKey(const Key("health-ok")), findsOneWidget);
    expect(api.calls, 2);
  });

  testWidgets("ใช้ไฟล์โลโก้จาก velnox-logo-pack เท่านั้น", (tester) async {
    final api = _FakeHealthApi([_ok]);

    await tester.pumpWidget(VelnoxApp(healthApi: api));
    await tester.pumpAndSettle();

    final images = tester.widgetList<Image>(find.byType(Image));
    expect(images, hasLength(1));
    expect(
      (images.single.image as AssetImage).assetName,
      "assets/brand/velnox-horizontal-light-1200.png",
    );
  });
}
