# Progress

## ย้ายพฤติกรรมจากโปรเจกต์เดิม (Velnox staging)
- VelShop: ตะกร้าด้านข้างจากหัวเว็บ, ตะกร้าเต็มหน้าแยกร้านและเลือกสินค้าคำนวณยอดในเครื่อง, เพิ่มแล้วกลับไปเลือกซื้อได้ต่อ, หน้าหมวดเชื่อมตัวกรองตลาด
- VelSeller: สร้างสินค้าแบบหลายตัวเลือกและแก้ข้อมูล ราคา สต็อกฉบับร่าง ผ่าน API เจ้าของร้านก่อนส่งตรวจ
- VelCenter: ประวัติการพิจารณาร้านและสินค้าจากฐานข้อมูลจริง ใช้ MFA และสิทธิ์ audit.read โดยไม่เปิดเผยเหตุผลภายในหรือข้อมูลส่วนตัว
- Flutter: ย้ายตัวกรองราคา/สต็อก การเรียงราคา และรายการโปรดในรอบเปิดแอปเดียว; analyzer และ widget test 18 รายการผ่านบน Flutter 3.27.3 ยังไม่ได้ติดตั้งทดสอบจริง
- หลักฐานเว็บ: Chromium 4 ขนาดใน local QA, PostgreSQL integration 39 เทสต์, OpenAPI 77 operations, ร้านส่งตรวจและหลังบ้านใช้ MFA ดูประวัติที่บันทึกจริง
- บันทึกขั้นตอนและงานที่ยังไม่เทียบเท่าต้นฉบับไว้ใน `Docs-Main/runbooks/legacy-web-parity.md`; ไม่เปลี่ยนฐานจริง ไม่เปิดชำระเงินจริงหรือไลฟ์

## VelShop: ค้นหาและตัดสินใจซื้อ
- คำค้นและตัวกรองอยู่ในลิงก์ตลาด กดย้อนจากรายละเอียดแล้วรักษาคำค้นและรายการที่โหลดไว้ เพิ่มการโหลดทีละหน้าและ retry โดยไม่ทิ้งผลเดิม
- หน้าสินค้าอ่านลำดับได้ชัดขึ้น แถบราคาและเพิ่มลงตะกร้าอยู่ระหว่างเลื่อนบนจอเล็ก สต็อกและราคามาจาก API ไม่สร้างรีวิวจำลอง
- ตรวจ 320/390/768/1440 ด้วย Chromium ใช้ fixture สำหรับ pagination และฐานทดสอบจริงสำหรับ handoff ไปตะกร้าบัญชี; canonical Pages ยังปิดล็อกอิน/ชำระเงินจริง

## หน้าตาเดิมสามเว็บและคำสั่งซื้อฝั่งร้าน
- ยึด ZIP marketplace ของเจ้าของเป็นแนวทาง: ตัวกรอง/ทางไปตะกร้าบัญชีใน VelShop, เมนูและข้อมูลหน้าร้านใน VelSeller, เมนูแยกคิวตรวจใน VelCenter
- เพิ่มรายการคำสั่งซื้อทดสอบแบบอ่านอย่างเดียว แยกสิทธิ์ตามร้าน แสดงยอดและขนส่งของพัสดุนั้น ไม่แสดงข้อมูลผู้ซื้อหรือยอดของร้านอื่น
- รายละเอียดและการตรวจ: `Docs-Main/runbooks/legacy-web-parity.md`; canonical Pages ยังไม่รับรหัสผ่านหรือเปิดออเดอร์จริง

