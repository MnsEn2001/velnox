# ด่านทดสอบซื้อขาย Velnox ในเครื่อง (บัญชี Cloudflare Free)

## วิธีรันซ้ำ
หลังติดตั้ง Node 22, pnpm ตาม lockfile, PostgreSQL ที่มี `initdb`/`pg_ctl`, OpenSSL, Playwright และ Chromium:

```bash
pnpm install --frozen-lockfile
VELNOX_QA_PG_BIN=/path/to/postgresql/bin bash scripts/verify-commerce-local.sh
```

เพิ่ม `VELNOX_QA_ROLE_BROWSER=1` เพื่อทดสอบ VelSeller → VelCenter → แค็ตตาล็อกผู้ซื้อบนฐานที่สี่แยกจาก checkout: ร้านบันทึกร่าง/สต็อกและส่งตรวจ, ผู้ตรวจใช้ MFA และเผยแพร่, และสินค้าไม่ปรากฏต่อผู้ซื้อก่อนอนุมัติ. ชุด HTTP ตรวจทั้ง API และ PostgreSQL view ที่ Worker ใช้ รวมถึงสิทธิ์ข้ามร้าน. การทดสอบ view นี้ไม่ได้ปลดรายการสินค้าที่อนุญาตใน `velnox-api` สาธารณะ.

GitHub Actions `Velnox staging customer journeys` รันจาก `cloudflare-staging` เมื่อส่วนที่เกี่ยวข้องเปลี่ยน. ใช้ PostgreSQL แบบทิ้งได้และ Chrome บน runner; ไม่ใช้ Cloudflare/Neon/Stripe secrets, ไม่เผยแพร่แอป และไม่เปิดรับผู้ใช้จริง.

ถ้าติดตั้ง Playwright นอก workspace ให้ตั้ง `PLAYWRIGHT_MODULE` เป็น path ของโมดูล
และถ้ามี Chromium แบบ package ให้ตั้ง `VELNOX_QA_CHROMIUM_MODULE` ตามคู่มือ [browser QA](checkout-browser-qa.md).
ตั้ง `CHROMIUM_EXECUTABLE` ได้เมื่อใช้ Chrome ที่ติดตั้งไว้แล้ว.
สคริปต์สร้าง PostgreSQL ชั่วคราวของตัวเองที่ 127.0.0.1 พร้อมสามฐานแยกกัน (สี่ฐานเมื่อเปิดทดสอบหน้าร้านและบริษัท)
และลบโฟลเดอร์ที่สร้างเองเมื่อจบ ไม่ใช้ DSN, credentials หรือ Stripe key ที่ตั้งไว้ใน shell

## ลำดับตรวจรับ
1. Compile/typecheck API, ตรวจ OpenAPI และ client contract.
2. ฐานจริง PostgreSQL แบบทิ้งได้ทีละรอบ: migrations, identity/MFA, catalog, cart, quote และ unpaid order.
3. Browser quote-only: ล็อกอิน, ตะกร้าบัญชี, ขอราคาด้วยรหัสไปรษณีย์, เลือกขนส่งเอง, ปัดลงบาทถ้วน, ไม่มีปุ่มสร้างออเดอร์และไม่มีการตัดเงิน.
4. Browser unpaid staging order: ต้องกดสร้างออเดอร์ทดสอบเอง, กดซ้ำถูกจัดเป็นออเดอร์เดียว, ยกเลิกแล้วคืนจำนวนที่จอง. Browser ครอบคลุม 320, 390 และ 1440 px.

**ผ่านในเครื่องครั้งนี้:** OpenAPI 57 operations, PostgreSQL 24 เคส และชุด HTTP role/checkout ผ่าน 5 กลุ่มใน quote-only และ 6 กลุ่มใน unpaid order.
ใช้บริการ API, gateway HTTPS loopback และ PostgreSQL จริง; ตัวเลือกขนส่งมาจาก fixture ที่ตั้งค่า ไม่ได้ขอราคาจากผู้ให้บริการภายนอก.
ไม่มีการ deploy Cloudflare, จองขนส่ง หรือเรียกเก็บเงินผ่าน Stripe.

## ขั้นที่ต้องต่อก่อนทดสอบชำระเงิน
ออเดอร์ทดสอบปัจจุบันจองสต็อก 5 นาที แต่ Stripe-hosted Checkout กำหนด `expires_at` อย่างน้อย 30 นาทีหลังสร้าง
([Stripe: Create a Checkout Session](https://docs.stripe.com/api/checkout/sessions/create)).
จึงห้ามเอาออเดอร์รุ่นนี้ไปเปิด session ชำระเงินตรง ๆ: ลูกค้าอาจชำระหลังของถูกปล่อย.

ตัวตรวจ `planSandboxHostedSession` ผ่าน 6 เทสต์ แยกเป็นข้อกำหนดสำหรับงานถัดไปเท่านั้น ยังไม่ได้ผูกเข้ากับ endpoint:
- มีแต่ sandbox, ออเดอร์ unpaid ที่ยืนยันเจ้าของ, ยอด THB เป็นบาทถ้วนและมากกว่าศูนย์.
- เวลาจองต้องนานพอสำหรับ session และช่วงตรวจยอดก่อนคืนสต็อก. ต้องออกแบบวงจรจองชนิดใหม่สำหรับการชำระ ไม่ยืดหรือแก้ออเดอร์เดิมอัตโนมัติ.
- ต้องตัดสินจาก webhook ที่ตรวจสอบแล้วและยอดตรงกับ snapshot; polling/witness ของ provider ใช้แก้ webhook ช้าหรือไม่แน่ชัดก่อน release.
- ทดสอบสำเร็จ, ปฏิเสธ, ยกเลิก, หมดเวลา, webhook ซ้ำ, webhook มาช้า และการจ่ายชนกับการคืนสต็อก ก่อนส่งผลว่าผ่าน Sandbox.

บัญชี Cloudflare ปัจจุบันยังไม่เปิด Workers Paid ตามที่เจ้าของเลือกระหว่างนี้ ไม่มี protected Commerce API ที่ deploy บน Cloudflare.
