import { Body, Controller, Get, Header, Param, Post, Put, UseGuards } from "@nestjs/common";
import type { Actor } from "@velnox/business-core";
import { CurrentActor } from "../auth/current-actor.js";
import { JwtAuthGuard } from "../auth/auth.guard.js";
import { CheckoutService } from "./checkout.service.js";

@Controller("v1/checkout/quotes")
@UseGuards(JwtAuthGuard)
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}
  @Post()
  @Header("Cache-Control", "private, no-store")
  create(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.checkout.create(actor, body);
  }
  @Get(":quoteId")
  @Header("Cache-Control", "private, no-store")
  get(@CurrentActor() actor: Actor, @Param("quoteId") id: string) {
    return this.checkout.get(actor, id);
  }
  @Put(":quoteId/selection")
  @Header("Cache-Control", "private, no-store")
  select(@CurrentActor() actor: Actor, @Param("quoteId") id: string, @Body() body: unknown) {
    return this.checkout.select(actor, id, body);
  }
}
