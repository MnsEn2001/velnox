# ไลฟ์สด (live)
## Scope
schedule, ingest, playback, product pin, realtime chat, moderation, replay, terminate
## Data ownership
live_sessions,live_products
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
POST /live; POST /live/{id}/end; GET /live/{id}
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
stream key ไม่เปิดเผย; moderator หยุดไลฟ์ได้; ซื้อผ่าน checkout เดิม
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
