# บัญชีและสิทธิ์ (auth)
## Scope
สมัคร/เข้าสู่ระบบ OTP หรือ password, verify email/phone, session rotation, revoke, reset, MFA admin, consent version
## Data ownership
users,sessions,roles,consents
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
POST /auth/register; POST /auth/login; POST /auth/refresh; POST /auth/logout
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
ผู้ถูกระงับเข้าไม่ได้; refresh reuse ถูกตรวจจับ; ไม่มี enumeration
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
