# ร้านค้าและ KYC (seller)
## Scope
สมัครร้าน, เอกสารยืนยันตัวตน, บัญชีรับเงิน, ตรวจอนุมัติ, staff invitation, permission, ปิดร้าน
## Data ownership
stores,store_members,kyc_cases
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
POST /stores; GET /stores/{id}; POST /stores/{id}/applications
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
ร้านที่ไม่อนุมัติขายไม่ได้; staff ข้ามร้านไม่ได้
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
