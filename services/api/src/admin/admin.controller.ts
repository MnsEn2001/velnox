import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import type { Actor } from "@velnox/business-core";
import { JwtAuthGuard } from "../auth/auth.guard.js";
import { CurrentActor } from "../auth/current-actor.js";
import { AdminService } from "./admin.service.js";

@Controller("v1/admin/stores")
@UseGuards(JwtAuthGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get("review")
  @Header("Cache-Control", "no-store")
  async queue(@CurrentActor() actor: Actor, @Query("cursor") cursor?: unknown) {
    return this.admin.pendingStores(actor, cursor);
  }

  @Post(":storeId/approve")
  @Header("Cache-Control", "no-store")
  @HttpCode(200)
  async approve(@CurrentActor() actor: Actor, @Param("storeId") storeId: string, @Body() body: unknown) {
    return this.admin.reviewStore(actor, storeId, "approve", body);
  }

  @Post(":storeId/reject")
  @Header("Cache-Control", "no-store")
  @HttpCode(200)
  async reject(@CurrentActor() actor: Actor, @Param("storeId") storeId: string, @Body() body: unknown) {
    return this.admin.reviewStore(actor, storeId, "reject", body);
  }

  @Post(":storeId/suspend")
  @HttpCode(200)
  async suspend(@CurrentActor() actor: Actor, @Param("storeId") storeId: string, @Body() body: unknown) {
    return this.admin.reviewStore(actor, storeId, "suspend", body);
  }

  @Post(":storeId/reinstate")
  @HttpCode(200)
  async reinstate(@CurrentActor() actor: Actor, @Param("storeId") storeId: string, @Body() body: unknown) {
    return this.admin.reviewStore(actor, storeId, "reinstate", body);
  }
}
