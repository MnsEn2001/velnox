import { Body, Controller, Delete, Get, Header, Param, Put, UseGuards } from "@nestjs/common";
import type { Actor } from "@velnox/business-core";
import { CurrentActor } from "../auth/current-actor.js";
import { JwtAuthGuard } from "../auth/auth.guard.js";
import { CartService } from "./cart.service.js";

@Controller("v1/cart")
@UseGuards(JwtAuthGuard)
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  @Header("Cache-Control", "private, no-store")
  get(@CurrentActor() actor: Actor) {
    return this.cart.get(actor);
  }

  @Put("items/:variantId")
  @Header("Cache-Control", "private, no-store")
  put(@CurrentActor() actor: Actor, @Param("variantId") variantId: string, @Body() body: unknown) {
    return this.cart.put(actor, variantId, body);
  }

  @Delete("items/:variantId")
  @Header("Cache-Control", "private, no-store")
  remove(@CurrentActor() actor: Actor, @Param("variantId") variantId: string) {
    return this.cart.remove(actor, variantId);
  }
}
