# Velnox: ย้ายไปบัญชี Cloudflare ใหม่โดยไม่เขียนทับของเดิม

## สถานะที่ตรวจแล้ว
- บัญชีใหม่มี Pages `velnox-shop`, `velnox-seller`, `velnox-center` ที่ deploy จาก `EnJirad/velnox-marketplace` branch `main` ในโหมด production และมี Worker `velnox-api` อยู่แล้ว. ไม่ได้เปลี่ยนหรือลบทรัพยากรเหล่านั้น.
- Repo ที่เจ้าของระบุคือ `MnsEn2001/velnox`. `main` ที่ตรวจพบคือ `583f9922d5579dc21540511f1050eb29124197bf` และยังไม่มี `package.json` ของ storefront/seller/admin, สคริปต์ build staging และ migration 0019. ซอร์สล่าสุดอยู่ใน checkpoint ส่วนตัว ไม่ใช่ main ว่างสำหรับ build.
- ผูก R2 private `velnox-buyer-photos-staging` กับ Worker แยก `velnox-buyer-edge-next-staging` ในบัญชีใหม่แล้ว. Cloudflare ยืนยันชื่อ bucket และปิด workers.dev / preview URLs. Feature flags ทั้งหมดเป็น 0; ไม่มี database DSN, JWT secret, issuer, rate-limit binding หรือ UI ที่เปิดใช้งาน. การเก็บไฟล์ R2 ผ่านการอัปโหลด/ดาวน์โหลดเทียบไบต์/ลบจริง แต่ยังไม่เปิด account หรือ photo endpoint บน Cloudflare.
- ไม่แตะ Stream, billing, DNS, Neon, GitHub main หรือข้อมูลลูกค้า. ของเดิมบางส่วนยังเป็นแหล่งรูปสินค้าแค็ตตาล็อก จึงต้องมี inventory และย้าย/ยืนยันลิงก์ก่อนลบ.

