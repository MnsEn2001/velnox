import "package:flutter_test/flutter_test.dart";
import "package:http/http.dart" as http;
import "package:http/testing.dart";
import "package:velnox/src/core/health_api.dart";

void main() {
  final base = Uri.parse("https://api.staging.velnox.test");

  test("parse response 200 จาก /v1/health/ready", () async {
    late Uri requested;
    final client = MockClient((request) async {
      requested = request.url;
      return http.Response(
        '{"status":"ok","service":"velnox-api","env":"staging","db":"up","time":"2026-03-01T00:00:00.000Z"}',
        200,
        headers: {"content-type": "application/json"},
      );
    });
    final api = HttpHealthApi(baseUrl: base, client: client);

    final health = await api.fetch();

    expect(requested.toString(),
        "https://api.staging.velnox.test/v1/health/ready");
    expect(health.status, "ok");
    expect(health.service, "velnox-api");
    expect(health.env, "staging");
    expect(health.isOk, isTrue);
  });

  test("throw HealthApiException เมื่อได้ status ที่ไม่ใช่ 200", () async {
    final client = MockClient((request) async =>
        http.Response('{"code":"DEPENDENCY_UNAVAILABLE"}', 503));
    final api = HttpHealthApi(baseUrl: base, client: client);

    await expectLater(
      api.fetch(),
      throwsA(isA<HealthApiException>()
          .having((e) => e.message, "message", "unexpected_status_503")),
    );
  });

  test("throw HealthApiException เมื่อ payload ผิดรูปแบบ", () async {
    final client =
        MockClient((request) async => http.Response("not-json", 200));
    final api = HttpHealthApi(baseUrl: base, client: client);

    await expectLater(
      api.fetch(),
      throwsA(isA<HealthApiException>()
          .having((e) => e.message, "message", "invalid_json")),
    );
  });

  test("throw HealthApiException เมื่อ payload ขาด field บังคับ", () async {
    final client =
        MockClient((request) async => http.Response('{"status":"ok"}', 200));
    final api = HttpHealthApi(baseUrl: base, client: client);

    await expectLater(
      api.fetch(),
      throwsA(isA<HealthApiException>()
          .having((e) => e.message, "message", "invalid_payload")),
    );
  });
}
