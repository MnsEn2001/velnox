# Authorization matrix
Public: อ่านสินค้าที่ publish และคลิปที่อนุมัติเท่านั้น
Buyer: จัดการ profile/address/cart/order/return ของตนเอง
Seller owner: จัดการร้านของตนและมอบสิทธิ์ staff; seller catalog staff ไม่มีสิทธิ์ payout; fulfillment staff เห็นข้อมูลจัดส่งที่จำเป็น
Creator: จัดการ content และ earnings ของตน ไม่เห็นข้อมูลส่วนตัวผู้ซื้อ
Support: อ่าน order แบบ masked และเปิด case; ไม่อนุมัติ payout
Moderator: อนุมัติ/ซ่อน content และสินค้า พร้อมเหตุผล; ไม่แก้ยอดเงิน
Finance operator: สร้าง payout/refund proposal; finance approver: อนุมัติรายการที่ไม่ได้สร้างเอง
Admin security: จัดการ staff role, revoke session; superadmin break-glass มี MFA และ audit
ทุก request ตรวจ resource ownership และ permission ฝั่ง server; deny by default; ห้ามเชื่อ role จาก client; test IDOR ทุก resource; admin impersonation ต้องมีเหตุผล, TTL และ audit หรือไม่เปิดใช้
