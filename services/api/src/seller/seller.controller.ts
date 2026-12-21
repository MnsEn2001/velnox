import { Body, Controller, Delete, Get, Header, HttpCode, Param, Patch, Post, UseGuards } from "@nestjs/common";
import type { Actor } from "@velnox/business-core";
import { JwtAuthGuard } from "../auth/auth.guard.js";
import { CurrentActor } from "../auth/current-actor.js";
import { SellerService } from "./seller.service.js";

@Controller("v1/seller")
@UseGuards(JwtAuthGuard)
export class SellerController {
  constructor(private readonly seller: SellerService) {}

  @Post("stores")
  @Header("Cache-Control", "no-store")
  @HttpCode(201)
  async createStore(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.seller.createStore(actor, body);
  }

  @Get("stores")
  @Header("Cache-Control", "no-store")
  async listStores(@CurrentActor() actor: Actor) {
    return this.seller.listOwnStores(actor);
  }

  @Get("stores/:storeId")
  @Header("Cache-Control", "no-store")
  async getStore(@CurrentActor() actor: Actor, @Param("storeId") storeId: string) {
    return this.seller.getStore(actor, storeId);
  }

  @Patch("stores/:storeId")
  @Header("Cache-Control", "no-store")
  async updateStore(@CurrentActor() actor: Actor, @Param("storeId") storeId: string, @Body() body: unknown) {
    return this.seller.updateStore(actor, storeId, body);
  }

  @Post("stores/:storeId/submit")
  @Header("Cache-Control", "no-store")
  @HttpCode(200)
  async submitStore(@CurrentActor() actor: Actor, @Param("storeId") storeId: string) {
    return this.seller.submitStore(actor, storeId);
  }

  @Post("stores/:storeId/close")
  @HttpCode(200)
  async closeStore(@CurrentActor() actor: Actor, @Param("storeId") storeId: string) {
    return this.seller.closeStore(actor, storeId);
  }

  @Post("stores/:storeId/invitations")
  @HttpCode(201)
  async inviteStaff(
    @CurrentActor() actor: Actor,
    @Param("storeId") storeId: string,
    @Body() body: unknown,
  ) {
    return this.seller.inviteStaff(actor, storeId, body);
  }

  @Get("stores/:storeId/invitations")
  async listInvitations(@CurrentActor() actor: Actor, @Param("storeId") storeId: string) {
    return this.seller.listInvitations(actor, storeId);
  }

  @Delete("stores/:storeId/invitations/:invitationId")
  async revokeInvitation(
    @CurrentActor() actor: Actor,
    @Param("storeId") storeId: string,
    @Param("invitationId") invitationId: string,
  ) {
    return this.seller.revokeInvitation(actor, storeId, invitationId);
  }

  @Get("stores/:storeId/staff")
  async listStaff(@CurrentActor() actor: Actor, @Param("storeId") storeId: string) {
    return this.seller.listStaff(actor, storeId);
  }

  @Delete("stores/:storeId/staff/:userId")
  async removeStaff(
    @CurrentActor() actor: Actor,
    @Param("storeId") storeId: string,
    @Param("userId") userId: string,
  ) {
    return this.seller.removeStaff(actor, storeId, userId);
  }

  /** ผู้ถูกเชิญต้อง login ด้วยอีเมลที่ตรงกับคำเชิญก่อนรับ */
  @Post("invitations/accept")
  @HttpCode(200)
  async acceptInvitation(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.seller.acceptInvitation(actor, body);
  }
}
