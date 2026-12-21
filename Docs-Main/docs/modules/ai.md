# AI และแนะนำสินค้า (ai)
## Scope
search assistant, product draft, support retrieval, moderation triage, recommendation ranking, opt-out
## Data ownership
ai_jobs,recommendation_events
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
POST /ai/assist; GET /recommendations
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
AI ไม่อนุมัติ payout หรือ refund เอง; redact PII; fallback เมื่อ provider ล่ม
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII

## การแนะนำสินค้า
ค่าเริ่มต้นไม่ปรับเฉพาะบุคคล การตั้งค่าปิด/รีเซ็ตต้องส่งผลทันที และเป็นอิสระจากระบบซื้อสินค้า ดู [แผนความสนใจและการตลาด](../../Velnox-Marketplace-TH.md)
