# จัดส่ง (shipping)
## Scope
ที่อยู่ snapshot, shipping quote, label, tracking, split shipment, return label, delivery proof
## Data ownership
shipments,tracking_events,addresses
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
POST /orders/{id}/shipments; GET /shipments/{id}
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
event เก่าไม่ย้อนสถานะ delivered; ผู้ซื้อเห็นเฉพาะของตน
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII

## กติกาหลัก Velnox
ผู้ซื้อเลือกผู้ขนส่งต่อพัสดุจากตัวเลือกที่ server ตรวจแล้ว ไม่ให้ร้านสับเปลี่ยนหลังยืนยัน รายละเอียดและเกณฑ์รับงานอยู่ที่ [กติกาตลาด](../../Velnox-Marketplace-TH.md)
