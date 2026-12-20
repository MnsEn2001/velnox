# สินค้าและคลัง (catalog)
## Scope
หมวด, SKU, variant, รูป, ราคา, draft/publish, moderation, stock movement, bulk import
## Data ownership
products,variants,inventory_movements
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
GET /products; POST /stores/{id}/products; PATCH /products/{id}
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
ราคาติดลบไม่ได้; สินค้าถูกระงับไม่ปรากฏ; stock ไม่ติดลบ
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
