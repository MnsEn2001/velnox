# Staging และบริการที่เชื่อม
- Neon `velnox-staging`: PostgreSQL แยก ไม่ clone ข้อมูลลูกค้าและไม่แก้ `velnox-database` เดิม. ใช้ migration แบบมี checksum; fixture สังเคราะห์เท่านั้น. Secret สำหรับ Worker อ่านเฉพาะ public catalog projection ไม่ให้จัดการฐานและไม่ให้เข้า users.
- Cloudflare Pages: VelShop, VelSeller และ VelCenter แยกสามโปรเจกต์; Worker เดิมเก็บเป็น fallback. ดู [คู่มือ Pages และ Workers](../runbooks/pages-workers-staging.md). API catalog แยกจาก Nest API ที่จัดการร้าน/บริษัท. ระบบ Seller/Company ต้องอยู่หลัง auth/MFA/RBAC และ gateway; ยังไม่ deploy เส้นทางจัดการใน read-only Worker.
- Stripe ใช้ Velnox Sandbox. เมื่อสร้าง order flow ให้ทดสอบคำนวณราคาที่ server และรับผลจาก webhook ที่ยืนยันแล้วแบบกันซ้ำ ไม่ใช้หน้า success เป็นหลักฐานรับเงิน. ห้ามใช้ live mode จนเจ้าของอนุมัติ.
- รูป: เตรียม R2 private staging + upload URL อายุสั้น; ตรวจสิทธิ์ของร้าน MIME ขนาด เนื้อไฟล์ คีย์ และสถานะก่อนเผยแพร่ ไม่เผย uploads ดิบ.
- คลิป: Stream Direct Creator Upload จำกัดขนาด/เวลา/อายุ ให้ server ตรวจ ready + review ก่อนเปิด play.
- ไลฟ์: สร้าง input ต่อร้านที่ได้รับอนุญาต แยก ingest secret จาก playback URL มีปิดไลฟ์/รายงาน/กำกับและตรวจ replay retention. ต้องทดสอบเริ่ม–หยุดส่งและผู้ชมจริงก่อนนับว่าผ่าน.
- R2 และ Stream ยังไม่เปิดในบัญชีนี้ตามผลตรวจ Cloudflare. ห้ามเปิด billing หรือซื้อบริการโดยไม่ยืนยัน. ดู [R2 upload](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) และ [Stream](https://developers.cloudflare.com/stream/).
