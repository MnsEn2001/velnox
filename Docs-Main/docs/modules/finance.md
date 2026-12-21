# บัญชีและจ่ายเงิน (finance)
## Scope
double-entry ledger, fee snapshot, payable, settlement, reserve, payout approval, reconciliation
## Data ownership
ledger_accounts,ledger_entries,payouts
ใช้ UUID, timestamps, tenant/store scope ตามบทบาท; กำหนด FK, unique constraints, indexes และ retention ใน migration
## API contract candidates
GET /seller/finance; POST /payouts; POST /admin/payouts/{id}/approve
ทุก endpoint ต้องกำหนด request/response schema, authorization, validation, error codes และ OpenAPI tests ก่อนใช้งาน
## UI
แสดง loading, empty, error, retry, permission denied และ success จาก server จริง; รองรับไทย/อังกฤษและ accessibility
## Acceptance criteria
debit เท่ากับ credit; ห้ามแก้ ledger ย้อนหลัง; แยกผู้อนุมัติ
เพิ่ม unit, integration, negative authorization, concurrency และ end-to-end tests ตามความเสี่ยง
## Operations
บันทึก audit สำหรับการเปลี่ยนสถานะสำคัญ; metrics latency/error; alert เมื่อคิวค้าง; ห้าม log secrets/PII
