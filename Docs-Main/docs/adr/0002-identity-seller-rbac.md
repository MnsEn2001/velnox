# ADR 0002 — Identity, seller และ RBAC (V01-01 design)

- สถานะ: Implemented (foundation slice) — แก้บั๊ก buyer role และ seller owner guard แล้ว; มี integration test แยก แต่ยังไม่ผ่าน typecheck/test และยังไม่รัน migration 0003/0004 กับ DB จริง
- ที่มา: Docs-Main/docs/04-permissions.md, Docs-Main/docs/modules/auth.md, packages/business-core/src/permissions.ts, database/migrations/0002_identity_foundation.sql

## บริบท
Foundation slice แรกมี register/login/refresh/logout, session rotation + reuse detection, consent และตาราง audit/outbox/idempotency แล้ว แต่ยังขาดการยืนยันอีเมล/เบอร์โทร, รีเซ็ตรหัสผ่าน, เพิ่ม/เพิกถอน session, consent หลายเวอร์ชัน, MFA สำหรับ admin และงานฝั่งร้านค้า (seller) ตาม M-* ใน Docs-Main/roadmap/tasks.csv

## การตัดสินใจ

### Identity (ต่อจาก 0002)
1. **ยืนยันอีเมล/เบอร์โทร**: token/OTP สุ่ม เก็บเฉพาะ hash (SHA-256/HMAC) พร้อม `expires_at`, `consumed_at`, `attempts`; token เก่าที่ยังไม่ใช้ถูกยกเลิกเมื่อขอใหม่; ส่งผ่าน outbox event (`auth.email_verification_requested`, `auth.phone_verification_requested`) ไม่ log ค่า token/OTP และไม่ส่ง plaintext กลับ client
2. **รีเซ็ตรหัสผ่าน**: `POST /v1/auth/password/forgot` ตอบ `202 accepted` เสมอเหมือน register (ห้าม enumeration); reset token single-use อายุ 30 นาที; เมื่อ reset สำเร็จให้ revoke ทุก session ของ user และเขียน audit
3. **Session management**: `GET /v1/auth/sessions`, `DELETE /v1/auth/sessions/:id`, `POST /v1/auth/sessions/revoke-all` — ผู้ใช้เห็น/เพิกถอนได้เฉพาะ session ของตน; admin ใช้ permission `session.revoke` และต้องมี audit
4. **Consent version**: เก็บ `(user_id, consent_type, version, granted_at, revoked_at)`; `POST /v1/auth/consents` เพิ่มเวอร์ชันใหม่, `GET /v1/auth/consents` ดูของตน; consent_type จำกัด whitelist (`terms`, `privacy`, `marketing`)
5. **MFA admin (TOTP)**: enroll → activate → login challenge → verify; secret เก็บแบบเข้ารหัส AES-256-GCM ด้วย key แยก (`MFA_ENCRYPTION_KEY` ถ้าไม่ตั้งให้ derive จาก `JWT_SECRET` ผ่าน HKDF และต้องตั้งใน production); recovery code เก็บแบบ hash ใช้ได้ครั้งเดียว; access token มี claim `mfa` และ `business-core` บังคับ `mfaVerified === true` สำหรับ `superadmin` break-glass อยู่แล้ว
6. **ผู้ถูกระงับ**: login ปฏิเสธแบบ generic; refresh ตรวจ `users.status = 'active'` ซ้ำ; guard ตรวจ session active ทุก request และจะตรวจ status ผู้ใช้เพิ่มเมื่อมี endpoint ที่ต้องใช้สิทธิ์

### Seller
7. **Store lifecycle**: `draft → pending → approved | rejected | suspended | closed` (rejected resubmit ได้, closed เป็น terminal) ใช้ state machine กลางใน `packages/business-core` ห้าม update status ตรงจาก client
8. **การสร้าง/แก้ร้าน**: เฉพาะ owner; สร้างร้านพร้อม `store_members` role `seller_owner`; ยังขายไม่ได้จนกว่า admin อนุมัติ (`store.approve` + superadmin + MFA + reason ตาม `assertBreakGlass`)
9. **Staff invitation**: owner เชิญด้วยอีเมล + role (`seller_catalog_staff`/`seller_fulfillment_staff` เท่านั้น), เก็บ token hash single-use อายุ 7 วัน; ผู้ถูกเชิญต้องล็อกอินด้วยอีเมลที่ตรงกันจึง accept ได้; ถอนสิทธิ์ด้วย `revoked_at`; staff ทุกคนถูกจำกัดด้วย `storeId` ตาม `permissions.ts`
10. **Authorization**: โหลด role/grants จาก DB ทุก request (platform roles จาก `user_roles`, store roles จาก `store_members`) ไม่เชื่อ role จาก client; ใช้ `can`/`assertCan` จาก `@velnox/business-core`; superadmin ต้อง MFA และมี reason ทุกครั้ง
11. **Audit + outbox**: ทุก mutation สำคัญ (verify, reset, revoke, mfa, store status, invite, accept) เขียน `audit_log` และ event ที่เกี่ยวข้องใน transaction เดียวกัน

