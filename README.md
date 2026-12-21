# Velnox — Master Project Blueprint v1.1 — Cloudflare Infrastructure Edition
แผนแม่บทภาษาไทยสำหรับ AI Agent ไม่ใช่ระบบที่ deploy แล้ว
เริ่มจาก AGENTS.md → Docs-Main/docs/01-product.md → Docs-Main/docs/02-architecture.md → Docs-Main/roadmap/tasks.csv → Docs-Main/docs/12-launch.md
หากมี repository เดิม ให้ตรวจสอบและรักษาโค้ดเดิมก่อนรวมแผนนี้ ห้ามเขียนทับโดยไม่ตรวจสอบ
สมมติฐาน: เปิดตลาดประเทศไทยก่อน ภาษาไทย/อังกฤษ สกุล THB สินค้าทั่วไปแบบหลายร้านค้า Android ก่อน iOS ตามมา เว็บไซต์ responsive ทุกระบบ
ใช้โลโก้และองค์ประกอบแบรนด์จาก `velnox-logo-pack/` ของเจ้าของเท่านั้น (ได้รับเป็นโฟลเดอร์แล้ว; ดู `assets/brand/inventory.md`)
ไฟล์ schema และ API เป็นสัญญาเริ่มต้น ต้องขยายและทดสอบก่อน production

## ข้อกำหนด v1.1 (มีผลเหนือข้อความเดิมที่ขัดกัน)
อ่าน Docs-Main/docs/14-cloudflare.md ถึง Docs-Main/docs/20-release-gates.md และ infrastructure/cloudflare/README.md ก่อนเริ่ม V00-01. ใช้ Cloudflare-first ตาม architecture v1.1; Redis/BullMQ, NestJS และ Meilisearch ต้องมี runtime ที่รองรับจริง. ห้ามสร้าง workflow deploy production โดยไม่มี approval. ไฟล์ templates เป็นตัวอย่างที่ต้องเติม resource IDs และทดสอบ ไม่ใช่ระบบ deploy สำเร็จแล้ว.

เอกสาร/แผนงาน: [Docs-Main](Docs-Main/) • [แผนลงมือ](Docs-Main/IMPLEMENTATION-TH.md) • [ธีม v2.0](Docs-Main/docs/VELNOX_DESIGN_THEME.md)
