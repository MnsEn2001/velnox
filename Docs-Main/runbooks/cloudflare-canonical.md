# Velnox: Cloudflare ชุดหลักหลังเคลียร์บัญชี

รีโป `MnsEn2001/velnox`; ชุดที่ตรวจแล้วอยู่ branch `cloudflare-staging`.
ยังไม่ผูก `main`: โหมดแรกเป็นแค็ตตาล็อกอ่านอย่างเดียว มีสินค้าและรูปตัวอย่าง ไม่รับบัญชีจริง ไม่เปิดสั่งซื้อ เขียนข้อมูล หรือรับเงิน.

| Resource | บทบาท | แหล่งซอร์ส/ตั้งค่า |
|---|---|---|
| Pages `velshop` | หน้าร้านผู้ซื้อ | `bash scripts/build-pages-canonical.sh shop` → `apps/storefront-web/out` |
| Pages `velseller` | เว็บผู้ขาย | `bash scripts/build-pages-canonical.sh seller` → `apps/seller-web/out` |
| Pages `velcenter` | เว็บบริษัท | `bash scripts/build-pages-canonical.sh center` → `apps/admin-web/out` |
| Workers `velnox-api` | HTTP API; ตอนนี้เปิดเฉพาะ health + catalog | `apps/velnox-api/wrangler.toml` |
| R2 `velnox-storage` | รูป, ไฟล์ และพื้นที่สำหรับวิดีโอในอนาคต | Standard APAC, private, ไม่เปิด r2.dev หรือ custom domain |

## Worker และ R2

- `https://velnox-api.ma0979354966-js91934.workers.dev/health` ตอบ `catalog-only`. CORS อนุญาตเพียง `https://velshop.pages.dev`. ถ้า Pages คืนชื่อโฮสต์อื่น ให้ตรวจชื่อจาก Cloudflare แล้วแก้ชื่อที่อนุญาตแบบเจาะจงก่อนเปิดเว็บ.
- `NEON_READONLY_URL` อยู่ใน Worker Secret เท่านั้น ผูก role `velnox_catalog_main_ro` ซึ่งอ่านเฉพาะ view แค็ตตาล็อกบน Neon สาขาทดสอบ ไม่อ่านตารางผู้ใช้ ไม่เขียนตารางสินค้า. Worker ปฏิเสธเมื่อพบแถวที่ไม่ได้อยู่ในชุดตัวอย่างทั้งหก.
- R2 binding `CATALOG_DEMO_ASSETS` ชี้ `velnox-storage`; API เปิดเฉพาะไฟล์ตัวอย่างหกไฟล์ที่มีรายการอนุญาตในซอร์ส จาก prefix `catalog/fixtures/`. ไม่เปิดให้ฝากหรืออ่านไฟล์ทั่วไปผ่าน URL นี้.
- ไม่ได้เปิด Stream, อัปโหลดคลิปจากเว็บ, ไลฟ์ หรือระบบดูวิดีโอ. งานนั้นต้องมีเส้นทางอัปโหลดและประมวลผลสื่อแยกก่อนเปิดรับไฟล์.
- ตรวจในเครื่อง: `node --test apps/{catalog-edge,catalog-next-staging,velnox-api}/src/worker.test.mjs` และ Wrangler dry-run จาก `services/gateway` โดยใช้ config `../../apps/velnox-api/wrangler.toml`. ตรวจปลายทางจริงแบบอ่านอย่างเดียวด้วย `bash scripts/verify-velnox-api-live.sh`.

## GitHub และ Pages ที่เปิดให้ทดสอบ

- [VelShop](https://velshop.pages.dev/), [VelSeller](https://velseller.pages.dev/) และ [VelCenter](https://velcenter.pages.dev/) เชื่อม GitHub และบิลด์จาก `cloudflare-staging` แล้ว. ถ้าเจอ `8000011` อีก ให้ตรวจ Git installation ตามขั้นตอนถัดไป ไม่สร้าง Direct Upload ทับชื่อ.
- เจ้าของเปิด **Workers & Pages → Create application → Pages → Import an existing Git repository** ในบัญชี Cloudflare นี้ แล้วเชื่อมแอป **Cloudflare Workers & Pages** กับ GitHub `MnsEn2001`. ให้สิทธิ์เฉพาะ `MnsEn2001/velnox` และตรวจว่าเห็นรีโปใน Cloudflare. สิทธิ์ของ ChatGPT GitHub connector ไม่ทดแทนการอนุญาตแอปนี้.
- ตั้งชื่อ Pages ตามตาราง, production branch ของแต่ละโปรเจกต์เป็น `cloudflare-staging`, ปิด build สำหรับ preview จาก branch อื่น, root เป็นที่ตั้งรีโป, เลือก Node 22 และ pnpm 9.15.0. ตั้ง `VELNOX_PAGES_CATALOG_ORIGIN=https://velnox-api.ma0979354966-js91934.workers.dev`.
- คำสั่งเต็มเมื่อกำหนด `SKIP_DEPENDENCY_INSTALL=true`: `npx --yes --package=pnpm@9.15.0 --call 'pnpm install --frozen-lockfile && bash scripts/build-pages-canonical.sh shop'` (เปลี่ยน argument เป็น `seller` / `center`).
- ต้องยืนยันหน้า HTML, JavaScript/CSS, noindex และทั้งหน้า Shop กับ API/รูปจริงหลัง build. Seller/Company ไม่รับรหัสผ่านจนกว่าจะผูก management/issuer ที่ทดสอบแล้ว. Worker รุ่นออนไลน์ขึ้นจากซอร์สที่ตรวจแล้วด้วย Cloudflare API. GitHub Actions ตรวจเทสต์และบันเดิลแบบ dry-run เมื่อซอร์ส Worker เปลี่ยน แต่ไม่ publish หรือสลับเวอร์ชันอยู่เอง.

## ตรวจแอป Android และ iOS โดยไม่แตะคีย์จริง

- Workflow `.github/workflows/velnox-mobile-staging.yml` ใช้เฉพาะสาขา `cloudflare-staging` เมื่อโค้ดมือถือหรือ workflow เปลี่ยน. Android ตรวจ analyze และ unit/widget tests แล้วคอมไพล์ APK ของแพ็กเกจ `.preview`; macOS คอมไพล์สำหรับ iOS Simulator แบบไม่เซ็น.
- โหมดแค็ตตาล็อกใช้ `--dart-define=VELNOX_CATALOG_ONLY=true` และ `--dart-define=VELNOX_API_BASE_URL=https://velnox-api.ma0979354966-js91934.workers.dev`. ข้อมูลสินค้าเป็นชุดทดสอบจาก Neon/R2, ไม่เปิดรับบัญชีจริงหรือสั่งซื้อในโหมดนี้.
- Workflow ไม่เผยแพร่ไฟล์เซ็น debug เป็นอัปเดตของแอปเดิม. ก่อนส่ง APK ให้ติดตั้งทับหรือส่ง TestFlight ต้องใช้คีย์/Bundle ID เดิมที่ตรวจยืนยันแล้วตาม [คู่มือการเซ็นแอป](../SIGNING-TH.md).