## Store onboarding (Velnox staging)
- VelSeller: สร้างฉบับร่างร้าน, แก้ข้อมูลร้านก่อนส่ง/หลังไม่อนุมัติ, ดูสถานะและเหตุผลการตรวจ, ส่งใหม่ได้ แล้วจัดการสินค้าหลังร้านผ่านการอนุมัติ
- VelCenter: คิวคำขอและเหตุผลการตัดสินแยกจากคิวสินค้า, ต้องมี superadmin + MFA, ห้ามตรวจร้านตัวเอง และตรวจความตรงกันของฉบับคำขอก่อนบันทึก
- วิธีทดสอบและข้อจำกัดการเปิดเว็บ: `Docs-Main/runbooks/three-web-staging-gate.md`; การอนุมัติร้านยังไม่ใช่การอนุมัติเอกสารยืนยันตัวตนหรือเปิดรับเงิน

สถานะล่าสุด (Foundation slice แรก — ยังไม่มีการ deploy และห้ามเปิด Production):
- ยังไม่มีการ build หรือ deploy จริงในสภาพแวดล้อมนี้; ทุกอย่างอยู่ระหว่างพัฒนาและรอทดสอบบน CI/staging
- Production ยังไม่เปิด: ยังไม่ผ่าน gates ทั้งหมดและยังไม่ได้รับอนุมัติจากเจ้าของ
- ได้รับแพ็กโลโก้จากเจ้าของแล้วที่ `velnox-logo-pack/` (โฟลเดอร์) และนำไปใช้ในแอป Flutter แล้ว: โลโก้แนวนอน light + สีจาก brand guidelines

