# ADR 0001 — Cloudflare-first runtime (v1.1)

- สถานะ: Accepted (สถาปัตยกรรมหลักของ Velnox)
- ที่มา: Docs-Main/docs/02-architecture.md, Docs-Main/docs/14-cloudflare.md, Docs-Main/docs/15-runtime-matrix.md

## บริบท
Velnox เป็น marketplace หลายร้านค้าที่ต้องมี public API, realtime, media, asynchronous events และฐานข้อมูลที่เป็น source of truth ร่วมกัน ระบบต้องแยก dev/staging/production และห้ามประกาศว่า production พร้อมก่อนผ่าน release gates ใน Docs-Main/docs/20-release-gates.md

## การตัดสินใจ
1. **Neon PostgreSQL** เป็น source of truth ใช้ pooled URL กับ Node services, direct URL สำหรับ migration และ Hyperdrive เมื่อ Worker driver ผ่าน POC
2. **NestJS modular monolith** รันบน Node container (Cloudflare Containers หลัง POC หรือ managed container ภายนอก) เป็น origin ที่ถูก authenticate จาก gateway เท่านั้น
3. **Cloudflare Worker gateway** ที่ `api.<domain>` ทำหน้าที่รับ request สาธารณะ, ลบ internal headers จาก client, ใส่ service credential, correlation ID, ตรวจ rate/size และ proxy ไป origin
4. **Next.js dynamic (storefront/seller/creator/admin/support)** ผ่าน OpenNext บน Workers; business/docs เป็น static export ไป Pages
5. **Durable Objects** สำหรับห้องแชท/ไลฟ์, **Queues + DLQ** สำหรับ async events, **Cron** สำหรับ outbox sweep/reconciliation, **R2 + Stream** สำหรับ media
6. **Redis + BullMQ** ใช้เฉพาะงานที่ต้อง persistent Node runtime (worker container) ห้ามใช้ใน Worker request handler และห้ามส่ง job เดียวสองระบบโดยไม่มี dedupe
7. **Meilisearch** ใช้เป็น managed/container; ระหว่าง Foundation ใช้ PostgreSQL search ก่อน
8. **Push**: FCM HTTP v1 และ APNs สำหรับ iOS
9. ตรรกะธุรกิจการเงินอยู่ที่ `packages/business-core` (pure TypeScript) และถูกเรียกจากทั้ง NestJS origin และ Worker handler โดยไม่เขียนซ้ำสองชุด

## ผลที่ตามมา
- ทุก mutation ต้องตรวจสิทธิ์และ tenant ฝั่ง server; เงินใช้ integer satang; ledger append-only
- ห้าม deploy production อัตโนมัติ ต้องมี protected environment + manual approval
- ทุก resource แยก staging/production: Worker names, R2 buckets, queues/DLQ, DO namespaces, Hyperdrive configs, Stream credentials, secrets
- ยังไม่มี resource IDs จริงใน repo; ไฟล์ `wrangler.toml` ใช้ placeholder ที่ต้องแทนก่อน deploy

## สิ่งที่ยังพิสูจน์ไม่ได้ในสภาพแวดล้อมนี้
- ไม่มี Cloudflare account/Neon/Stream/FCM credentials จริง จึงยังไม่ผ่าน POC ตาม G0
- ไม่มี shell/package runner ในสภาพแวดล้อมนี้ จึงยังไม่ได้รัน `pnpm install`, lint, typecheck, test หรือ build
