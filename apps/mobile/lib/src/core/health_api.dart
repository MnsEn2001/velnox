import "dart:async";
import "dart:convert";

import "package:http/http.dart" as http;

/// ผลลัพธ์จาก GET /v1/health/ready ของ Velnox API
class HealthStatus {
  const HealthStatus(
      {required this.status, required this.service, required this.env});

  final String status;
  final String service;
  final String env;

  bool get isOk => status == "ok";
}

class HealthApiException implements Exception {
  const HealthApiException(this.message);

  final String message;

  @override
  String toString() => "HealthApiException: $message";
}

abstract interface class HealthApi {
  Future<HealthStatus> fetch();
}

/// เรียก API จริงผ่าน HTTP; baseUrl ต้องเป็น URL ของ gateway/API เท่านั้น
class HttpHealthApi implements HealthApi {
  HttpHealthApi(
      {required this.baseUrl,
      http.Client? client,
      this.timeout = const Duration(seconds: 8)})
      : _client = client ?? http.Client();

  final Uri baseUrl;
  final Duration timeout;
  final http.Client _client;

  @override
  Future<HealthStatus> fetch() async {
    final uri = baseUrl.resolve("/v1/health/ready");
    final http.Response response;
    try {
      response = await _client.get(uri,
          headers: const {"accept": "application/json"}).timeout(timeout);
    } on TimeoutException {
      throw const HealthApiException("timeout");
    } on Exception {
      throw const HealthApiException("network_error");
    }
    if (response.statusCode != 200) {
      throw HealthApiException("unexpected_status_${response.statusCode}");
    }
    final Object? decoded;
    try {
      decoded = jsonDecode(response.body);
    } on FormatException {
      throw const HealthApiException("invalid_json");
    }
    if (decoded is! Map<String, dynamic>) {
      throw const HealthApiException("invalid_payload");
    }
    final status = decoded["status"];
    final service = decoded["service"];
    final env = decoded["env"];
    if (status != "ok" ||
        service != "velnox-api" ||
        env is! String ||
        decoded["db"] != "up") {
      throw const HealthApiException("invalid_payload");
    }
    return HealthStatus(status: "ok", service: "velnox-api", env: env);
  }

  void close() => _client.close();
}
