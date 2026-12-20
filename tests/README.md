# tests

- Unit tests อยู่กับแพ็กเกจ/บริการ เช่น `packages/business-core/src/*.test.ts`, `services/api/src/**/*.test.ts` และ `services/gateway/src/*.test.ts`
- Integration tests ของ API อยู่ที่ `services/api/src/*.integration.test.ts` และใช้ `pnpm --filter @velnox/api run test:integration` โดยต้องมี `TEST_DATABASE_URL` ที่ชี้ไปฐานข้อมูลทดสอบซึ่ง apply migration แล้ว
- ห้ามถือว่า test ผ่านจนกว่าจะมีผลรันจริงจาก CI หรือเครื่องที่มี runtime ครบ