## ขั้นตอนที่จะเชื่อม Git และสร้าง staging
1. เมื่อได้รับอนุญาตเผยแพร่ซอร์สล่าสุดที่ยังไม่ได้พุช: ตรวจ diff/สิ่งที่อนุญาตให้เป็นสาธารณะ, สแกนความลับ, ไม่เก็บ env/keys/generated, commit ไปที่ branch `cloudflare-staging` เท่านั้น ไม่แก้ `main`. ต้องเลือกให้ app ของ Cloudflare เห็น **เฉพาะ repo ที่ได้รับอนุญาต**. [แนวทาง Cloudflare](https://developers.cloudflare.com/pages/configuration/git-integration/troubleshooting/#reconnect-a-github-repository) ระบุว่าการ reconnect อาจเริ่ม deploy จึงต้องตรวจ branch และ build settings ก่อนแตะเว็บออนไลน์.
2. แยกสร้าง Projects ชื่อใหม่สำหรับ staging เท่านั้น โดยใช้ root repo, branch `cloudflare-staging`, Node 22/pnpm ตาม lockfile และไม่มีคีย์ในตัวแปรสาธารณะ:

| หน้า | Build command จาก repo root | Output |
|---|---|---|
| Shop | `bash scripts/build-pages-next.sh shop` | `apps/storefront-web/out` |
| Seller | `bash scripts/build-pages-next.sh seller` | `apps/seller-web/out` |
| Company | `bash scripts/build-pages-next.sh center` | `apps/admin-web/out` |

3. ตั้ง `VELNOX_PAGES_CATALOG_ORIGIN` ให้เป็น HTTPS ของ Worker แค็ตตาล็อกทดสอบในบัญชีใหม่ **หลังตรวจว่ารันจริง** เท่านั้น. สคริปต์ไม่ยอม fallback ไป Worker เก่า และปิด auth/commerce/management URL สาธารณะ; ได้ไฟล์ static และ noindex. Catalog ใหม่ใช้ Neon projection read-only กับ role แยก ไม่คัดลอกข้อมูลลูกค้าและไม่เผย owner DSN.
4. ผูก Buyer Edge แบบ private กับบัญชีสังเคราะห์ใน Neon staging ผ่าน DSN role จำกัดและ secret คนละ environment, ผูก limiter/issuer แล้วทดสอบจาก Shop บัญชีใหม่ก่อนเปิด flag. รูปยังต้อง decode, strip metadata, quarantine และอนุมัติก่อนแสดง. Seller/Company และมือถือคง API สัญญาเดียวกัน แต่ยังไม่เปิดใช้ backend ใหม่จนกว่าจะผ่าน RBAC/checkout/storage บน staging.
5. ก่อนตัดระบบเดิม: ทดสอบ HTTP/JS/รายการสินค้า, CORS, signup/login/MFA, owner isolation, รูป, เลือกขนส่งและจ่ายเงิน sandbox; ตรวจแอปเดิมยังทำงานและตั้ง rollback. หลัง cutover แล้วเก็บสำรองและยืนยัน **รายชื่อทรัพยากรที่จะลบ**. ห้ามลบ bucket, Pages, Worker หรือฐานที่ยังมี dependency, ไม่แก้ DNS/เปิด production ระหว่าง staging.

## ชุด Git สำหรับพุช branch staging ที่ได้รับอนุมัติ
- ซ้อนซอร์สล่าสุดบน commit ฐานที่ตรวจแล้ว แก้การคอมไพล์โดยเก็บไฟล์ทดสอบ identity รุ่นเก่าใน `Docs-Main/archive/identity-test-drafts/` แทนการเอา draft เข้า suite; ไฟล์และประวัติของ main ไม่เปลี่ยน.
- GitHub ตอบ 403 `Resource not accessible by integration` ตอนเขียน Git objects และการเชื่อมที่ตรวจไม่แสดง App installation. ต้อง [ให้ GitHub App เข้าถึง repo `MnsEn2001/velnox`](https://github.com/apps/chatgpt-codex-connector/installations/select_target) แบบเลือกเฉพาะ repo หรือใช้บัญชีเจ้าของพุชชุด Git ที่ตรวจแล้ว. ไม่พุช credential, ไม่ force, ไม่ใช้ branch main.

## แค็ตตาล็อกบนบัญชีใหม่
- Worker แยก: `https://velnox-catalog-next-staging.ma0979354966-js91934.workers.dev`. ใช้เป็น `VELNOX_PAGES_CATALOG_ORIGIN` ของชุด Pages ใหม่เมื่อขั้น Git พร้อม. ยอมรับ CORS เฉพาะ `https://velnox-shop-next-staging.pages.dev`; ถ้า Cloudflare กำหนดชื่อ Pages จริงต่างออกไป ให้ปรับ origin เฉพาะชื่อนั้นก่อนเปิดหน้าเว็บ.
- Worker อ่าน projection แค็ตตาล็อกทดสอบใน Neon ผ่าน role `velnox_catalog_next_ro`. ตรวจจาก Neon แล้วว่าอ่าน view ได้ แต่ไม่มีสิทธิ์อ่านตาราง users หรือ insert สินค้า. รหัสเข้าใช้มีเฉพาะ Worker secret `NEON_READONLY_URL` ไม่เก็บใน Git หรือ public env.
- รูปสังเคราะห์ทั้ง 6 มาจากซอร์สเก็บใน R2 ส่วนตัว `velnox-catalog-assets-next-staging`; domain สาธารณะของ bucket ถูกปิด. Worker เสิร์ฟเฉพาะ 6 ชื่อรูปที่กำหนด. ลิงก์สินค้าไม่ชี้ไป Worker รูปบัญชีเดิมแล้ว. Bucket นี้คนละตัวกับรูปโปรไฟล์แบบกักกัน.
- ตรวจสดด้วย `VELNOX_NEXT_CATALOG_URL=https://velnox-catalog-next-staging.ma0979354966-js91934.workers.dev bash scripts/verify-catalog-next-live.sh` (อ่านอย่างเดียว). ไม่มีเส้นทางล็อกอิน, คำสั่งซื้อ, เขียนสินค้า หรือรูปโปรไฟล์. เว็บทั้งสามยังไม่เปลี่ยนจนกว่า GitHub App ให้สิทธิ์พุชและ Cloudflare Pages ยืนยันการเชื่อม repo ใหม่. ยังไม่ลบทรัพยากรเดิมและไม่เปิด Stream.

## ผลตรวจหน้าเว็บกับแค็ตตาล็อก staging บัญชีใหม่
- ติดตั้งจาก lockfile ด้วย Node 22 และ pnpm 9.15.0; static build ของ Shop, Seller และ Company ผ่านทั้งสาม และตรวจ `_headers` ว่ามี `noindex, nofollow`. ผลนี้ไม่ใช่การ deploy Cloudflare Pages.
- เพิ่ม `scripts/shop-next-live-browser-qa.cjs`. Chromium โหลดไฟล์ build ของ Shop ในเครื่องโดยใช้ origin ที่กำหนดไว้สำหรับ Pages staging; คำขอรายการสินค้า ค้นหา รายละเอียด และรูปออก HTTPS ไป Worker/R2 จริง ไม่จำลองคำตอบ API และไม่ข้ามการตรวจ TLS. URL ของ Shop ใช้เพื่อจำลอง origin ในเครื่องเท่านั้น ยังไม่ใช่ลิงก์เว็บออนไลน์.
- ผ่านที่ 320×640, 390×844, 768×1024, 844×390, 1440×900: รายการตัวอย่าง 6 รายการและรูปจาก R2 แสดงจริง, เปิดรายละเอียดและเลือกรุ่น, กด Escape ปิด, เพิ่มลงตะกร้าในเครื่องและยอดตรงราคา API, ไม่ล้นแนวนอน, ค้นหาไม่พบแล้วค้นกลับได้. ไม่มีคำขอแก้ข้อมูลไป Worker; ไม่เปิดบัญชีหรือสั่งซื้อ.
- รันซ้ำ: หลัง build Shop ให้กำหนด `VELNOX_NEXT_CATALOG_URL` เป็น URL ของ Worker ข้างต้น แล้วรัน `node scripts/shop-next-live-browser-qa.cjs` ด้วย Playwright/Chromium. ใช้ `PLAYWRIGHT_MODULE` และ `CHROMIUM_EXECUTABLE` เมื่อใช้เครื่องมือที่ติดตั้งแยก. บนเครื่องที่ใช้พร็อกซี ให้กำหนด `SHOP_QA_BROWSER_PROXY` และใช้ trust store ของโปรไฟล์ทดสอบที่ได้รับการตั้งค่าตามเครื่อง ห้ามปิดการตรวจ TLS.
- `pnpm run ci:verify`, `pnpm run openapi:check` (65 operations ไม่มี error), unit tests Catalog Worker (6/6), และ HTTP smoke สดของสินค้าทั้ง 6 ผ่าน. รอบนี้ไม่ได้รัน live auth, คำสั่งซื้อ, ชำระเงินจริง หรือแอปมือถือ.
- ตรวจผ่าน GitHub MCP: ยังไม่มี App installation และไม่พบ branch `cloudflare-staging` บนรีโมต. Cloudflare MCP ยืนยันว่า Pages ที่มีอยู่ยังชี้รีโปเดิม ไม่ได้แก้หรือลบโครงการออนไลน์.

## เงื่อนไข build ที่บังคับใช้กับชุด catalog-only
- `scripts/build-pages-next.sh` ล็อกชื่อ Worker ของบัญชี staging ที่ตรวจแล้ว และกำหนดค่า auth/checkout/management เป็นค่าว่างหรือปิดอย่างชัดเจน เพื่อให้ไฟล์ dotenv ไม่เปิดหน้าที่ไม่ได้รับรองโดยไม่ตั้งใจ. ถ้าย้าย Worker ให้ตรวจ URL ใหม่ก่อนเปลี่ยนค่าในสคริปต์.
- Shop ไม่รวมรายการและค่าขนส่งจำลองในตัวเว็บแล้ว; รูปจากโฟลเดอร์ fixture ไม่อยู่ใน Pages export แต่ยังเก็บต้นฉบับไว้สำหรับ R2 และการทดสอบ. หน้าร้านที่เปิดใช้คนละโหมดกับข้อมูลจริง: แสดงรายการสังเคราะห์ที่อ่านมาจากฐาน Neon staging จริง ป้ายกำกับชัดเจน.
- ตรวจบน static export ทั้งสามโดยตั้งค่า dotenv สังเคราะห์ที่พยายามเปิดบัญชี/คำสั่งซื้อและตั้ง API อื่น: ไม่พบ URL นั้นหรือโค้ดแสดงขนส่งจำลองในไฟล์ที่ได้. Chromium `node scripts/pages-next-closed-browser-qa.cjs` เปิดหน้า `/account` และ `/checkout` ของ Shop และหน้าแรก Seller/Company ที่ 320, 768 และ 1440 CSS px: ไม่มีฟอร์มรับข้อมูล ไม่มีการเรียก backend และไม่มีการล้นแนวนอน.
- หลังเอาโค้ดจำลองออก ทดสอบ `shop-next-live-browser-qa.cjs` ซ้ำผ่านครบ 5 ขนาดกับ Worker/R2 จริง และ unit tests สำหรับ checkout client ผ่าน 5/5. ไม่มีการเปลี่ยน deployment, Workers, Neon หรือ R2 ในรอบนี้; การพุชสาขา staging ยังต้องรอสิทธิ์ GitHub.
