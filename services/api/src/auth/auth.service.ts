import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import * as argon2 from "argon2";
import { VelnoxError } from "@velnox/business-core";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { DatabaseService } from "../database/database.service.js";
import { signAccessToken } from "./jwt.js";
import { MFA_CHALLENGE_TTL_SECONDS } from "./verification-policy.js";
import {
  decideRefresh,
  normalizeEmail,
  validateConsent,
  validateEmail,
  validatePassword,
  type SessionRecord,
  type SessionStatus,
} from "./session-policy.js";

const ARGON2_OPTIONS: argon2.Options = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: number;
  refreshTokenExpiresIn: number;
}

/** ผลลัพธ์ login เมื่อบัญชีเปิด MFA: ต้องเอา challengeToken ไปแลกกับรหัส TOTP/recovery code */
export interface MfaChallenge {
  mfaRequired: true;
  challengeToken: string;
  expiresIn: number;
}

export type LoginResult = TokenPair | MfaChallenge;

export interface Queryable {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

/** hash โทเคน/รหัสใช้ครั้งเดียวแบบ deterministic (SHA-256 hex) — เก็บเฉพาะ hash ใน DB */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** โทเคนสุ่ม opaque 32 ไบต์ (base64url) สำหรับ email/reset/challenge/MFA */
export function newOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

function newRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

function toSessionRecord(row: Record<string, unknown>): SessionRecord {
  return {
    id: String(row.id),
    familyId: String(row.family_id),
    userId: String(row.user_id),
    status: String(row.status) as SessionStatus,
    expiresAt: new Date(String(row.expires_at)),
    mfaVerified: row.mfa_verified === true,
  };
}

@Injectable()
export class AuthService {
  private dummyHashPromise: Promise<string> | null = null;
  private readonly now: () => Date = () => new Date();

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
  ) {}

  private dummyHash(): Promise<string> {
    if (!this.dummyHashPromise) {
      // ใช้เทียบเวลาเมื่อไม่พบ user เพื่อลด enumeration ผ่าน timing
      this.dummyHashPromise = argon2.hash("velnox-timing-equalizer", ARGON2_OPTIONS);
    }
    return this.dummyHashPromise;
  }

  /**
   * สมัครสมาชิก: ตอบ generic เสมอ ไม่บอกว่าอีเมลมีอยู่แล้วหรือไม่
   * ถ้าอีเมลซ้ำจะไม่แก้ข้อมูลเดิม และไม่สร้าง session
   */
  async register(input: unknown): Promise<{ accepted: true }> {
    const body = (input ?? {}) as { email?: unknown; password?: unknown; displayName?: unknown; consents?: unknown };
    const fieldErrors = [validateEmail(body.email), validatePassword(body.password), validateConsent(body.consents)].filter(
      (e): e is { field: string; message: string } => e !== null,
    );
    if (fieldErrors.length > 0) {
      throw new VelnoxError("VALIDATION_FAILED", "invalid registration input", fieldErrors);
    }

    const email = normalizeEmail(body.email as string);
    const passwordHash = await argon2.hash(body.password as string, ARGON2_OPTIONS);
    const consents = body.consents as { termsVersion: string; privacyVersion: string };
    const displayName = typeof body.displayName === "string" ? body.displayName.trim().slice(0, 80) : null;

    await this.db.transaction(async (client) => {
      const userId = randomUUID();
      const inserted = await client.query(
        `INSERT INTO users (id, email, display_name, password_hash, status)
         VALUES ($1, $2, $3, $4, 'active')
         ON CONFLICT (email) DO NOTHING
         RETURNING id`,
        [userId, email, displayName, passwordHash],
      );
      if (inserted.rowCount === 0) return; // อีเมลซ้ำ: ไม่เปิดเผย
      await client.query(
        `INSERT INTO user_roles (user_id, role) VALUES ($1, 'buyer')
         ON CONFLICT (user_id, role) DO NOTHING`,
        [userId],
      );

      for (const [type, version] of [
        ["terms", consents.termsVersion],
        ["privacy", consents.privacyVersion],
      ] as const) {
        await client.query(`INSERT INTO consents (id, user_id, consent_type, version) VALUES ($1, $2, $3, $4)`, [
          randomUUID(),
          userId,
          type,
          version,
        ]);
      }
      await client.query(
        `INSERT INTO outbox (id, event_id, type, payload, aggregate_id)
         VALUES ($1, $1, 'user.registered', $2, $3)`,
        [randomUUID(), JSON.stringify({ userId }), userId],
      );
      await client.query(
        `INSERT INTO audit_log (id, actor_id, action, resource_type, resource_id)
         VALUES ($1, $2, 'auth.registered', 'user', $3)`,
        [randomUUID(), userId, userId],
      );
    });

    return { accepted: true };
  }

