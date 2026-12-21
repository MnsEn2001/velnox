# คืนสินค้าและข้อพิพาท (returns)
## Scope
ยื่นเหตุผลและหลักฐาน, seller response, SLA, admin escalation, refund, restock หลังตรวจจริง
## Data ownership
return_cases,disputes,refunds
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
POST /orders/{id}/returns; POST /returns/{id}/resolve
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
คืนเงินไม่เกินยอดที่จ่าย; ระงับ payout ระหว่างข้อพิพาท
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
