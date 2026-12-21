import { Body, Controller, Delete, Get, Header, Param, Post, UseGuards } from "@nestjs/common";
import type {Actor} from "@velnox/business-core";
import { JwtAuthGuard } from "../auth/auth.guard.js";
import { CurrentActor } from "../auth/current-actor.js";
import { StagingOrderService } from "./staging-order.service.js";

@Controller("v1/checkout/staging-orders")
@UseGuards(JwtAuthGuard)
export class StagingOrderController {
  constructor(private readonly orders:StagingOrderService) {}
  @Post()
  @Header("Cache-Control","private, no-store")
  create(@CurrentActor() actor:Actor, @Body() body:unknown) {
    return this.orders.create(actor,body);
  }
  @Get()
  @Header("Cache-Control","private, no-store")
  list(@CurrentActor() actor:Actor) {
    return this.orders.list(actor);
  }
  @Get(":orderId")
  @Header("Cache-Control","private, no-store")
  get(@CurrentActor() actor:Actor,@Param("orderId") id:string) {
    return this.orders.get(actor,id);
  }
  @Delete(":orderId")
  @Header("Cache-Control","private, no-store")
  cancel(@CurrentActor() actor:Actor,@Param("orderId") id:string) {
    return this.orders.cancel(actor,id);
  }
}
