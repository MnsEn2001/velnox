# Velnox agent operating contract
อ่านเอกสารทุกไฟล์และตรวจ repository, git status, branch, dependency และ environment ก่อนแก้ไข
1. สร้างแผนจาก Docs-Main/roadmap/tasks.csv ตาม dependency; เลือกงานที่ยังไม่ผ่านและบันทึกใน .ai/PROGRESS.md
2. ทำงานเป็น vertical slice: migration → API → authorization → UI → tests → evidence
3. ห้ามใช้ mock ใน production, ห้ามแสดง success ถ้าไม่มีผลจริง, ห้าม hardcode credentials, ห้าม push secrets หรือข้อมูลลูกค้า
4. ใช้ adapter สำหรับ payment, shipping, video, AI; sandbox เท่านั้นจนเจ้าของอนุมัติ production credentials และสัญญาผู้ให้บริการ
5. ทุก mutation ตรวจสิทธิ์และ tenant ฝั่ง server; ทุกเงินใช้ integer satang; ทุก webhook ตรวจ signature และ idempotency
6. ทดสอบ lint, typecheck, unit, integration, e2e, build; บันทึก command, exit code, commit SHA, artifact และข้อจำกัดจริง
7. ถ้าติดขัดให้บันทึก blocker และทำงานอิสระต่อได้ ห้าม retry ไม่จำกัด; backoff และหยุดเมื่อพบปัญหาสิทธิ์หรือค่าใช้จ่าย
8. ไม่ลบข้อมูลเดิม ไม่ force push ไม่ deploy production ไม่เปิดรับเงินจริงโดยไม่มีการอนุมัติ
9. งานเสร็จเมื่อ acceptance criteria ผ่านจริง; แยก implemented, verified, blocked, planned
10. เมื่อเริ่มใหม่อ่าน .ai/PROGRESS.md และ resume จาก checkpoint ไม่เริ่มซ้ำ

## ข้อกำหนด v1.1 (มีผลเหนือข้อความเดิมที่ขัดกัน)
อ่าน Docs-Main/docs/14-cloudflare.md ถึง Docs-Main/docs/20-release-gates.md และ infrastructure/cloudflare/README.md ก่อนเริ่ม V00-01. ใช้ Cloudflare-first ตาม architecture v1.1; Redis/BullMQ, NestJS และ Meilisearch ต้องมี runtime ที่รองรับจริง. ห้ามสร้าง workflow deploy production โดยไม่มี approval. ไฟล์ templates เป็นตัวอย่างที่ต้องเติม resource IDs และทดสอบ ไม่ใช่ระบบ deploy สำเร็จแล้ว.
