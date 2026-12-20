# ตะกร้าและคำสั่งซื้อ (checkout)
## Scope
ตะกร้าหลายร้าน, quote TTL, server pricing, คูปอง, shipping quote, reserve stock, parent order/suborders
## Data ownership
carts,cart_items,orders,order_items,reservations
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
POST /cart/items; POST /checkout/quote; POST /orders
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
ซื้อ SKU สุดท้ายพร้อมกันได้เพียงหนึ่งราย; retry ไม่สร้างออเดอร์ซ้ำ
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
