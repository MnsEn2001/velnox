# ครีเอเตอร์ (affiliate)
## Scope
สมัคร, campaign, product selection, attribution, commission pending/approved/reversed, payout
## Data ownership
creator_profiles,campaigns,attributions,commissions
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
POST /creator/apply; POST /affiliate/links; GET /creator/earnings
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
คืนสินค้าแล้ว reverse commission; ป้องกัน self-referral ตามนโยบาย
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
