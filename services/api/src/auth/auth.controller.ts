import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Actor } from "@velnox/business-core";
import { AuthAccountService } from "./auth-account.service.js";
import { CurrentActor } from "./current-actor.js";
import { JwtAuthGuard, type AuthenticatedRequest } from "./auth.guard.js";
import { AuthService } from "./auth.service.js";
import { IssuerRate } from "./issuer-rate.guard.js";
import { MfaService } from "./mfa.service.js";

@Controller("v1/auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly account: AuthAccountService,
    private readonly mfa: MfaService,
  ) {}

  /** 202 เสมอ ไม่เปิดเผยว่าอีเมลมีอยู่แล้วหรือไม่ */
  @Post("register")
  @IssuerRate("password")
  @HttpCode(202)
  async register(@Body() body: unknown): Promise<{ accepted: true }> {
    return this.auth.register(body);
  }

  /** 200 คืน TokenPair หรือ MfaChallenge (mfaRequired: true) เมื่อบัญชีเปิด MFA */
  @Post("login")
  @IssuerRate("password")
  @HttpCode(200)
  async login(@Body() body: unknown) {
    return this.auth.login(body);
  }

  @Post("refresh")
  @IssuerRate("session")
  @HttpCode(200)
  async refresh(@Body() body: { refreshToken?: unknown } | undefined) {
    return this.auth.refresh(body?.refreshToken);
  }

  @Post("logout")
  @IssuerRate("logout")
  @HttpCode(200)
  async logout(@Body() body: { refreshToken?: unknown } | undefined) {
    return this.auth.logout(body?.refreshToken);
  }

  // ---------- email verification ----------

  @Post("email/verify/request")
  @HttpCode(202)
  @UseGuards(JwtAuthGuard)
  async requestEmailVerification(@CurrentActor() actor: Actor): Promise<{ accepted: true }> {
    return this.account.requestEmailVerification(actor);
  }

  @Post("email/verify/confirm")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async confirmEmailVerification(@CurrentActor() actor: Actor, @Body() body: unknown): Promise<{ ok: true }> {
    return this.account.confirmEmailVerification(actor, body);
  }

  // ---------- phone verification ----------

  @Post("phone/verify/request")
  @HttpCode(202)
  @UseGuards(JwtAuthGuard)
  async requestPhoneVerification(
    @CurrentActor() actor: Actor,
    @Body() body: unknown,
  ): Promise<{ accepted: true }> {
    return this.account.requestPhoneVerification(actor, body);
  }

  @Post("phone/verify/confirm")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async confirmPhoneVerification(@CurrentActor() actor: Actor, @Body() body: unknown): Promise<{ ok: true }> {
    return this.account.confirmPhoneVerification(actor, body);
  }

  // ---------- password reset ----------

  @Post("password/forgot")
  @IssuerRate("session")
  @HttpCode(202)
  async forgotPassword(@Body() body: unknown): Promise<{ accepted: true }> {
    return this.account.forgotPassword(body);
  }

  @Post("password/reset")
  @IssuerRate("password")
  @HttpCode(200)
  async resetPassword(@Body() body: unknown): Promise<{ ok: true }> {
    return this.account.resetPassword(body);
  }

  // ---------- sessions ----------

  @Get("sessions")
  @UseGuards(JwtAuthGuard)
  async listSessions(@CurrentActor() actor: Actor, @Req() req: AuthenticatedRequest) {
    return this.account.listSessions(actor, req.user?.sessionId ?? null);
  }

  @Delete("sessions/:sessionId")
  @UseGuards(JwtAuthGuard)
  async revokeSession(
    @CurrentActor() actor: Actor,
    @Param("sessionId") sessionId: string,
  ): Promise<{ ok: true }> {
    return this.account.revokeSession(actor, sessionId);
  }

  @Post("sessions/revoke-all")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async revokeAllSessions(@CurrentActor() actor: Actor): Promise<{ revoked: number }> {
    return this.account.revokeAllOwnSessions(actor);
  }

  // ---------- consents ----------

  @Get("consents")
  @UseGuards(JwtAuthGuard)
  async listConsents(@CurrentActor() actor: Actor) {
    return this.account.listConsents(actor);
  }

  @Post("consents")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async grantConsent(@CurrentActor() actor: Actor, @Body() body: unknown): Promise<{ ok: true }> {
    return this.account.grantConsent(actor, body);
  }

  // ---------- MFA (TOTP) ----------

  @Post("mfa/enroll")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async enrollMfa(@CurrentActor() actor: Actor) {
    return this.mfa.enroll(actor);
  }

  @Post("mfa/activate")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async activateMfa(@CurrentActor() actor: Actor, @Body() body: unknown): Promise<{ ok: true }> {
    return this.mfa.activate(actor, body);
  }

  /** รับ challengeToken จาก login + รหัส TOTP/recovery code (ไม่ต้องมี access token) */
  @Post("mfa/verify")
  @IssuerRate("session")
  @HttpCode(200)
  async verifyMfa(@Body() body: unknown) {
    return this.mfa.verifyChallenge(body);
  }

  @Post("mfa/disable")
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async disableMfa(@CurrentActor() actor: Actor, @Body() body: unknown): Promise<{ ok: true }> {
    return this.mfa.disable(actor, body);
  }
}
