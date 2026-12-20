import { randomBytes, randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { VelnoxError, type Actor } from "@velnox/business-core";
import { asQueryable, writeAudit } from "../common/persistence.js";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { DatabaseService } from "../database/database.service.js";
import { AuthService, hashToken, type TokenPair } from "./auth.service.js";
import { decryptMfaSecret, encryptMfaSecret, resolveMfaKey } from "./mfa-crypto.js";
import { buildOtpAuthUri, generateTotpSecret, verifyTotp } from "./totp.js";
import { formatRecoveryCode, MAX_VERIFICATION_ATTEMPTS, normalizeRecoveryCode } from "./verification-policy.js";

interface MfaRow {
  secret_ciphertext: string;
  secret_iv: string;
  secret_tag: string;
  status: string;
  last_used_step: string | number | null;
}

interface ChallengeRow {
  id: string;
  user_id: string;
  expires_at: Date;
  consumed_at: Date | null;
  attempts: number;
}

function parseLastStep(value: string | number | null): number | null {
  if (value === null) return null;
  const step = typeof value === "number" ? value : Number(value);
  return Number.isSafeInteger(step) ? step : null;
}

/** MFA (TOTP) สำหรับ admin: enroll → activate → login challenge → verify; recovery code ใช้ครั้งเดียว */
@Injectable()
export class MfaService {
  private readonly key: Buffer;

  constructor(
    @Inject(APP_CONFIG) config: AppConfig,
    private readonly db: DatabaseService,
    private readonly auth: AuthService,
  ) {
    this.key = resolveMfaKey({ mfaEncryptionKey: config.mfaEncryptionKey, jwtSecret: config.jwtSecret });
  }

  private now(): Date {
    return new Date();
  }

  private decryptRow(row: MfaRow): string {
    return decryptMfaSecret(
      { ciphertext: row.secret_ciphertext, iv: row.secret_iv, tag: row.secret_tag },
      this.key,
    );
  }

  /** เริ่ม enroll: สร้าง secret ใหม่ (เก็บแบบเข้ารหัส) + recovery codes 10 ชุด (คืน plaintext ครั้งเดียว) */
  async enroll(actor: Actor): Promise<{ secret: string; otpauthUri: string; recoveryCodes: string[] }> {
    const existing = await this.db.query<{ status: string }>("SELECT status FROM user_mfa WHERE user_id = $1", [
      actor.userId,
    ]);
    if (existing.rows[0]?.status === "active") {
      throw new VelnoxError("CONFLICT", "MFA is already active; disable it before enrolling again");
    }
    const { rows } = await this.db.query<{ email: string | null }>(
      "SELECT email FROM users WHERE id = $1 AND status = 'active'",
      [actor.userId],
    );
    const email = rows[0]?.email;
    if (!email) throw new VelnoxError("NOT_FOUND", "account not found");

    const secret = generateTotpSecret();
    const encrypted = encryptMfaSecret(secret, this.key);
    const recoveryCodes = Array.from({ length: 10 }, () => formatRecoveryCode(randomBytes(6)));

    await this.db.transaction(async (client) => {
      const q = asQueryable(client);
      await q.query(
        `INSERT INTO user_mfa (user_id, secret_ciphertext, secret_iv, secret_tag, status, last_used_step, activated_at, disabled_at)
         VALUES ($1, $2, $3, $4, 'pending', NULL, NULL, NULL)
         ON CONFLICT (user_id) DO UPDATE SET
           secret_ciphertext = EXCLUDED.secret_ciphertext,
           secret_iv = EXCLUDED.secret_iv,
           secret_tag = EXCLUDED.secret_tag,
           status = 'pending',
           last_used_step = NULL,
           activated_at = NULL,
           disabled_at = NULL,
           updated_at = now()`,
        [actor.userId, encrypted.ciphertext, encrypted.iv, encrypted.tag],
      );
      await q.query("DELETE FROM mfa_recovery_codes WHERE user_id = $1", [actor.userId]);
      for (const code of recoveryCodes) {
        await q.query("INSERT INTO mfa_recovery_codes (id, user_id, code_hash) VALUES ($1, $2, $3)", [
          randomUUID(),
          actor.userId,
          hashToken(normalizeRecoveryCode(code)),
        ]);
      }
      await writeAudit(q, {
        actorId: actor.userId,
        action: "auth.mfa_enroll_started",
        resourceType: "user",
        resourceId: actor.userId,
      });
    });

    return {
      secret,
      otpauthUri: buildOtpAuthUri({ issuer: "Velnox", accountName: email, secret }),
      recoveryCodes,
    };
  }

  /** ยืนยันการ enroll ด้วยรหัสจากแอป authenticator → เปิดใช้ MFA */
  async activate(actor: Actor, input: unknown): Promise<{ ok: true }> {
    const body = (input ?? {}) as { code?: unknown };
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!/^\d{6}$/.test(code)) throw new VelnoxError("VALIDATION_FAILED", "invalid authenticator code");

    const activated = await this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const { rows } = await q.query<MfaRow>(
        `SELECT secret_ciphertext, secret_iv, secret_tag, status, last_used_step
           FROM user_mfa WHERE user_id = $1 FOR UPDATE`,
        [actor.userId],
      );
      const mfa = rows[0];
      if (!mfa || mfa.status !== "pending") return false;
      let secret: string;
      try {
        secret = this.decryptRow(mfa);
      } catch {
        return false;
      }
      const result = verifyTotp({
        secret,
        code,
        nowMs: this.now().getTime(),
        lastUsedStep: parseLastStep(mfa.last_used_step),
      });
      if (!result.valid) return false;
      await q.query(
        `UPDATE user_mfa SET status = 'active', activated_at = now(), last_used_step = $2 WHERE user_id = $1`,
        [actor.userId, result.step],
      );
      await writeAudit(q, {
        actorId: actor.userId,
        action: "auth.mfa_activated",
        resourceType: "user",
        resourceId: actor.userId,
      });
      return true;
    });
    if (!activated) throw new VelnoxError("VALIDATION_FAILED", "invalid authenticator code");
    return { ok: true };
  }

  /**
   * แลก MFA challenge จาก login กับรหัส TOTP (6 หลัก) หรือ recovery code → ออก token ที่มี mfa=true
   * ทุกกรณีล้มเหลวคืน UNAUTHENTICATED ข้อความเดียวกัน และนับ attempts
   */
  async verifyChallenge(input: unknown): Promise<TokenPair> {
    const body = (input ?? {}) as { challengeToken?: unknown; code?: unknown };
    if (
      typeof body.challengeToken !== "string" ||
      body.challengeToken.length < 20 ||
      body.challengeToken.length > 256 ||
      typeof body.code !== "string" ||
      body.code.trim().length === 0 ||
      body.code.length > 64
    ) {
      throw new VelnoxError("UNAUTHENTICATED", "invalid MFA challenge or code");
    }
    const code = body.code.trim();
    const isTotp = /^\d{6}$/.test(code);

    const outcome = await this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const { rows } = await q.query<ChallengeRow>(
        `SELECT id, user_id, expires_at, consumed_at, attempts
           FROM mfa_challenges WHERE token_hash = $1 FOR UPDATE`,
        [hashToken(body.challengeToken as string)],
      );
      const challenge = rows[0];
      if (!challenge || challenge.consumed_at) return { kind: "invalid" as const };
      if (challenge.attempts >= MAX_VERIFICATION_ATTEMPTS) return { kind: "invalid" as const };
      if (new Date(challenge.expires_at).getTime() <= this.now().getTime()) return { kind: "invalid" as const };

      const fail = async (): Promise<{ kind: "invalid" }> => {
        await q.query("UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = $1", [challenge.id]);
        return { kind: "invalid" as const };
      };

      const user = await q.query<{ status: string }>("SELECT status FROM users WHERE id = $1", [challenge.user_id]);
      if (user.rows[0]?.status !== "active") return fail();

      const { rows: mfaRows } = await q.query<MfaRow>(
        `SELECT secret_ciphertext, secret_iv, secret_tag, status, last_used_step
           FROM user_mfa WHERE user_id = $1 FOR UPDATE`,
        [challenge.user_id],
      );
      const mfa = mfaRows[0];
      if (!mfa || mfa.status !== "active") return fail();

      let verified = false;
      let method: "totp" | "recovery_code" = "totp";

      if (isTotp) {
        let secret: string | null = null;
        try {
          secret = this.decryptRow(mfa);
        } catch {
          secret = null;
        }
        if (secret) {
          const result = verifyTotp({
            secret,
            code,
            nowMs: this.now().getTime(),
            lastUsedStep: parseLastStep(mfa.last_used_step),
          });
          if (result.valid) {
            verified = true;
            await q.query("UPDATE user_mfa SET last_used_step = $2 WHERE user_id = $1", [
              challenge.user_id,
              result.step,
            ]);
          }
        }
      } else {
        method = "recovery_code";
        const normalized = normalizeRecoveryCode(code);
        if (/^[0-9a-f]{8,32}$/.test(normalized)) {
          const used = await q.query<{ id: string }>(
            `UPDATE mfa_recovery_codes SET used_at = now()
              WHERE id = (
                SELECT id FROM mfa_recovery_codes
                 WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL
                 FOR UPDATE
              )
              RETURNING id`,
            [challenge.user_id, hashToken(normalized)],
          );
          verified = (used.rowCount ?? 0) > 0;
        }
      }

      if (!verified) return fail();

      await q.query("UPDATE mfa_challenges SET consumed_at = now(), attempts = attempts + 1 WHERE id = $1", [
        challenge.id,
      ]);
      const tokens = await this.auth.issueTokensForUser(challenge.user_id, true, q);
      await writeAudit(q, {
        actorId: challenge.user_id,
        action: "auth.login_mfa",
        resourceType: "user",
        resourceId: challenge.user_id,
        metadata: { method },
      });
      return { kind: "ok" as const, tokens };
    });

    if (outcome.kind !== "ok") throw new VelnoxError("UNAUTHENTICATED", "invalid MFA challenge or code");
    return outcome.tokens;
  }

  /** ปิด MFA ต้องยืนยันด้วยรหัส TOTP ปัจจุบัน + ลบ recovery codes ทั้งหมด */
  async disable(actor: Actor, input: unknown): Promise<{ ok: true }> {
    const body = (input ?? {}) as { code?: unknown };
    const code = typeof body.code === "string" ? body.code.trim() : "";
    if (!/^\d{6}$/.test(code)) throw new VelnoxError("VALIDATION_FAILED", "invalid authenticator code");

    const outcome = await this.db.transaction(async (client) => {
      const q = asQueryable(client);
      const { rows } = await q.query<MfaRow>(
        `SELECT secret_ciphertext, secret_iv, secret_tag, status, last_used_step
           FROM user_mfa WHERE user_id = $1 FOR UPDATE`,
        [actor.userId],
      );
      const mfa = rows[0];
      if (!mfa || mfa.status !== "active") return "not_active" as const;
      let secret: string;
      try {
        secret = this.decryptRow(mfa);
      } catch {
        return "invalid" as const;
      }
      const result = verifyTotp({
        secret,
        code,
        nowMs: this.now().getTime(),
        lastUsedStep: parseLastStep(mfa.last_used_step),
      });
      if (!result.valid) return "invalid" as const;

      await q.query(
        `UPDATE user_mfa SET status = 'disabled', disabled_at = now(), last_used_step = $2 WHERE user_id = $1`,
        [actor.userId, result.step],
      );
      await q.query("DELETE FROM mfa_recovery_codes WHERE user_id = $1", [actor.userId]);
      await writeAudit(q, {
        actorId: actor.userId,
        action: "auth.mfa_disabled",
        resourceType: "user",
        resourceId: actor.userId,
      });
      return "ok" as const;
    });

    if (outcome === "not_active") throw new VelnoxError("CONFLICT", "MFA is not active");
    if (outcome === "invalid") throw new VelnoxError("VALIDATION_FAILED", "invalid authenticator code");
    return { ok: true };
  }
}
