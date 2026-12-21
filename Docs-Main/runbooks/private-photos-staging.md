# R2 staging: พื้นที่กักกันรูปโปรไฟล์และปก (E07.01.03)

## สิ่งที่ทำได้ / ยังทำไม่ได้
- เส้นทาง `/v1/buyer/account/private-photos/avatar` และ `/cover` ใช้ Bearer ของผู้ซื้อ (PUT, GET, DELETE). PUT รับ PNG, JPEG หรือ WebP โดยจำกัด 1 MiB และ 2 MiB ตามลำดับ และตรวจลายเซ็นไฟล์ขั้นต้น ไม่ใช่ decoder/scanner. GET ส่งกลับเป็นไฟล์แนบเท่านั้น; ไม่ cache, ไม่ inline, ไม่มี public URL และไม่มีการนำไปแสดงหน้าโปรไฟล์จริง.
- บันทึกไปที่ R2 binding แยกสำหรับ quarantine. สองช่องต่อบัญชี การส่งใหม่แทนที่ช่องเดิม. ไม่รับชื่อไฟล์/เจ้าของ/key จากผู้ใช้. เคสทดสอบนี้ใช้ key คงที่จากรหัสบัญชีที่ตรวจแล้ว จึงยังไม่เพิ่มตาราง asset references/metadata. คง `buyer_preferences` สำหรับไอคอนและสีเดิม.
- Migration 0019 ให้ตรวจ buyer และ session จาก PostgreSQL ด้วยฟังก์ชันที่ไม่อ่านอีเมลหรือที่อยู่. PUT ตรวจอีกครั้งก่อนเขียนไฟล์. จำกัดการเรียกต่อบัญชีด้วย binding และปิดเมื่อขาด dependency.

## รันในเครื่อง (ไม่เสียเงิน)
`bash scripts/verify-buyer-edge-local.sh` หลังติดตั้ง Node 22, pnpm ตาม lockfile และกำหนด `VELNOX_QA_PG_BIN` เป็น PostgreSQL ในเครื่อง. ตรวจ PostgreSQL จริง, Workerd และ Miniflare R2 binding ในเครื่อง (ไม่เรียก R2 บนบัญชีจริง). ทดสอบไฟล์สังเคราะห์, เทียบไบต์, การแยกบัญชี, ไฟล์เกินขนาด/ประเภทไม่รองรับ, logout และลบ.

## UI สำหรับทดสอบในเครื่อง
- หน้า `/account` รองรับเลือกและบันทึกรูปโปรไฟล์กับรูปปกในพื้นที่ส่วนตัว, ตรวจว่ามีไฟล์ และลบหลังยืนยัน ไม่แสดงรูปดิบหรือ URL สาธารณะ ต้องเปิดทั้ง `NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT` และ `NEXT_PUBLIC_VELNOX_BUYER_PRIVATE_PHOTOS` และใช้ Worker issuer ที่ตรวจแล้วพร้อมบัญชีผู้ซื้อ. สคริปต์ Pages catalog-only บังคับ flag ทั้งคู่เป็น 0.
- เพิ่ม `VELNOX_QA_BROWSER_PHOTOS=1` ให้ `verify-buyer-edge-local.sh` เพื่อบิลด์หน้า Shop ด้วย origin ทดสอบเท่านั้น และรัน Chromium โดยใช้ UI จริงผ่าน Workerd, Nest issuer, PostgreSQL แบบทิ้งได้ และ Miniflare R2. ตั้ง `PLAYWRIGHT_MODULE` และ `CHROMIUM_EXECUTABLE` เมื่อใช้ไบนารีแยก. ไม่มีการส่งไฟล์ไปยัง Cloudflare หรือ Neon จริง.
- ผลผ่าน: ล็อกอิน, อัปโหลดรูปทั้งสองชนิด, บัญชีอื่นไม่เห็นไฟล์, ลบไฟล์จากบัญชีเจ้าของและตรวจสถานะ, ไม่แสดงรูปก่อนตรวจ และไม่มีการล้นแนวนอนที่ 320 / 390 / 768 / 1440 px. Client unit tests ตรวจขนาด/ประเภทไฟล์, origin, session และการยืนยันผลก่อนขึ้นข้อความสำเร็จ.

## ก่อนเปิดให้ผู้ใช้จริง
1. บัญชี Cloudflare ใหม่มี R2 private สำหรับ quarantine แล้วและทดสอบเขียน/อ่าน/ลบไฟล์ตัวอย่างใน bucket แยกแล้ว. Buyer Worker ที่ผูก bucket ยังปิด public endpoint/feature flags; Stream ยังไม่เปิด. อย่ารวมรายการค่าใช้จ่ายเข้าด้วยกัน: [R2 Standard มีโควตาฟรี](https://developers.cloudflare.com/r2/pricing/); ส่วน [Stream คิดค่าเก็บและส่งวิดีโอ](https://developers.cloudflare.com/stream/pricing/) และใช้กับคลิป/ไลฟ์แยกจาก R2. อย่าเปิดแพ็กเกจหรือบิลจากสคริปต์ทดสอบ.
2. เมื่อได้รับอนุมัติ R2 แล้ว สร้าง bucket Standard แยกเฉพาะ staging และ private: ไม่มี public domain, ไม่มี r2.dev, ไม่มี CORS bucket สาธารณะ. ผูก `BUYER_PRIVATE_PHOTOS` แบบ [Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/), `BUYER_PHOTO_RATE_LIMITER`, และ DSN staging แยกใน secret `EDGE_MEDIA_DATABASE_URL`. ให้ role `velnox_edge_media_auth` เพียง USAGE ของ schema buyer_edge กับ EXECUTE ของ `buyer_edge.can_access_private_media(uuid,uuid)`. ค่าเริ่มต้น `BUYER_EDGE_PRIVATE_MEDIA=0`.
3. ใช้บัญชีสังเคราะห์ทำ live smoke ภายใน staging: owner อัปโหลดรูปตัวอย่าง, ดาวน์โหลดเทียบไบต์, บัญชีอื่นอ่านไม่ได้, ลบแล้วได้ 404. อย่าเปิดจาก Pages ที่ยังไม่มี issuer ส่วนตัวและยังไม่ยืนยันอัตราจำกัด. ปิด flag หากทดสอบไม่ผ่าน.
4. ก่อนให้ลูกค้าใช้จริง: เพิ่ม decoding/resize/strip EXIF/scan และ workflow อนุมัติรูป, เก็บ asset record/owner ในฐานข้อมูล, ลบตามนโยบายบัญชีและ cleanup, ผูกเข้าหน้าโปรไฟล์โดยไม่แสดงไฟล์ quarantine. รูปสินค้าใช้สิทธิ์ร้านแยกต่างหาก. Stream ต้องทดสอบ upload→ready→HLS และ live ingest→playback ด้วย asset สังเคราะห์หลังอนุมัติค่าใช้จ่าย.
