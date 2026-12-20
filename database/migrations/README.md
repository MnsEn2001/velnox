# Migration notes

- `database/001_core.sql` เป็น starter schema เดิมของ blueprint (ห้ามแก้ย้อนหลัง)
- migration ใหม่ทั้งหมดอยู่ที่ `database/migrations/NNNN_*.sql` เรียงตามชื่อไฟล์
- runner: `packages/database/src/migrate.mjs`
  - ต้องใช้ `DATABASE_URL` แบบ direct (ไม่ใช่ pooled Neon endpoint) — runner จะปฏิเสธ URL ที่มี `-pooler`
  - ตรวจ sha256 checksum ของทุกไฟล์ที่ apply แล้ว; ถ้าไฟล์ถูกแก้จะหยุดทันที
  - ใช้ `pg_advisory_lock` กันการรันซ้อนกัน และแต่ละไฟล์รันใน transaction เดียว
  - `--status` ดูสถานะ, `--dry-run` ดูรายการที่จะรัน
- กลยุทธ์ production: expand/contract — ห้าม DROP/DELETE แบบทำลายข้อมูลใน migration เดียว ให้เพิ่มคอลัมน์/ตารางก่อน แล้วค่อยเก็บกวาดภายหลังพร้อม backup
- ทุก migration ต้องมีบันทึก rollback แบบ manual (forward-only) ด้านล่าง

## 0004_identity_buyer_backfill.sql
- Forward-only: เติม platform role `buyer` ใน `user_roles` ให้ผู้ใช้เดิมที่ยังไม่มี (idempotent ด้วย `ON CONFLICT (user_id, role) DO NOTHING`) — แก้บั๊กบัญชีเดิมที่สมัครก่อน `AuthService.register` จะเพิ่ม buyer role
- Rollback: ไม่แนะนำให้ลบ buyer ออกจากบัญชีเดิม; หากจำเป็นใน staging ให้ลบแถว `user_roles` ที่ role = 'buyer' และ granted_at ที่ migration สร้าง เฉพาะผู้ใช้ที่ตรวจแล้วว่าไม่ควรได้ role นี้ แล้วลบชื่อไฟล์ออกจาก `schema_migrations`

## 0003_identity_seller.sql
- Expand: ตาราง `email_verification_tokens`, `phone_verification_codes`, `password_reset_tokens`, `user_mfa`, `mfa_recovery_codes`, `mfa_challenges`, `store_invitations`; ขยาย `stores` (สถานะ `draft`/`rejected`/`closed`, timestamps, reviewer, reason, trigger updated_at) และ default status เป็น `draft`; เพิ่มคอลัมน์ `sessions.mfa_verified`; เพิ่ม index `stores_owner_idx` และ `store_members_user_idx`
- หมายเหตุ: `ALTER TABLE stores DROP CONSTRAINT IF EXISTS stores_status_check` แล้วสร้างใหม่ — แถวเดิมที่มีสถานะ `pending`/`approved`/`suspended` ยังผ่าน check ใหม่
- ข้อจำกัด: `store_invitations` ตั้ง FK `invited_by`/`accepted_by` ไปที่ `users(id)` — ต้องมีผู้เชิญและผู้รับเป็น user จริง; secret TOTP เก็บเป็น ciphertext/iv/tag (AES-256-GCM) ไม่มี plaintext
- Rollback (manual, staging เท่านั้น): drop ตาราง `store_invitations`, `mfa_challenges`, `mfa_recovery_codes`, `user_mfa`, `password_reset_tokens`, `phone_verification_codes`, `email_verification_tokens`; drop trigger/index ที่เพิ่ม; คืน default `stores.status` เป็น `pending` และคืน check constraint เดิม (`pending`,`approved`,`suspended`) เฉพาะเมื่อไม่มีข้อมูลสถานะใหม่; drop คอลัมน์ที่เพิ่มใน `stores`; ลบแถว schema_migrations ที่ชื่อไฟล์นี้
- ยังไม่ได้ทดสอบกับ PostgreSQL จริงในสภาพแวดล้อมนี้ (ไม่มี runtime/shell) — ต้องรันใน staging ก่อนถือว่าผ่าน

## 0002_identity_foundation.sql
- Expand: เพิ่มคอลัมน์ users, ตาราง user_roles, sessions, consents, idempotency_keys, inbox_dedupe, audit_log และคอลัมน์ outbox
- ข้อจำกัด: `ALTER TABLE store_members ADD CONSTRAINT` จะ error ถ้ามีข้อมูลเดิมที่ role ไม่ตรง — ฐานข้อมูลใหม่ยังไม่มีข้อมูล
- Rollback (manual, staging เท่านั้น): drop ตารางที่เพิ่มใหม่ (sessions, consents, user_roles, idempotency_keys, inbox_dedupe, audit_log), drop คอลัมน์ที่เพิ่มใน users/store_members/outbox, drop function set_updated_at/forbid_audit_mutation, ลบแถว schema_migrations ที่ชื่อไฟล์นี้
- ยังไม่ได้ทดสอบกับ PostgreSQL จริงในสภาพแวดล้อมนี้ (ไม่มี runtime/shell) — ต้องรันใน staging ก่อนถือว่าผ่าน
