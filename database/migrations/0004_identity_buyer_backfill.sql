-- 0004_identity_buyer_backfill.sql
-- V01-02: บัญชีเดิมก่อนแก้การสมัครต้องมี platform role buyer เป็นค่าตั้งต้น
-- forward-only; รันซ้ำได้อย่างปลอดภัยเพราะมี ON CONFLICT DO NOTHING

INSERT INTO user_roles (user_id, role, granted_at, revoked_at)
SELECT id, 'buyer', now(), NULL
FROM users
ON CONFLICT (user_id, role) DO NOTHING;