  async login(input: unknown): Promise<LoginResult> {
    const body = (input ?? {}) as { email?: unknown; password?: unknown };
    const emailError = validateEmail(body.email);
    if (emailError || typeof body.password !== "string" || body.password.length === 0) {
      throw new VelnoxError("UNAUTHENTICATED", "invalid credentials");
    }
    const email = normalizeEmail(body.email as string);

    const { rows } = await this.db.query<{
      id: string;
      password_hash: string | null;
      status: string;
      mfa_active: boolean;
    }>(
      `SELECT u.id, u.password_hash, u.status,
              EXISTS (SELECT 1 FROM user_mfa m WHERE m.user_id = u.id AND m.status = 'active') AS mfa_active
         FROM users u
        WHERE u.email = $1`,
      [email],
    );
    const user = rows[0];
    const hashToCheck = user?.password_hash ?? (await this.dummyHash());
    const passwordOk = await argon2.verify(hashToCheck, body.password).catch(() => false);

    // ข้อความเดียวกันทุกกรณี: ไม่มี user / รหัสผิด / ถูกระงับ
    if (!user || !passwordOk || user.status !== "active") {
      if (user && passwordOk && user.status !== "active") {
        await this.writeAudit(user.id, "auth.login_blocked_suspended", "user", user.id, `status=${user.status}`);
      }
      throw new VelnoxError("UNAUTHENTICATED", "invalid credentials");
    }

    // บัญชีที่เปิด MFA ต้องผ่าน challenge ก่อน ไม่ส่ง token ออกไปตรง ๆ
    if (user.mfa_active) {
      const challengeToken = newOpaqueToken();
      const expiresAt = new Date(this.now().getTime() + MFA_CHALLENGE_TTL_SECONDS * 1000);
      await this.db.query(
        `INSERT INTO mfa_challenges (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)`,
        [randomUUID(), user.id, hashToken(challengeToken), expiresAt.toISOString()],
      );
      await this.writeAudit(user.id, "auth.login_mfa_challenge", "user", user.id);
      return { mfaRequired: true, challengeToken, expiresIn: MFA_CHALLENGE_TTL_SECONDS };
    }

    const tokens = await this.db.transaction((client) =>
      this.issueSession(client as unknown as Queryable, user.id, randomUUID(), null, false),
    );
    await this.writeAudit(user.id, "auth.login", "user", user.id);
    return tokens;
  }

  async refresh(refreshTokenInput: unknown): Promise<TokenPair> {
    if (typeof refreshTokenInput !== "string" || refreshTokenInput.length < 20) {
      throw new VelnoxError("UNAUTHENTICATED", "invalid refresh token");
    }
    const tokenHash = hashToken(refreshTokenInput);
    const existing = await this.findSession(this.db as unknown as Queryable, tokenHash);
    const decision = decideRefresh(existing, this.now());

    if (decision.action === "invalid") throw new VelnoxError("UNAUTHENTICATED", "invalid refresh token");
    if (decision.action === "reuse_detected") {
      await this.revokeFamily(decision.revokeFamilyId, existing?.userId ?? null);
      throw new VelnoxError("UNAUTHENTICATED", "invalid refresh token");
    }

    // หมุน token: ล็อกแถวเดิมก่อนเพื่อกันการ rotate ซ้อนกัน
    const outcome = await this.db.transaction(async (client) => {
      const q = client as unknown as Queryable;
      const locked = await this.findSession(q, tokenHash, { forUpdate: true });
      const recheck = decideRefresh(locked, this.now());
      if (!locked || recheck.action === "invalid") return { kind: "invalid" as const };
      if (recheck.action === "reuse_detected") {
        return { kind: "reuse" as const, familyId: recheck.revokeFamilyId, userId: locked.userId };
      }
      const userRes = await client.query<{ status: string }>("SELECT status FROM users WHERE id = $1", [locked.userId]);
      if (userRes.rows[0]?.status !== "active") return { kind: "invalid" as const };
      const tokens = await this.issueSession(q, locked.userId, locked.familyId, locked.id, locked.mfaVerified === true);
      return { kind: "rotated" as const, tokens };
    });

    if (outcome.kind === "invalid") throw new VelnoxError("UNAUTHENTICATED", "invalid refresh token");
    if (outcome.kind === "reuse") {
      // revoke นอก transaction ที่ throw เพื่อให้การระงับ family ถูก commit จริง
      await this.revokeFamily(outcome.familyId, outcome.userId);
      throw new VelnoxError("UNAUTHENTICATED", "invalid refresh token");
    }
    return outcome.tokens;
  }

  async logout(refreshTokenInput: unknown): Promise<{ ok: true }> {
    if (typeof refreshTokenInput === "string" && refreshTokenInput.length >= 20) {
      await this.db.query(
        `UPDATE sessions
            SET status = 'revoked', revoked_at = now(), revoke_reason = 'logout'
          WHERE refresh_token_hash = $1 AND status = 'active'`,
        [hashToken(refreshTokenInput)],
      );
    }
    return { ok: true };
  }

