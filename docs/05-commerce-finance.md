# Commerce invariants
Order: pending_payment → paid → processing → shipped → delivered → completed; cancellation เฉพาะ transition ที่อนุญาต; return/refund แยก state machine; ห้ามให้ client ตั้งสถานะเอง
Payment: created → pending → succeeded/failed/expired; refund: requested → approved → submitted → succeeded/failed; payout: pending → approved → submitted → paid/failed/reversed
Checkout: validate quote expiry, inventory, seller status, price and shipping; lock SKU ตามลำดับ ID; reserve with TTL; commit order + outbox; payment webhook success convert reservation to sold; late payment after expiry → exception/refund workflow ไม่ oversell
เงินใช้ integer satang; rounding policy deterministic; order snapshot ราคา ภาษี ส่วนลด fee และ attribution; shipping/discount allocation รวมตรงกับ parent total
ตัวอย่าง 100000 satang: seller payable 85000, creator payable 10000, platform revenue 5000 ก่อนค่าบริการและภาษี; ตัวเลขสมมติไม่ใช่อัตราจริง
Ledger journal append-only; debit/credit balanced per currency; reverse ด้วย journal ใหม่; reconcile PSP daily; payout หลัง delivery + return window + risk clearance; ไม่มี stored-value wallet ที่รับฝากเงินเอง
PSP ต้องรองรับ marketplace onboarding, split/settlement หรือรูปแบบที่กฎหมายอนุญาต; ห้ามรับเงินเข้าบัญชีส่วนตัว; ห้ามเก็บ PAN/CVV; ใช้ hosted checkout/tokenization