### เอกสาร/ข้อมูลอ่อนไหว
12. ยังไม่รับไฟล์ KYC หรือเลขบัญชีธนาคารตรงเข้า DB — จะทำผ่าน R2 signed upload + tokenization ของ PSP ใน slice ถัดไป (ดู Docs-Main/docs/14-cloudflare.md ข้อ 5)

## สัญญา API ที่จะเพิ่ม (รอบ implement ถัดไป)
- `POST /v1/auth/email/verify/request`, `POST /v1/auth/email/verify/confirm`
- `POST /v1/auth/phone/verify/request`, `POST /v1/auth/phone/verify/confirm`
- `POST /v1/auth/password/forgot`, `POST /v1/auth/password/reset`
- `GET /v1/auth/sessions`, `DELETE /v1/auth/sessions/{id}`, `POST /v1/auth/sessions/revoke-all`
- `GET /v1/auth/consents`, `POST /v1/auth/consents`
- `POST /v1/auth/mfa/enroll`, `POST /v1/auth/mfa/activate`, `POST /v1/auth/mfa/verify`, `POST /v1/auth/mfa/disable`
- `POST /v1/seller/stores`, `GET /v1/seller/stores`, `GET /v1/seller/stores/{id}`, `POST /v1/seller/stores/{id}/submit`, `POST /v1/seller/stores/{id}/close`
- `GET/POST /v1/seller/stores/{id}/staff/invitations`, `DELETE /v1/seller/stores/{id}/staff/invitations/{invitationId}`, `POST /v1/seller/invitations/accept`, `DELETE /v1/seller/stores/{id}/staff/{userId}`
- `POST /v1/admin/stores/{id}/approve`, `/reject`, `/suspend`, `/reinstate`

## ตารางที่จะเพิ่ม (migration 0003)
`email_verification_tokens`, `phone_verification_codes`, `password_reset_tokens`, `user_mfa`, `mfa_challenges`, `store_invitations`; ขยาย `stores` (สถานะ draft/rejected/closed, timestamps, approved_by, reason) และ `store_members.revoked_at`

## ผลที่ตามมา / สิ่งที่ยังไม่ยืนยัน
- ยังไม่ได้รัน typecheck, unit test หรือ migration กับ PostgreSQL จริงในสภาพแวดล้อมนี้
- ต้องอัปเดต `contracts/openapi.yaml`, เขียน unit test (นโยบาย OTP/reset/TOTP/state machine) และ integration test กับ DB เมื่อมี runtime/CI
- Rate limit ระดับ endpoint พึ่ง gateway Worker + ตัวนับ attempts ในตาราง; ต้องทดสอบร่วมกับ gateway ใน staging

## อัปเดตหลังรีวิว (แก้บั๊กและเพิ่ม integration test)
- แก้ `AuthService.register` ให้เพิ่ม platform role `buyer` ใน `user_roles` ภายใน transaction เดียวกับการสมัคร และเพิ่ม `database/migrations/0004_identity_buyer_backfill.sql` สำหรับบัญชีเดิม
- `SellerService.acceptInvitation` ปฏิเสธด้วย `CONFLICT` (`store owner membership cannot be changed by invitation`) เมื่อผู้รับเป็น `seller_owner` ของร้านนั้น เพื่อไม่ให้คำเชิญเปลี่ยนหรือลดสิทธิ์เจ้าของ
- เพิ่ม integration test แยกจาก unit test: `services/api/src/identity-role.integration.test.ts` และ `services/api/src/identity-seller.integration.test.ts` พร้อม helper `services/api/src/db-context.ts`, `services/api/src/db-fixtures.ts`
- สคริปต์: `pnpm --filter @velnox/api run test:integration` (หรือ `pnpm run test:integration` จาก root) — ต้องมี `TEST_DATABASE_URL` ที่ชี้ฐานข้อมูลทดสอบซึ่ง apply migration `0001`–`0004` แล้ว; ถ้าไม่ตั้งจะ fail ทันทีและไม่รันข้าม
- ยังไม่ได้รัน typecheck, unit test, integration test หรือ migration `0003`/`0004` กับ PostgreSQL จริง; ยังไม่มี `pnpm-lock.yaml` และ Production ยังปิด
- ข้อจำกัด toolchain: workflow ตั้ง Node 22 + pnpm 9.15.0 แต่ Orqen runtime ที่ติดตั้งรอบก่อนเป็น Node v24.19.0 + pnpm 10.11.0 — ต้องตัดสินใจ pin หรืออัปเดต CI ให้ตรงกันก่อนสร้าง lockfile
