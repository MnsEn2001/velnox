import { randomUUID, timingSafeEqual } from "node:crypto";
import { Catch, Inject, type ArgumentsHost, type ExceptionFilter, type NestMiddleware, HttpException } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { VelnoxError } from "@velnox/business-core";
import { APP_CONFIG, type AppConfig } from "../config.js";

export interface RequestWithContext extends Request {
  requestId: string;
  gatewayVerified?: boolean;
}

/** อ่าน x-request-id จาก gateway หรือสร้างใหม่ แล้วส่งกลับทุก response */
export class RequestIdMiddleware implements NestMiddleware {
  use(req: RequestWithContext, res: Response, next: NextFunction): void {
    const incoming = req.headers["x-request-id"];
    const candidate = Array.isArray(incoming) ? incoming[0] : incoming;
    req.requestId = candidate && /^[A-Za-z0-9_-]{8,64}$/.test(candidate) ? candidate : randomUUID();
    res.setHeader("x-request-id", req.requestId);
    res.setHeader("x-content-type-options", "nosniff");
    next();
  }
}

export function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

const issuerAuthRoutes = new Set([
  "/v1/auth/register",
  "/v1/auth/login",
  "/v1/auth/mfa/verify",
  "/v1/auth/refresh",
  "/v1/auth/logout",
]);

export function permitsIssuerAuthRequest(method: string, originalUrl: string): boolean {
  return method === "POST" && issuerAuthRoutes.has(originalUrl);
}

/**
 * origin ตรวจ service credential ที่ gateway แนบมา และปฏิเสธ request ที่ไม่ผ่าน gateway
 * health endpoints เปิดให้ probe ได้โดยไม่ต้องมี credential
 */
export class GatewayAuthMiddleware implements NestMiddleware {
  private readonly expectedToken: string;
  private readonly issuerOnly: boolean;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.expectedToken = config.gatewayServiceToken;
    this.issuerOnly = config.authIssuerOnly === true;
  }

  use(req: RequestWithContext, res: Response, next: NextFunction): void {
    const provided = req.headers["x-velnox-gateway-token"];
    const token = Array.isArray(provided) ? provided[0] : provided;
    if (!token || !constantTimeEquals(token, this.expectedToken)) {
      res.status(401).json({
        code: "UNAUTHENTICATED",
        message: "request must come through the Velnox gateway",
        requestId: req.requestId,
        fieldErrors: [],
      });
      return;
    }
    if (this.issuerOnly && !permitsIssuerAuthRequest(req.method, req.originalUrl)) {
      res.status(404).json({
        code: "NOT_FOUND",
        message: "not found",
        requestId: req.requestId,
        fieldErrors: [],
      });
      return;
    }
    req.gatewayVerified = true;
    next();
  }
}

@Catch()
export class VelnoxExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<RequestWithContext>();
    const requestId = req.requestId ?? randomUUID();

    if (exception instanceof VelnoxError) {
      res.status(exception.httpStatus).json({
        code: exception.code,
        message: exception.message,
        requestId,
        fieldErrors: exception.fieldErrors,
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const code =
        status === 400
          ? "VALIDATION_FAILED"
          : status === 401
            ? "UNAUTHENTICATED"
            : status === 403
              ? "FORBIDDEN"
              : status === 404
                ? "NOT_FOUND"
                : status === 409
                  ? "CONFLICT"
                  : status === 429
                    ? "RATE_LIMITED"
                    : status === 503
                      ? "DEPENDENCY_UNAVAILABLE"
                      : "INVARIANT_VIOLATION";
      res.status(status).json({ code, message: exception.message, requestId, fieldErrors: [] });
      return;
    }

    // ห้าม leak stack trace หรือรายละเอียดภายในให้ client
    console.error(JSON.stringify({ level: "error", requestId, event: "unhandled_exception" }));
    res.status(500).json({
      code: "INVARIANT_VIOLATION",
      message: "internal error",
      requestId,
      fieldErrors: [],
    });
  }
}
