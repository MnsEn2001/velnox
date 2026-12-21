# สคริปต์ทำด่าน Velnox ต่อทีละขั้นโดยไม่ตั้งเวลา

`scripts/continue-velnox.py` ใช้บนเครื่องที่ติดตั้ง Python 3, Node 22, pnpm 9.15 และลง dependencies ของโปรเจกต์แล้ว. ด่านฐานข้อมูลต้องมี PostgreSQL แบบ local; ด่านเบราว์เซอร์ทำตาม [คู่มือ checkout](commerce-local-gate.md).

```bash
# ดู checkpoint โดยไม่เริ่มเทสต์
python3 scripts/continue-velnox.py --status

# รันด่านพื้นฐาน/แค็ตตาล็อก/Worker API แบบไม่ใช้เบราว์เซอร์
python3 scripts/continue-velnox.py --through buyer-edge

# รันทั้งหมด รวม Chromium และฐาน PostgreSQL ชั่วคราว
python3 scripts/continue-velnox.py
```

- เมื่อด่านหนึ่งผ่าน สคริปต์เริ่มด่านถัดไปทันทีตามลำดับ: foundation (แผน, typecheck, unit, OpenAPI) → catalog Worker → API บัญชี/ตะกร้าบน Workers → checkout ในเบราว์เซอร์.
- สคริปต์บันทึกสถานะและ exit code ใน `.velnox-qa/state.json`. ถ้าด่านไม่ผ่าน ไม่ข้ามไปด่านถัดไป. เมื่อแก้แล้วรันใหม่ สคริปต์ตรวจซอร์สอีกทีและรันด่านที่ต้องตรวจใหม่; ถ้าซอร์สยังเหมือนเดิมจะข้ามด่านที่เคยผ่าน. ถ้าเครื่องหยุดกลางทาง ต้องเริ่มสคริปต์ใหม่ด้วยตัวเองหรือให้ runner ที่รองรับ resume เริ่มให้; สคริปต์ไม่ตั้งเวลาปลุก.
- `--restart` บังคับทดสอบตั้งแต่ต้นสำหรับรอบนั้น. ไม่เก็บรหัสผ่าน/DSN จริง ไม่รับคำสั่งรันจาก checkpoint. ไม่ deploy, ไม่ push และไม่ส่งข้อความไปที่ใด.
- พอ QA ผ่านครบ สคริปต์แสดงงานพัฒนาถัดไปในแผน (สมัคร/เข้าสู่ระบบบน Workers และตรวจ Neon staging) แต่ไม่ได้เขียนโค้ดต่อเองหรือเปิดรอบแชทใหม่.
- ยังไม่มีเหตุการณ์ Dot ที่ปลุกได้เมื่อรอบแชทหรือ shell script จบ. GitHub trigger ที่ตรวจพบรองรับเหตุการณ์ของ Pull Request เช่น merge; ไม่ใช่การจบด่านในเครื่อง และไม่ได้เปิดใช้ในรอบนี้.
