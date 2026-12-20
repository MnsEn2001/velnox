# วิดีโอและสังคม (social)
## Scope
upload/resume, transcode, captions, feed, likes, comments, follows, share, block/report, product tags
## Data ownership
videos,video_products,comments,reactions,follows
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
POST /videos/uploads; GET /feed; POST /videos/{id}/comments
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
วิดีโอยังไม่อนุมัติไม่เผยแพร่; สินค้าหมดแสดงสถานะจริง
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
