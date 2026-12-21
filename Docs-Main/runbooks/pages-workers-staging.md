# Velnox: Pages สำหรับ 3 เว็บ, Workers สำหรับ API

คำสั่งเจ้าของ: แยกเว็บผู้ซื้อ VelShop, ผู้ขาย VelSeller และบริษัท VelCenter เป็น Cloudflare Pages คนละโปรเจกต์. Backend อยู่บน Cloudflare Workers, ฐานข้อมูล Neon; คง Cloudflare Free และไม่เปิด production.

| ส่วน | Pages/Worker staging | ขอบเขต |
|---|---|---|
| VelShop | https://velnox-shop-staging.pages.dev/ | แค็ตตาล็อกทดสอบจริงจาก Neon, เลือกสินค้าและตะกร้าเบราว์เซอร์ |
| VelSeller | https://velnox-seller-staging.pages.dev/ | static preview; ปิดการรับ credentials เมื่อยังไม่มี API จัดการ |
| VelCenter | https://velnox-center-staging.pages.dev/ | static preview; ปิดการรับ credentials เมื่อยังไม่มี API จัดการ |
| public Catalog API | https://velnox-pages-catalog-staging.velnox-staging.workers.dev/health | Worker สำหรับ Pages ผูก Worker catalog เดิมด้วย service binding; ไม่เปิด auth/order/admin |
| Neon | staging แยก | ใช้บัญชีอ่านเฉพาะ catalog เดิม ไม่คัดลอกข้อมูลลูกค้า ไม่แก้ schema/ข้อมูลรอบนี้ |

บัญชี/ที่อยู่, checkout แบบบันทึก, Seller และ Company ที่แก้ข้อมูล, ขนส่ง, จ่ายเงิน: ยังไม่เปิดใน Pages สาธารณะ. UI แยก origin ของระบบที่ล็อกอิน; การย้าย static web ไม่ได้ย้าย compiled Nest API ไป Workers อัตโนมัติ. อย่าเปิดรับ credential บน static preview หรือส่ง API secret ลง bundle. ตัวรันหลัง gateway สำหรับงาน protected ยังต้องตัดสินใจและทดสอบในแผน Free; เก็บเส้นทางท้องถิ่นไว้ ไม่เปิด Containers/ค่าใช้จ่ายเอง.

## Build และ deploy ซ้ำ
- `pnpm install --frozen-lockfile` บน Node 22 / pnpm 9.15
- `bash scripts/build-pages-staging.sh` สร้าง static exports สามชุดและ _headers ที่กำหนด noindex; ไม่ deploy และไม่มี Pages Functions
- `bash scripts/deploy-pages-staging.sh --confirm-staging` ใช้ Wrangler ที่ pin ใน repo. ต้องกำหนด account ID และ token แบบ Pages Write เฉพาะบัญชี staging ผ่าน secret store; ห้ามวาง token ในคำสั่งหรือแชท. ตรงกับสาม Direct Upload projects; ไม่แก้ Git, DNS หรือ production.
- Direct Upload ของ Pages ไม่สลับไป native Git Integration ในโปรเจกต์เดิม; ใช้ GitHub Actions เรียก script นี้ได้ภายหลังหากกำหนด staging secret. อย่านำ Pages deployment ที่ Cloudflare เรียกว่า production ภายใน **โปรเจกต์ชื่อ staging** ไปเข้าใจว่าเป็น Velnox production.
- Worker เพิ่มใหม่: `apps/pages-catalog-gateway/wrangler.toml` ผูก service ชื่อ `velnox-catalog-staging` จำกัดเฉพาะ public catalog. ทดสอบ `node --test apps/pages-catalog-gateway/src/worker.test.mjs`. ตรวจ live ทั้ง exact Origin ของ Pages, ปฏิเสธ origin อื่น, ปฏิเสธ write และทดสอบ API ผ่านหน้าเว็บจริง.

## ความต่อเนื่อง
ลิงก์ workers.dev เดิมทั้ง 3 เว็บยังอยู่เป็นทางย้อนกลับและเป็นแหล่งรูปของ Neon seed ปัจจุบัน. ห้ามลบก่อนย้าย URL รูปและตรวจการอ้างอิงครบ.

### หลักฐาน deploy
- Shop `c6286f51-c7e0-47a5-8e1d-8ef7d4960bfa`
- Seller `c1ea8362-785a-46c4-89d0-68f6805714ed`
- Center `15dc0cc7-cb44-40b4-9f00-338eca99ac2d`

Cloudflare รายงาน deploy success ทั้งสาม, `bash scripts/verify-pages-staging.sh` ผ่าน HTML/JS/noindex และ Worker CORS. ลองจริงในเบราว์เซอร์บน URL Pages: เปิด Metro Carry รุ่น DEMO-BAG และเพิ่มตะกร้าได้ ฿459. Seller/Center ตรวจหน้า static เท่านั้น ไม่ได้ทดสอบล็อกอินผ่าน URL นี้. URL Worker เดิมไม่เปลี่ยนและไม่แก้ DNS, แผน หรือ Neon.
