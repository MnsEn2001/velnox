# รันเนอร์ Codex สำหรับ Velnox staging

รันเนอร์เป็นเอเจนต์ Codex **แยก** ไม่ใช่การเรียก Dot ในแชท และไม่ปลุกแชทนี้. ดู [Codex non-interactive](https://learn.chatgpt.com/docs/non-interactive-mode) สำหรับ `codex exec`. สคริปต์เปิดใช้งานบนเครื่อง Linux ที่เปิดต่อเนื่องและมี user systemd manager เท่านั้น. ไม่ตั้งเวลาปลุกและไม่ดึงคีย์จากแชท.

## ผลตรวจบนคอมพิวเตอร์ของ Dot
- มี Codex CLI และ profile เดิมแสดงว่า logged in แต่ `codex exec` แบบอ่านอย่างเดียวเริ่มไม่ได้เพราะพื้นที่เขียนของ app-server เป็น read-only.
- เมื่อแยก profile ไว้ในพื้นที่เขียนได้ CLI รายงานว่า not logged in. ไม่ได้คัดลอก token/credentials และไม่มี API key fallback.
- user systemd manager ไม่พร้อมใช้. Installer ปฏิเสธก่อนเขียน unit; ไม่ได้เปิด daemon หรืออ้างว่าทำงาน 24/7. ทดสอบโค้ดตัวรันด้วย test doubles; ยังไม่ผ่าน real agent execution บนเครื่องนี้.

## วิธีเปิดจริงเมื่อมีเครื่องที่ใช้ได้
1. ใช้เครื่อง Linux ที่ผู้ใช้อนุญาตและเปิดต่อเนื่อง. วางซอร์ส Velnox ล่าสุดแบบ clean ที่ branch local `velnox/agent-staging` ใน checkout แยก; ไม่เอาการแก้ค้างอยู่มาทับ. Repository ที่มีอยู่เป็น public จึงไม่ได้ push ซอร์สหรือเปิด PR โดยอัตโนมัติ.
2. ติดตั้ง Node 22/pnpm 9.15/Python 3/PostgreSQL และ Codex CLI. ใช้ profile ที่เขียนได้อยู่นอก checkout; ล็อกอิน ChatGPT ผ่านกลไก Codex บนเครื่องนั้น. อย่าโพสต์ API key หรือคัดลอก auth ของ Dot. งานแบบนี้ยังใช้โควตาตามบัญชีที่ล็อกอิน.
3. ตั้ง `VELNOX_CODEX_HOME` เป็น path จริงของ profile ดังกล่าว. ตรวจว่าคำสั่ง `python3 scripts/velnox-agent-runner.py probe` สำเร็จก่อน. รัน `bash scripts/install-velnox-agent-runner.sh --install` จาก checkout staging เมื่อพร้อม. Installer ไม่เปิด linger, ไม่ใช้ sudo และไม่เขียนทับ unit เดิม.
4. `python3 scripts/velnox-agent-runner.py enqueue` สร้าง flag ส่วนตัว 1 งาน. เมื่อ path service เห็น flag จึงเริ่มงานทันที ไม่มีรอบ polling. ตัวรันเอา flag ออกก่อนทำงาน, ล็อกให้ทำทีละงาน, เรียก Codex ใน workspace-write และไม่ส่ง secrets/cloud tokens ต่อให้เครื่องมือ. เมื่อ Codex จบจะรัน QA local ถึง buyer-edge; หากไม่ผ่านไม่ retry อัตโนมัติ. ตรวจผลด้วย `python3 scripts/velnox-agent-runner.py status`.
5. ตรวจ diff/ผลทดสอบก่อนรวมงาน. ตัวรันไม่ commit/push/deploy เอง; ถ้า checkout มีงานยังไม่ตรวจจะไม่ให้รอบใหม่ทับ งาน GitHub event → queue ยังไม่ได้ต่อ. ปิดเมื่อไม่ใช้: `systemctl --user disable --now velnox-codex.path` (หากมีงานกำลังรันและต้องหยุด ให้หยุด `velnox-codex.service` ด้วย). งานไม่รอดจากเครื่องปิดจนกว่าจะมีเครื่องที่รักษา service และ state ไว้ได้.

ทดสอบ logic ของรันเนอร์ในเครื่องได้ด้วย `python3 scripts/test_velnox_agent_runner.py` ไม่ต้องล็อกอินและไม่เรียกโมเดลจริง.
