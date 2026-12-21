# โปรโมชั่น (marketing)
## Scope
coupon budget, eligibility, campaign schedule, flash sale, ads labeling, analytics
## Data ownership
coupons,promotions,ad_campaigns
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
POST /seller/coupons; POST /checkout/quote
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
ใช้คูปองพร้อมกันไม่เกิน budget; ราคาโฆษณาไม่หลอกลวง
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
