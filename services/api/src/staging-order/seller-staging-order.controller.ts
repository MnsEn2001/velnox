import { Controller, Get, Header, Param, UseGuards } from "@nestjs/common";
import type { Actor } from "@velnox/business-core";
import { JwtAuthGuard } from "../auth/auth.guard.js";
import { CurrentActor } from "../auth/current-actor.js";
import { SellerStagingOrderService } from "./seller-staging-order.service.js";

@Controller("v1/seller/stores/:storeId/staging-orders")
@UseGuards(JwtAuthGuard)
export class SellerStagingOrderController {
  constructor(private readonly orders: SellerStagingOrderService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  list(@CurrentActor() actor: Actor, @Param("storeId") storeId: string) {
    return this.orders.list(actor, storeId);
  }
}
