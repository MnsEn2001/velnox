# ข้อความและแจ้งเตือน (chat)
## Scope
conversation, membership, attachments scan, unread, push preferences, abuse report
## Data ownership
conversations,messages,notifications
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
GET /conversations; POST /conversations/{id}/messages
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
ผู้ไม่ใช่สมาชิกอ่านข้อความไม่ได้; push ไม่เปิดเผยข้อมูลอ่อนไหว
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
