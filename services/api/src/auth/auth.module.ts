import { Module } from "@nestjs/common";
import { AuthAccountService } from "./auth-account.service.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";
import { JwtAuthGuard } from "./auth.guard.js";
import { IssuerRateGuard } from "./issuer-rate.guard.js";
import { MfaService } from "./mfa.service.js";
import { RbacService } from "./rbac.service.js";

@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthAccountService, MfaService, RbacService, JwtAuthGuard, IssuerRateGuard],
  exports: [AuthService, RbacService, JwtAuthGuard],
})
export class AuthModule {}
