import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { VelnoxError, type Actor } from "@velnox/business-core";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { verifyAccessToken } from "./jwt.js";
import { AuthService } from "./auth.service.js";
import { RbacService } from "./rbac.service.js";

export interface AuthenticatedRequest {
  user?: { userId: string; sessionId: string; appEnv: string; mfaVerified: boolean };
  actor?: Actor;
  headers: Record<string, string | string[] | undefined>;
}

/** ตรวจ Bearer access token, ยืนยันว่า session ยัง active และผู้ใช้ยังไม่ถูกระงับ แล้วโหลด Actor จาก DB */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly auth: AuthService,
    private readonly rbac: RbacService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = req.headers["authorization"];
    const raw = Array.isArray(header) ? header[0] : header;
    if (!raw || !raw.startsWith("Bearer ")) throw new VelnoxError("UNAUTHENTICATED", "missing bearer token");
    const claims = verifyAccessToken(raw.slice("Bearer ".length), this.config.jwtSecret);
    if (!claims || claims.env !== this.config.appEnv) throw new VelnoxError("UNAUTHENTICATED", "invalid token");
    const active = await this.auth.isSessionActive(claims.sid, claims.sub);
    if (!active) throw new VelnoxError("UNAUTHENTICATED", "session is no longer active");
    const mfaVerified = claims.mfa === true;
    req.user = { userId: claims.sub, sessionId: claims.sid, appEnv: claims.env, mfaVerified };
    req.actor = await this.rbac.loadActor(claims.sub, mfaVerified);
    return true;
  }
}