  /** ออก token ให้ผู้ใช้หลังยืนยันตัวตนสำเร็จ (ใช้โดย MFA verify) — ผู้เรียกต้องเขียน audit เอง */
  async issueTokensForUser(userId: string, mfaVerified: boolean, q?: Queryable): Promise<TokenPair> {
    if (q) return this.issueSession(q, userId, randomUUID(), null, mfaVerified);
    return this.db.transaction((client) =>
      this.issueSession(client as unknown as Queryable, userId, randomUUID(), null, mfaVerified),
    );
  }

  /** เพิกถอน session ที่ยัง active ทั้งหมดของผู้ใช้ — คืนจำนวน session ที่ถูกเพิกถอน */
  async revokeAllSessions(
    userId: string,
    reason: string,
    q: Queryable = this.db as unknown as Queryable,
  ): Promise<number> {
    const res = await q.query(
      `UPDATE sessions SET status = 'revoked', revoked_at = now(), revoke_reason = $2
        WHERE user_id = $1 AND status = 'active'`,
      [userId, reason],
    );
    return res.rowCount ?? 0;
  }

  /** ตรวจว่า session ของ access token ยังใช้งานได้และผู้ใช้ยังไม่ถูกระงับ (เรียกโดย JwtAuthGuard) */
  async isSessionActive(sessionId: string, userId: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `SELECT 1 FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.id = $1 AND s.user_id = $2 AND s.status = 'active' AND s.expires_at > now()
          AND u.status = 'active'`,
      [sessionId, userId],
    );
    return (rowCount ?? 0) > 0;
  }

  private async issueSession(
    q: Queryable,
    userId: string,
    familyId: string,
    replacesSessionId: string | null,
    mfaVerified: boolean,
  ): Promise<TokenPair> {
    const sessionId = randomUUID();
    const refreshToken = newRefreshToken();
    const refreshHash = hashToken(refreshToken);
    const now = this.now();
    const refreshExpiresAt = new Date(now.getTime() + this.config.refreshTokenTtlSeconds * 1000);

    await q.query(
      `INSERT INTO sessions (id, user_id, family_id, refresh_token_hash, status, expires_at, mfa_verified)
       VALUES ($1, $2, $3, $4, 'active', $5, $6)`,
      [sessionId, userId, familyId, refreshHash, refreshExpiresAt.toISOString(), mfaVerified],
    );
    if (replacesSessionId) {
      await q.query(
        `UPDATE sessions SET status = 'rotated', rotated_at = now(), replaced_by = $1
          WHERE id = $2 AND status = 'active'`,
        [sessionId, replacesSessionId],
      );
    }

    const { token } = signAccessToken(
      {
        sub: userId,
        sid: sessionId,
        env: this.config.appEnv,
        ttlSeconds: this.config.accessTokenTtlSeconds,
        mfa: mfaVerified,
      },
      this.config.jwtSecret,
      now,
    );

    return {
      accessToken: token,
      refreshToken,
      accessTokenExpiresIn: this.config.accessTokenTtlSeconds,
      refreshTokenExpiresIn: this.config.refreshTokenTtlSeconds,
    };
  }

  private async findSession(
    q: Queryable,
    tokenHash: string,
    opts: { forUpdate?: boolean } = {},
  ): Promise<SessionRecord | null> {
    const sql = `SELECT id, user_id, family_id, status, expires_at, mfa_verified FROM sessions WHERE refresh_token_hash = $1${
      opts.forUpdate ? " FOR UPDATE" : ""
    }`;
    const { rows } = await q.query<Record<string, unknown>>(sql, [tokenHash]);
    const row = rows[0];
    return row ? toSessionRecord(row) : null;
  }

  private async revokeFamily(familyId: string, userId: string | null): Promise<void> {
    await this.db.transaction(async (client) => {
      await client.query(
        `UPDATE sessions SET status = 'revoked', revoked_at = now(), revoke_reason = 'refresh_reuse'
          WHERE family_id = $1 AND status <> 'revoked'`,
        [familyId],
      );
      await client.query(
        `INSERT INTO audit_log (id, actor_id, action, resource_type, resource_id, reason)
         VALUES ($1, $2, 'auth.refresh_reuse_detected', 'session_family', $3, $4)`,
        [randomUUID(), userId, familyId, "refresh token reuse detected; family revoked"],
      );
    });
  }

  private async writeAudit(
    actorId: string | null,
    action: string,
    resourceType: string,
    resourceId: string,
    reason?: string,
  ): Promise<void> {
    await this.db.query(
      `INSERT INTO audit_log (id, actor_id, action, resource_type, resource_id, reason)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [randomUUID(), actorId, action, resourceType, resourceId, reason ?? null],
    );
  }
}
