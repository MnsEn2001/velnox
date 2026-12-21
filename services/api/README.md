# services/api

NestJS API ตาม Cloudflare-first architecture (`Docs-Main/docs/adr/0002-identity-seller-rbac.md`)

## การทดสอบ
- Unit test (ไม่ต้องมี PostgreSQL): `pnpm --filter @velnox/api run test`
- Integration test: ต้องมี PostgreSQL ที่ apply migration `0001`–`0004` แล้ว และกำหนด `TEST_DATABASE_URL`:
  `TEST_DATABASE_URL=postgres://... pnpm --filter @velnox/api run test:integration`
- Integration config จะไม่ข้ามแบบเงียบ: ถ้าไม่ได้ตั้ง `TEST_DATABASE_URL` จะ fail ทันที
- Integration test ปัจจุบันครอบคลุม: บัญชีสมัครใหม่ได้ platform role `buyer` และคำเชิญพนักงานไม่สามารถเปลี่ยน role `seller_owner` ได้
- ยังไม่ได้รัน typecheck/unit/integration test ในสภาพแวดล้อมนี้; ต้องยืนยันด้วย PostgreSQL ทดสอบจริงก่อนถือว่าผ่าน
