import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { VelnoxError, type Actor } from "@velnox/business-core";
import type { AuthenticatedRequest } from "./auth.guard.js";

/** ดึง Actor ที่ JwtAuthGuard โหลดสิทธิ์จาก DB ไว้แล้ว — controller ต้องตรวจสิทธิ์ผ่าน RbacService ทุกครั้ง */
export const CurrentActor = createParamDecorator((_data: unknown, ctx: ExecutionContext): Actor => {
  const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!req.actor) throw new VelnoxError("UNAUTHENTICATED", "authentication required");
  return req.actor;
});
