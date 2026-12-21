# ด่าน E06.01.01: ล็อกสต็อกก่อนส่งไป Stripe Sandbox

## ส่วนที่อยู่ใน checkpoint
- Migration 0010 เก็บหนึ่ง payment attempt ต่อ staging order group ด้วยยอดเต็มบาทในหน่วยสตางค์และ idempotency key ฝั่ง server; ไม่มี token, ข้อมูลบัตร หรือข้อมูลลูกค้าจริง
- เฉพาะ service ภายในและเฉพาะ staging ที่เปิดรับออเดอร์และเลือก sandbox เท่านั้น ไม่มี route เรียกจ่ายเงินจากเว็บ ผู้ซื้ออื่นเข้าถึงไม่ได้
- ระบบยังจอง 5 นาทีตามเดิมถ้าไม่ได้เริ่มจ่าย เมื่อจะเริ่มจ่ายจึงต่อเวลาให้ Checkout (ขั้นต่ำ 30 นาที) ใต้ transaction เดียวกับการบันทึก attempt ก่อนเรียก provider
- ถ้ากดเริ่มซ้ำ ไม่สร้าง attempt ใหม่ วันหมดเวลาในระบบหรือการกดกลับไม่ได้พิสูจน์ว่า Stripe หยุดรับเงินแล้ว จึงยังไม่คืนสต็อกหาก provider อาจชำระสำเร็จ รวมถึง pending/processing หรือ provider timeout
- การเทสต์สถานะ provider ในรอบนี้ใช้ข้อมูลทดสอบเขียนตรงใน PostgreSQL เพื่อพิสูจน์ฝั่งจองสต็อก ไม่ใช่หลักฐานว่า Stripe ตอบจริง ห้ามใช้วิธีนี้แก้ข้อมูลการชำระจริง

## ข้อบังคับก่อนเปิดปุ่มจ่าย Stripe Sandbox
1. ตรวจ sandbox และ account ที่คาดหวังด้วย credential แบบจำกัดสิทธิ์; ไม่รับยอดเงิน ขนส่ง คีย์ หรือสถานะ paid จาก client
2. ใช้ idempotency key และ request เดิมที่บันทึกไว้ในการ retry; persist session ID/intent ID และ metadata ที่ชี้กลับมายัง order. ถ้าคำขออาจสำเร็จแต่ไม่รู้ผล ห้ามสร้าง Session ที่สองหรือปล่อยคีย์เดิมให้ถูกใช้หลังเวลาของ provider โดยไม่มีหลักฐาน
3. ยืนยัน webhook จาก raw request และตรวจ account/mode/session/order/currency/amount. ตรวจหลักฐานจาก Stripe ก่อนเปลี่ยน order; ห้ามใช้ success page เป็นสัญญาณให้ส่งของ
4. Webhook ซ้ำ/สลับลำดับต้องไม่ตัดสต็อกซ้ำ; terminal paid แปลง reservation เป็นการขายครั้งเดียวใน transaction. ยกเลิกหรือหมดอายุให้ expire session ถ้ายัง open แล้วอ่านผลจริง ถ้า Stripe ปิดไปแล้วหรือมี async payment ให้ตรวจสถานะก่อนอนุญาต closed_unpaid. สถานะไม่ชัดต้องค้างไว้และเข้าคิวแจ้งเตือนผู้ดูแล
5. ทดสอบ Sandbox จริง: จ่ายสำเร็จ/ถูกปฏิเสธ, ลิงก์หมดอายุ, provider timeout, webhook มาซ้ำและมาสลับลำดับ, จ่ายชนกับยกเลิก, ยอดไม่ตรง, และกระบวนการกู้คืนหลังโปรเซสหยุด. จึงจะให้ผู้ใช้ทดสอบจากเว็บ/แอป
6. ถ้ายอดเป็นศูนย์หรือไม่ผ่านขั้นต่ำของ provider ให้ใช้ทางเดินแยกที่ตรวจสอบได้ ยังไม่เปิดในรอบนี้

