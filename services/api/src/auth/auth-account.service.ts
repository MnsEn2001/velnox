import { randomInt, randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import * as argon2 from "argon2";
import { assertValidConsent, VelnoxError, type Actor } from "@velnox/business-core";
import { asQueryable, enqueueOutbox, writeAudit, type Queryable } from "../common/persistence.js";
import { DatabaseService } from "../database/database.service.js";
import { AuthService, hashToken, newOpaqueToken } from "./auth.service.js";
import { normalizeEmail, validateEmail, validatePassword } from "./session-policy.js";
import {
  decideOneTimeToken,
  EMAIL_VERIFICATION_TTL_MINUTES,
  MAX_VERIFICATION_ATTEMPTS,
  normalizePhone,
  PASSWORD_RESET_TTL_MINUTES,
  PHONE_CODE_TTL_MINUTES,
  validatePhone,
} from "./verification-policy.js";

export interface SessionSummary {
  id: string;
  status: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  current: boolean;
}

interface OneTimeRow {
  id: string;
  expires_at: Date;
  consumed_at: Date | null;
  invalidated_at: Date | null;
  attempts: number;
}

function toPolicyRecord(row: OneTimeRow) {
  return {
    expiresAt: new Date(row.expires_at),
    consumedAt: row.consumed_at ? new Date(row.consumed_at) : null,
    invalidatedAt: row.invalidated_at ? new Date(row.invalidated_at) : null,
    attempts: row.attempts,
  };
}

/** บัญชี: ยืนยันอีเมล/เบอร์โทร, รีเซ็ตรหัสผ่านแบบไม่เปิดเผยบัญชี, session, consent */
@Injectable()
export class AuthAccountService {
  constructor(
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
  ) {}

  private now(): Date {
    return new Date();
  }

  private assertOpaqueToken(value: unknown, field: string): string {
    if (typeof value !== "string" || value.length < 20 || value.length > 256) {
      throw new VelnoxError("VALIDATION_FAILED", `invalid ${field}`, [
        { field, message: "token is invalid or expired" },
      ]);
    }
    return value;
  }

  // ---------- email verification ----------

  async requestEmailVerification(actor: Actor): Promise<{ accepted: true }> {
    const { rows } = await this.db.query<{ email: string | null; email_verified_at: Date | null }>(
      "SELECT email, email_verified_at FROM users WHERE id = $1 AND status = 'active'",
      [actor.userId],
    );
    const user = rows[0];
    if (!user?.email) throw new VelnoxError("NOT_FOUND", "account not found");
    if (user.email_verified_at) return { accepted: true };

    const token = newOpaqueToken();
    const expiresAt = new Date(this.now().getTime() + EMAIL_VERIFICATION_TTL_MINUTES * 60_000);
    await this.db.transaction(async (client) => {
      const q = asQueryable(client);
      await q.query(
        `UPDATE email_verification_tokens SET invalidated_at = now()
          WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
        [actor.userId],
      );
      await q.query(
        `INSERT INTO email_verification_tokens (id, user_id, email, token_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [randomUUID(), actor.userId, user.email, hashToken(token), expiresAt.toISOString()],
      );
      await writeAudit(q, {
        actorId: actor.userId,
        action: "auth.email_verification_requested",
        resourceType: "user",
        resourceId: actor.userId,
      });
      await enqueueOutbox(q, {
        type: "auth.email_verification_requested",
        aggregateId: actor.userId,
        payload: {
          userId: actor.userId,
          recipient: user.email,
          verificationToken: token,
          expiresAt: expiresAt.toISOString(),
        },
      });
    });
    return { accepted: true };
  }

  async confirmEmailVerification(actor: Actor, input: unknown): Promise<{ ok: true }> {
    const body = (input ?? {}) as { token?: unknown };
    const token = this.assertOpaqueToken(body.token, "token");

    const outcome = await this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const { rows } = await q.query<OneTimeRow & { email: string }>(
        `SELECT id, email, expires_at, consumed_at, invalidated_at, attempts
           FROM email_verification_tokens
          WHERE token_hash = $1 AND user_id = $2
          FOR UPDATE`,
        [hashToken(token), actor.userId],
      );
      const row = rows[0];
      if (!row) return false;
      const state = decideOneTimeToken(toPolicyRecord(row), this.now(), MAX_VERIFICATION_ATTEMPTS);
      await q.query("UPDATE email_verification_tokens SET attempts = attempts + 1 WHERE id = $1", [row.id]);
      if (state !== "valid") return false;

      await q.query("UPDATE email_verification_tokens SET consumed_at = now() WHERE id = $1", [row.id]);
      await q.query("UPDATE users SET email_verified_at = now() WHERE id = $1 AND email = $2", [
        actor.userId,
        row.email,
      ]);
      await writeAudit(q, {
        actorId: actor.userId,
        action: "auth.email_verified",
        resourceType: "user",
        resourceId: actor.userId,
      });
      return true;
    });
    if (!outcome) throw new VelnoxError("VALIDATION_FAILED", "invalid or expired verification token");
    return { ok: true };
  }

  // ---------- phone verification ----------

  async requestPhoneVerification(actor: Actor, input: unknown): Promise<{ accepted: true }> {
    const body = (input ?? {}) as { phone?: unknown };
    const phoneError = validatePhone(body.phone);
    if (phoneError) throw new VelnoxError("VALIDATION_FAILED", "invalid phone", [phoneError]);
    const phone = normalizePhone(body.phone as string);

    // ไม่เปิดเผยว่าเบอร์ถูกใช้กับบัญชีอื่นแล้ว: ตอบ accepted เหมือนกันแต่ไม่สร้างรหัส
    const taken = await this.db.query("SELECT 1 FROM users WHERE phone = $1 AND id <> $2", [phone, actor.userId]);
    if ((taken.rowCount ?? 0) > 0) return { accepted: true };

    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const expiresAt = new Date(this.now().getTime() + PHONE_CODE_TTL_MINUTES * 60_000);
    await this.db.transaction(async (client) => {
      const q = asQueryable(client);
      await q.query(
        `UPDATE phone_verification_codes SET invalidated_at = now()
          WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
        [actor.userId],
      );
      await q.query(
        `INSERT INTO phone_verification_codes (id, user_id, phone, code_hash, expires_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [randomUUID(), actor.userId, phone, hashToken(code), expiresAt.toISOString()],
      );
      await writeAudit(q, {
        actorId: actor.userId,
        action: "auth.phone_verification_requested",
        resourceType: "user",
        resourceId: actor.userId,
      });
      await enqueueOutbox(q, {
        type: "auth.phone_verification_requested",
        aggregateId: actor.userId,
        payload: {
          userId: actor.userId,
          recipientPhone: phone,
          code,
          expiresAt: expiresAt.toISOString(),
        },
      });
    });
    return { accepted: true };
  }

  async confirmPhoneVerification(actor: Actor, input: unknown): Promise<{ ok: true }> {
    const body = (input ?? {}) as { code?: unknown };
    if (typeof body.code !== "string" || !/^\d{6}$/.test(body.code.trim())) {
      throw new VelnoxError("VALIDATION_FAILED", "invalid verification code");
    }
    const codeHash = hashToken(body.code.trim());

    const outcome = await this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const { rows } = await q.query<OneTimeRow & { phone: string; code_hash: string }>(
        `SELECT id, phone, code_hash, expires_at, consumed_at, invalidated_at, attempts
           FROM phone_verification_codes
          WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL
          ORDER BY created_at DESC
          LIMIT 1
          FOR UPDATE`,
        [actor.userId],
      );
      const row = rows[0];
      if (!row) return false;
      const state = decideOneTimeToken(toPolicyRecord(row), this.now(), MAX_VERIFICATION_ATTEMPTS);
      await q.query("UPDATE phone_verification_codes SET attempts = attempts + 1 WHERE id = $1", [row.id]);
      if (state !== "valid" || row.code_hash !== codeHash) return false;

      // กันชนกับบัญชีอื่นที่อาจเพิ่งยืนยันเบอร์เดียวกัน — คืน false แบบไม่ระบุสาเหตุ
      const taken = await q.query("SELECT 1 FROM users WHERE phone = $1 AND id <> $2", [row.phone, actor.userId]);
      if ((taken.rowCount ?? 0) > 0) return false;

      await q.query("UPDATE phone_verification_codes SET consumed_at = now() WHERE id = $1", [row.id]);
      await q.query("UPDATE users SET phone = $2, phone_verified_at = now() WHERE id = $1", [actor.userId, row.phone]);
      await writeAudit(q, {
        actorId: actor.userId,
        action: "auth.phone_verified",
        resourceType: "user",
        resourceId: actor.userId,
      });
      return true;
    });
    if (!outcome) throw new VelnoxError("VALIDATION_FAILED", "invalid or expired verification code");
    return { ok: true };
  }

  // ---------- password reset (ไม่เปิดเผยว่ามีบัญชีอยู่หรือไม่) ----------

  async forgotPassword(input: unknown): Promise<{ accepted: true }> {
    const body = (input ?? {}) as { email?: unknown };
    const emailError = validateEmail(body.email);
    if (emailError) throw new VelnoxError("VALIDATION_FAILED", "invalid email", [emailError]);
    const email = normalizeEmail(body.email as string);

    const { rows } = await this.db.query<{ id: string; status: string }>(
      "SELECT id, status FROM users WHERE email = $1",
      [email],
    );
    const user = rows[0];
    if (user && user.status === "active") {
      const token = newOpaqueToken();
      const expiresAt = new Date(this.now().getTime() + PASSWORD_RESET_TTL_MINUTES * 60_000);
      await this.db.transaction(async (client) => {
        const q = asQueryable(client);
        await q.query(
          `UPDATE password_reset_tokens SET invalidated_at = now()
            WHERE user_id = $1 AND consumed_at IS NULL AND invalidated_at IS NULL`,
          [user.id],
        );
        await q.query(
          `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at)
           VALUES ($1, $2, $3, $4)`,
          [randomUUID(), user.id, hashToken(token), expiresAt.toISOString()],
        );
        await writeAudit(q, {
          actorId: user.id,
          action: "auth.password_reset_requested",
          resourceType: "user",
          resourceId: user.id,
        });
        await enqueueOutbox(q, {
          type: "auth.password_reset_requested",
          aggregateId: user.id,
          payload: { userId: user.id, recipient: email, resetToken: token, expiresAt: expiresAt.toISOString() },
        });
      });
    }
    return { accepted: true };
  }

  async resetPassword(input: unknown): Promise<{ ok: true }> {
    const body = (input ?? {}) as { token?: unknown; newPassword?: unknown };
    const token = this.assertOpaqueToken(body.token, "token");
    const passwordErrors = validatePassword(body.newPassword);
    if (passwordErrors.length > 0) {
      throw new VelnoxError("VALIDATION_FAILED", "password does not meet policy", passwordErrors);
    }
    const passwordHash = await argon2.hash(body.newPassword as string, { type: argon2.argon2id });

    const outcome = await this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const { rows } = await q.query<OneTimeRow & { user_id: string }>(
        `SELECT id, user_id, expires_at, consumed_at, invalidated_at, attempts
           FROM password_reset_tokens
          WHERE token_hash = $1
          FOR UPDATE`,
        [hashToken(token)],
      );
      const row = rows[0];
      if (!row) return false;
      const state = decideOneTimeToken(toPolicyRecord(row), this.now(), MAX_VERIFICATION_ATTEMPTS);
      await q.query("UPDATE password_reset_tokens SET attempts = attempts + 1 WHERE id = $1", [row.id]);
      if (state !== "valid") return false;

      await q.query("UPDATE password_reset_tokens SET consumed_at = now() WHERE id = $1", [row.id]);
      await q.query("UPDATE users SET password_hash = $2 WHERE id = $1 AND status = 'active'", [
        row.user_id,
        passwordHash,
      ]);
      // รีเซ็ตรหัสผ่านต้องตัด session เดิมทั้งหมด (กันผู้โจมตีที่ถือ token อยู่)
      await this.auth.revokeAllSessions(row.user_id, "password_reset", q);
      await writeAudit(q, {
        actorId: row.user_id,
        action: "auth.password_reset",
        resourceType: "user",
        resourceId: row.user_id,
      });
      return true;
    });
    if (!outcome) throw new VelnoxError("VALIDATION_FAILED", "invalid or expired reset token");
    return { ok: true };
  }

  // ---------- sessions ----------

  async listSessions(actor: Actor, currentSessionId: string | null): Promise<{ items: SessionSummary[] }> {
    const { rows } = await this.db.query<{
      id: string;
      status: string;
      created_at: Date;
      expires_at: Date;
      revoked_at: Date | null;
    }>(
      `SELECT id, status, created_at, expires_at, revoked_at
         FROM sessions
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT 50`,
      [actor.userId],
    );
    return {
      items: rows.map((row) => ({
        id: row.id,
        status: row.status,
        createdAt: new Date(row.created_at).toISOString(),
        expiresAt: new Date(row.expires_at).toISOString(),
        revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
        current: currentSessionId !== null && row.id === currentSessionId,
      })),
    };
  }

  async revokeSession(actor: Actor, sessionId: string): Promise<{ ok: true }> {
    if (!/^[0-9a-f-]{36}$/i.test(sessionId)) throw new VelnoxError("VALIDATION_FAILED", "invalid session id");
    const result = await this.db.query(
      `UPDATE sessions SET status = 'revoked', revoked_at = now(), revoke_reason = 'user_revoked'
        WHERE id = $1 AND user_id = $2 AND status = 'active'`,
      [sessionId, actor.userId],
    );
    if ((result.rowCount ?? 0) === 0) throw new VelnoxError("NOT_FOUND", "session not found");
    await writeAudit(this.db as unknown as Queryable, {
      actorId: actor.userId,
      action: "auth.session_revoked",
      resourceType: "session",
      resourceId: sessionId,
    });
    return { ok: true };
  }

  async revokeAllOwnSessions(actor: Actor): Promise<{ revoked: number }> {
    const revoked = await this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const count = await this.auth.revokeAllSessions(actor.userId, "user_revoke_all", q);
      await writeAudit(q, {
        actorId: actor.userId,
        action: "auth.sessions_revoked_all",
        resourceType: "user",
        resourceId: actor.userId,
        metadata: { revoked: count },
      });
      return count;
    });
    return { revoked };
  }

  // ---------- consents ----------

  async listConsents(actor: Actor): Promise<{
    items: Array<{ type: string; version: string; grantedAt: string; revokedAt: string | null }>;
  }> {
    const { rows } = await this.db.query<{ consent_type: string; version: string; granted_at: Date; revoked_at: Date | null }>(
      `SELECT consent_type, version, granted_at, revoked_at
         FROM consents
        WHERE user_id = $1
        ORDER BY granted_at DESC`,
      [actor.userId],
    );
    return {
      items: rows.map((row) => ({
        type: row.consent_type,
        version: row.version,
        grantedAt: new Date(row.granted_at).toISOString(),
        revokedAt: row.revoked_at ? new Date(row.revoked_at).toISOString() : null,
      })),
    };
  }

  async grantConsent(actor: Actor, input: unknown): Promise<{ ok: true }> {
    const body = (input ?? {}) as { consentType?: unknown; version?: unknown };
    const consent = assertValidConsent(body.consentType, body.version);
    await this.db.transaction(async (client) => {
      const q = asQueryable(client);
      await q.query(
        `INSERT INTO consents (id, user_id, consent_type, version)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, consent_type, version)
         DO UPDATE SET granted_at = now(), revoked_at = NULL`,
        [randomUUID(), actor.userId, consent.type, consent.version],
      );
      await writeAudit(q, {
        actorId: actor.userId,
        action: "auth.consent_granted",
        resourceType: "consent",
        resourceId: null,
        metadata: { consentType: consent.type, version: consent.version },
      });
    });
    return { ok: true };
  }
}
