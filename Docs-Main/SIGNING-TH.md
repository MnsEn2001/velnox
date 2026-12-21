# ติดตั้ง Velnox ทับแอปเดิม

**ใช้คีย์/บัญชี Velnox เท่านั้น ไม่ใช้ keystore ของ Orqen ไม่สร้างคีย์แทนเอง และไม่เก็บรหัสผ่านหรือไฟล์คีย์ใน Git, ZIP หรือแชต**

## Android
ตรวจ package name, certificate SHA-256 และ versionCode จาก APK เดิมที่เชื่อถือได้ ถ้าแอปติดตั้งจาก Google Play และใช้ Play App Signing ให้ตรวจ *app signing certificate* ไม่ใช่แค่ upload certificate; APK ที่เซ็นคนละใบติดตั้งทับไม่ได้ คง application ID เดิม และให้ versionCode ใหม่สูงกว่าไฟล์ที่ติดตั้งอยู่

Gradle release ตรวจค่าจาก environment: `VELNOX_ANDROID_APPLICATION_ID`, `VELNOX_ANDROID_CERT_SHA256`, `VELNOX_INSTALLED_ANDROID_VERSION_CODE` จากหลักฐาน APK เดิม และ `VELNOX_ANDROID_KEYSTORE_PATH`, `VELNOX_ANDROID_STORE_PASSWORD`, `VELNOX_ANDROID_KEY_ALIAS`, `VELNOX_ANDROID_KEY_PASSWORD` จาก vault ที่เจ้าของควบคุม (`VELNOX_ANDROID_KEYSTORE_TYPE`: PKCS12 โดยปริยาย, เปลี่ยนเป็น JKS เมื่อเป็นชนิดไฟล์เดิม) หลังบิลด์ตรวจ APK ด้วย `apksigner verify --print-certs` และทดสอบกดติดตั้งทับบนเครื่องจริงพร้อมเปิดข้อมูลแอปเดิมก่อนส่งต่อ

Preview ใช้ application ID ลงท้าย `.preview` เซ็น debug เพื่อไม่ชนหรือติดตั้งทับแอปเดิม ไม่ใช่ไฟล์สำหรับปล่อยจริง

## iOS
ใช้ Bundle ID และ Apple Developer Team/ App Store Connect record ของ Velnox เดิม คง entitlements ที่เกี่ยวกับ keychain และ capabilities ที่ใช้ และเพิ่ม build number ตามช่องทางเดิม เซ็นกับ provisioning profile ที่ตรงกับทีมและ Bundle ID ถ้าใบเซ็นหมดอายุ ต้องต่อใบเซ็นกับทีมเดิม ไม่ย้ายทีม ไม่เปลี่ยน Bundle ID และไม่สร้าง record ใหม่ ใช้ TestFlight เดิมเพื่อทดสอบอัปเดตบน iPhone; simulator build ไม่สามารถติดตั้งบน iPhone

เก็บ private keys ใน vault/Apple signing tooling ของทีมเจ้าของ พร้อม backup เข้ารหัสและสิทธิ์จำกัด บันทึกในโค้ดได้เฉพาะค่าระบุตัวตนและ fingerprint ที่ยืนยันแล้ว รอบนี้ยังไม่พบ Velnox APK เดิม/ข้อมูลเซ็น iOS เดิม จึงยังไม่ตั้งค่าคีย์จริงหรือรับรองการติดตั้งทับ