เอกสาร Stripe: [Expire a Checkout Session](https://docs.stripe.com/api/checkout/sessions/expire), [Fulfill orders](https://docs.stripe.com/checkout/fulfillment). Cloudflare Free ไม่เปลี่ยนและไม่ deploy; รัน migration ในฐาน disposable เท่านั้น

## วิธีตรวจในเครื่อง
ใช้ Node 22, pnpm 9.15, PostgreSQL local และ Chromium ตาม [คู่มือด่านซื้อขายในเครื่อง](commerce-local-gate.md) แล้วรัน `bash scripts/verify-commerce-local.sh`. ถ้าใช้ Chromium จาก npm ให้กำหนด `VELNOX_QA_CHROMIUM_MODULE` เป็น entry point ที่ resolve แล้ว (ไม่ใช่ path โฟลเดอร์ของแพ็กเกจ).

## Checkpoint ถัดมา: SDK และกระทบยอดในเครื่อง
- Migration 0011 ผูก Stripe Sandbox Session/PaymentIntent เดียวกับออเดอร์และเก็บรหัส webhook เพื่อ dedup. ไม่เก็บ event body, ข้อมูลบัตร หรือลิงก์ Checkout ใน DB.
- Coordinator ใช้ Stripe SDK (restricted test key, account ตรงกับที่กำหนด, คำขอใช้ยอดจาก DB เท่านั้น). ยืนยัน signature จาก raw bytes ด้วย SDK, ใช้ event เป็นสัญญาณ แล้วอ่าน Checkout Session และ PaymentIntent จาก Stripe ซ้ำก่อนส่งเข้า transaction. คำสั่งชำระสาธารณะและ webhook route ยังไม่ได้เปิด.
- สถานะ paid ต้องตรงกันทั้ง Session และ Intent ที่รับยอดจริงครบ. แปลงยอดจองเป็นยอดขายใน transaction เดียวกับ dedup. ถ้า Session หมดอายุและไม่มี payment intent หรือ intent ถูกยกเลิกโดยยังไม่รับยอดจึงคืนสต็อก. Pending และ delayed failure ที่ยังไม่มีหลักฐานปิดจาก Stripe จะยังไม่คืนสต็อก.
- ใช้ migration และ provider outcome fixtures ใน PostgreSQL disposable และ Stripe SDK ลงนาม webhook ทดสอบในเครื่อง ฟีเจอร์ไม่ได้แอบใช้ mock ใน production.
- ตรวจผ่าน Stripe MCP แบบ read-only บน Velnox Sandbox จริง (ไม่ใช่ live): account ตรง, THB, `charges_enabled=false`, `requirements.pending_verification`. ไม่ได้สร้าง Checkout Session, ลงทะเบียน webhook, ชำระจริงหรือชำระแบบทดสอบ และไม่ได้เปลี่ยนการตั้งค่าบัญชี/ภาษี Cloudflare ยัง Free.
- ก่อนทดสอบจริง: ตรวจสถานะ verification ใน Stripe Dashboard ของ Sandbox นี้, ใช้ restricted key และ webhook signing secret จากช่องทาง secrets เท่านั้น, ต่อ endpoint แบบ staging-only และทดสอบ success/decline/expire จริง. ห้ามเปิดรับชำระจนกว่าจะมีวิธีกู้ attempt ที่ Stripe อาจสร้างสำเร็จแต่ไม่มี session ID ใน DB และมีคิวให้ผู้ดูแลตรวจ delayed/ambiguous. ถ้ากลับมากู้ ห้ามสร้าง session ใหม่โดยเปลี่ยน idempotency key; เก็บ return paths และ request เดิมคงที่ตลอด attempt.

## ตรวจรายการค้างก่อนเริ่มกู้คืน
- `StagingOrderService.listSandboxPaymentReview` เป็นรายงานภายใน staging แบบอ่านอย่างเดียว เฉพาะผู้ดูแลแพลตฟอร์มที่ผ่าน MFA; ยังไม่มี endpoint หรือหน้าจอสาธารณะ. แสดงเพียงรหัสออเดอร์ เหตุผล และเวลาเริ่มค้าง ไม่คืนรหัส Stripe, ยอดบัตร, token หรือข้อมูลผู้ซื้อ.
- แยกกรณีสร้าง Session ยังไม่ยืนยันเมื่อเกินหนึ่งนาที กับ Session ที่ยังเปิดหรืออยู่ระหว่างดำเนินการหลังเวลาหมดอายุ. รายงานนี้ไม่ตัดสินสถานะ paid/unpaid, ไม่สร้าง Session ใหม่, ไม่คืนสต็อก และไม่ยกเลิกออเดอร์.
- ชุดทดสอบในเครื่องเพิ่ม coordinator สำหรับการเรียกซ้ำด้วยข้อมูลเดิมและการตรวจสถานะจาก Stripe ก่อนกระทบยอด; ใช้ผลจำลองของ provider ในชุดอัตโนมัติเท่านั้น. `verify-commerce-local.sh` รันชุดนี้ก่อนด่าน PostgreSQL.
