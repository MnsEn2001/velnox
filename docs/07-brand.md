# Brand integration
ชื่อบริษัทและผลิตภัณฑ์: Velnox (ชื่อทางกฎหมายยังต้องตรวจและจดทะเบียน)
Source of truth: `velnox-logo-pack/` จากเจ้าของ (ส่งเป็นโฟลเดอร์ ไม่ใช่ `.zip`); ห้ามสร้างโลโก้แทนโดยพลการ
ตรวจ archive path traversal, symlink, size, malware; extract ไป staging; inventory filename, dimensions, format, SHA256; ตรวจสิทธิ์ฟอนต์และภาพ
Map: primary wordmark, symbol, monochrome, light/dark, Android adaptive foreground/background/monochrome, iOS AppIcon, favicon, PWA 192/512 maskable, splash, social preview, email/invoice logo
ดึงสีจาก brand guide ถ้ามี; ถ้าไม่มีให้เสนอ palette เพื่ออนุมัติ; design tokens semantic; ห้ามยืดโลโก้หรือเปลี่ยนสีเอง
Release gate: ทุก app/web ใช้ asset ที่ได้รับอนุมัติ; ตรวจ dark/light, icon cropping, contrast, store listing screenshots
สถานะ: ได้รับแพ็กที่ `velnox-logo-pack/` แล้ว — แอป Flutter ใช้โลโก้ horizontal light (PNG จากแพ็ก) และสีจาก brand guidelines (`tokens.dart`); app icons/favicon/social ยังรอติดตั้งเมื่อมี platform folders และ web apps (ดู `assets/brand/inventory.md`)
