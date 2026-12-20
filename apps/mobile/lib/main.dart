import "package:flutter/material.dart";

import "src/app.dart";
import "src/core/health_api.dart";

/// URL ของ API ถูกกำหนดตอน build ผ่าน --dart-define=VELNOX_API_BASE_URL=https://...
/// ค่าเริ่มต้นชี้ไปที่ gateway dev ในเครื่อง (wrangler dev) สำหรับ Android emulator
const String _apiBaseUrl = String.fromEnvironment(
  "VELNOX_API_BASE_URL",
  defaultValue: "http://10.0.2.2:8787",
);

void main() {
  runApp(VelnoxApp(healthApi: HttpHealthApi(baseUrl: Uri.parse(_apiBaseUrl))));
}
