# ชำระเงิน (payment)
## Scope
PromptPay/card ผ่าน licensed PSP, payment intent, webhook, reconciliation, partial refund, chargeback
## Data ownership
payments,webhook_events,refunds
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
POST /orders/{id}/payment; POST /webhooks/payments
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
ลายเซ็นผิดถูกปฏิเสธ; duplicate webhook ไม่ลงบัญชีซ้ำ
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