## สิ่งที่สร้างไว้ในรอบนี้
| Task | Status | Commit | Test evidence | Blocker |
|---|---|---|---|---|
| business-core: money, permissions, states, ledger, events, idempotency | implemented (ยังไม่ผ่าน typecheck/test) | ยังไม่มี commit | ยังไม่มี — เครื่องมือไม่รองรับตรวจ .ts และไม่มี shell/runtime ให้รัน vitest | ต้องรัน `pnpm install && pnpm run test` บนเครื่องที่มี Node/pnpm |
| packages/database: migration runner + 0002_identity_foundation.sql | implemented | ยังไม่มี commit | `check_syntax` ผ่านกับ `packages/database/src/migrate.mjs` และ package.json; YAML/JSON parsing เท่านั้น | ยังไม่ได้รันกับ PostgreSQL/Neon จริง |
| services/gateway: Cloudflare Worker (CORS, header sanitize, service token, rate limit, size limit) + tests | implemented (ยังไม่ผ่าน typecheck/test) | ยังไม่มี commit | `check_syntax` ผ่านกับ package.json, tsconfig.json, vitest.config.mjs; ไม่ได้รัน vitest/wrangler | ต้องมี pnpm-lock.yaml, Cloudflare account/token และรัน `pnpm --filter @velnox/gateway run test` |
| services/api: NestJS auth (register/login/refresh rotation + reuse detection/logout + email/phone verify, password reset, sessions, consents, MFA TOTP), RBAC จาก DB, seller/admin modules, health, gateway token middleware, JWT HS256 + tests | implemented (ยังไม่ผ่าน typecheck/test) | ยังไม่มี commit | `check_syntax` ผ่านกับ package.json, tsconfig.json, vitest.config.mjs; ไม่ได้รัน typecheck/vitest และยังไม่ทดสอบกับ DB จริง | ต้องมี pnpm-lock.yaml, PostgreSQL/Neon และรัน `pnpm --filter @velnox/api run test` |
| contracts/openapi.yaml: เพิ่ม /v1/health/ready, /v1/auth/*, /v1/seller/*, /v1/admin/stores/* และ bearerAuth | implemented | ยังไม่มี commit | `check_syntax` ผ่านกับ contracts/openapi.yaml (YAML structure only); ยังไม่ได้รัน `node scripts/openapi-check.mjs` | ต้องรัน openapi check บนเครื่องที่มี Node |
| GitHub Actions workflows (9 ไฟล์) | เก็บที่ `infrastructure/github/workflows/` | ยังไม่มี commit | `check_syntax` ผ่านทุกไฟล์ (YAML structure only) | เครื่องมือเขียน protected dot path `.github` ไม่ได้ — เจ้าของต้องคัดลอกไป `.github/workflows/` |
| apps/mobile: Flutter skeleton (health check ผ่าน API จริง), theme tokens รออนุมัติ, widget/unit tests | implemented (ยังไม่ผ่าน flutter analyze/test) | ยังไม่มี commit | `check_syntax` ผ่านกับ pubspec.yaml และ analysis_options.yaml; ไม่ได้รัน `flutter analyze`/`flutter test` | ต้องมี Flutter SDK; ยังไม่มี platform folders android/ios (workflow จะรัน flutter create ให้) |
| โลโก้/แบรนด์ (`velnox-logo-pack/`) | implemented ในแอป Flutter: โลโก้ horizontal light จากแพ็ก + สีแบรนด์ใน tokens + asset ใน pubspec + widget test | ยังไม่มี commit | `check_syntax` ผ่านกับ `apps/mobile/pubspec.yaml` เท่านั้น (YAML structure); ไม่ได้รัน flutter analyze/test | app icons, favicon, social ยังไม่ติดตั้ง: platform folders สร้างตอน CI และ web apps ยังเป็น scaffold; ไม่ได้คำนวณ SHA256 ครบทุกไฟล์ (ไม่มี shell) |

## รอบล่าสุด: แก้บั๊ก Identity/Seller และเพิ่ม integration test
- แก้ `AuthService.register` ให้บันทึก platform role `buyer` ใน `user_roles` และเพิ่ม `database/migrations/0004_identity_buyer_backfill.sql` (backfill ผู้ใช้เดิม, idempotent)
- เพิ่ม guard ใน `SellerService.acceptInvitation`: ถ้าผู้รับคำเชิญเป็น `seller_owner` ของร้านนั้น ให้ตอบ `CONFLICT` เพื่อไม่ให้คำเชิญเปลี่ยน role เจ้าของ
- เพิ่ม integration test แยก: `services/api/src/identity-role.integration.test.ts` และ `services/api/src/identity-seller.integration.test.ts` พร้อม helper `services/api/src/db-context.ts`, `services/api/src/db-fixtures.ts`
- เพิ่ม/แก้ config: `services/api/vitest.integration.config.mjs` (ต้องมี `TEST_DATABASE_URL`, ไม่ข้ามเงียบ), `services/api/package.json` script `test:integration`, root `package.json` script `test:integration`, `services/api/tsconfig.json` exclude `src/integration-old`
- อัปเดต `services/api/README.md`, `tests/README.md`, `docs/adr/0002-identity-seller-rbac.md`, `database/migrations/README.md`, `roadmap/tasks.csv` (V01-01/V01-02 = in_progress)
- ยังไม่ได้รัน typecheck/unit/integration test หรือ migration `0003`/`0004` กับ PostgreSQL จริง; ยังไม่มี `pnpm-lock.yaml`; Production ยังปิด
- ตรวจ syntax ผ่าน (`check_syntax` เท่านั้น ไม่ได้ execute): `services/api/vitest.integration.config.mjs`, `services/api/vitest.config.mjs`, `services/api/tsconfig.json`, `package.json`, `services/api/package.json`
- หมายเหตุ: `services/api/src/integration-old` เป็นไฟล์เก่าจาก attempt ก่อนหน้า ถูก exclude จาก tsconfig และไม่อยู่ใน glob ของ integration test — ควรลบด้วย shell เมื่อทำได้
- ข้อจำกัด toolchain: CI ตั้ง Node 22 + pnpm 9.15.0 แต่ Orqen runtime ที่ติดตั้งรอบก่อนเป็น Node v24.19.0 + pnpm 10.11.0 — ต้องตัดสินใจ pin หรืออัปเดต CI ก่อนสร้าง lockfile

## รอบก่อนหน้า: Identity, seller และ RBAC (ADR 0002)
- เพิ่ม migration `database/migrations/0003_identity_seller.sql`: ตารางยืนยันอีเมล/เบอร์โทร, รีเซ็ตรหัสผ่าน, MFA (`user_mfa`, `mfa_recovery_codes`, `mfa_challenges`), คำเชิญพนักงานร้าน, ฟิลด์สถานะร้าน และ `sessions.mfa_verified` (ยังไม่รันกับ DB จริง)
- เพิ่ม `mfa-crypto.ts` (AES-256-GCM เข้ารหัส secret TOTP), `totp.ts`, `verification-policy.ts` พร้อม unit tests — ยังไม่ได้รัน vitest
- ขยาย AuthService: login คืน MFA challenge เมื่อบัญชีเปิด MFA, `mfa` claim ใน access token (คงค่าตอน refresh), เพิกถอนทุก session เมื่อรีเซ็ตรหัสผ่าน; เพิ่ม AuthAccountService และ MfaService
- RBAC โหลด role/grants จาก DB ทุก request (`RbacService` + `JwtAuthGuard`) และเพิ่ม `CurrentActor`
- เพิ่มโมดูล `seller` (สร้าง/ส่งอนุมัติ/ปิดร้าน, เชิญ/เพิกถอน/รับคำเชิญ, จัดการพนักงาน) และ `admin` (approve/reject/suspend/reinstate ร้าน; superadmin ต้องมี MFA + reason ผ่าน `assertBreakGlass`)
- อัปเดต `contracts/openapi.yaml` (endpoint auth/seller/admin + bearerAuth) — `check_syntax` ผ่านเฉพาะโครงสร้าง YAML
- ยังไม่ได้รัน typecheck/unit/integration test, ยังไม่ได้รัน migration 0003 กับ PostgreSQL/Neon, ยังไม่มี commit; Production ยังปิด

## ข้อจำกัดที่ตรวจพบในสภาพแวดล้อมนี้
- Orqen runtime มี Node.js v24.19.0, npm 11.17.0, pnpm 10.11.0 (ติดตั้งรอบก่อน) แต่ lane เครื่องมือไฟล์ยังไม่มีคำสั่งรัน shell/typecheck/vitest; ตรวจได้เฉพาะ `check_syntax` (.js/.mjs/.cjs/.py/.json/.yaml/.yml — ไม่รองรับ .ts/.dart)
- `pnpm-lock.yaml` ยังไม่มี จึงยังรัน `pnpm install --frozen-lockfile` ใน CI ไม่ได้
- ไม่สามารถเขียนโฟลเดอร์ `.github` ได้ผ่าน tools (protected dot paths) — ดู `infrastructure/github/README.md`
- ยังไม่มี secrets/vars ของ Cloudflare, Neon, Android keystore, iOS signing และ App Store Connect

## ขั้นตอนถัดไป (เรียงตามลำดับ)
1. รัน `pnpm install` เพื่อสร้าง `pnpm-lock.yaml` แล้วรัน `pnpm run typecheck`, `pnpm run test`, `pnpm run openapi:check`
2. คัดลอก `infrastructure/github/workflows/*.yml` ไป `.github/workflows/` และ pin actions เป็น commit SHA
3. provision Neon (staging) + Cloudflare resources ตาม `docs/14-cloudflare.md`, ตั้ง secrets ตาม `infrastructure/github/README.md`
4. รัน migration บน staging ผ่าน workflow database-migrate (backup ก่อน)
5. ทดสอบ auth flow กับ DB จริง, smoke staging ผ่าน gateway
6. รัน `flutter analyze && flutter test` และ build Android/iOS บน CI (รวม widget test ที่ตรวจโลโก้ใหม่)
7. เมื่อมี platform folders/web app: ติดตั้ง Android adaptive icon, iOS AppIcon, splash, favicon/PWA icons และ social preview จาก `velnox-logo-pack/` ตาม `assets/brand/inventory.md`
8. ทำ G0 POC (CF-02) และต่อ phases V01–V08 ตาม `roadmap/tasks.csv`
9. Production เปิดได้เฉพาะเมื่อผ่าน gates ใน docs/20 และเจ้าของอนุมัติผ่าน `production-release.yml` (input `APPROVE-PRODUCTION`)
