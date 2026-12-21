# VelShop: สอบถามร้านค้าใน staging

ระบบข้อความส่วนตัวเชื่อมบัญชีผู้ซื้อกับร้านเจ้าของสินค้า ไม่ใช่ประวัติกิจกรรมที่เก็บในเบราว์เซอร์ คนละส่วนจากกัน ผู้ซื้อเปิดรายละเอียดสินค้าที่เผยแพร่ → สอบถามร้านค้า → ส่งข้อความ → เปิดข้อความเพื่ออ่านคำตอบ ร้านเจ้าของและพนักงานแค็ตตาล็อกอ่านและตอบผ่าน API ของร้านเท่านั้น

## สภาพแวดล้อม

- เลือกฐานข้อมูล staging ที่ได้รับอนุญาตและรัน migration 0020 ก่อนทดสอบ แยกจากข้อมูลจริง
- ใช้ API แบบเต็มที่มี gateway และ RBAC เดิม; ตั้ง `APP_ENV=staging` และ `INQUIRIES_STAGING=1` เฉพาะในระบบควบคุม ห้ามเพิ่มเส้นทางนี้เข้า public catalog Worker หรือ auth-only issuer
- สำหรับ Shop ใน staging ที่ยืนยันเซสชันจริงแล้วเท่านั้น: `NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT=1`, `NEXT_PUBLIC_VELNOX_BUYER_INQUIRIES=1`, commerce API HTTPS ที่ไม่ใช่ catalog origin. Canonical Pages ปิดการตั้งค่านี้โดยตั้งใจ
- ข้อความเป็นข้อความธรรมดา ไม่ส่งอีเมล ไม่ส่ง push ไม่แนบไฟล์ และไม่เขียนลง localStorage ไม่มีแสดงสถานะอ่านหรือส่งแบบเรียลไทม์; ผู้ซื้อกดรีเฟรชในห้อง
- ก่อนเปิดให้ผู้ใช้จริง: ต้องมี private origin ที่ได้รับอนุมัติ, การทำ rate limit ตามบัญชี/ร้าน, รายงาน/บล็อกและจัดการสแปม, การลบข้อมูลตามนโยบาย และหน้าร้านสำหรับตอบข้อความ

## ตรวจด้วยข้อมูลจำลองในฐานจริงแบบทิ้งได้

`bash scripts/verify-inquiry-local.sh` สำหรับ API และสิทธิ์ข้ามผู้ซื้อ/ร้าน; `VELNOX_QA_INQUIRY_BROWSER=1 bash scripts/verify-commerce-local.sh` สำหรับเส้นทางใน Chromium ผ่าน gateway HTTPS, Nest, PostgreSQL (กำหนด `VELNOX_QA_PG_BIN` และ Chromium/Playwright ก่อนตาม commerce runbook). ไม่มีการติดต่อ Cloudflare, Stripe หรือผู้ให้บริการขนส่งในเทสต์นี้
