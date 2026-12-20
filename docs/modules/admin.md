# หลังบ้านบริษัท (admin)
## Scope
RBAC, moderation queue, seller approval, fraud flags, audit, support tickets, feature flags
## Data ownership
audit_logs,moderation_cases,support_tickets
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
GET /admin/cases; POST /admin/cases/{id}/decision
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
ทุก action มีเหตุผลและ audit; finance role ไม่ได้สิทธิ์ superadmin
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
