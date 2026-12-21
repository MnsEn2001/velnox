import { Body, Controller, Delete, Get, Header, Param, Post, Put, UseGuards } from "@nestjs/common";
import type { Actor } from "@velnox/business-core";
import { JwtAuthGuard } from "../auth/auth.guard.js";
import { CurrentActor } from "../auth/current-actor.js";
import { BuyerAccountService } from "./buyer-account.service.js";

@Controller("v1/buyer/account")
@UseGuards(JwtAuthGuard)
export class BuyerAccountController {
  constructor(private readonly account:BuyerAccountService) {}
  @Get()
  @Header("Cache-Control","private, no-store")
  get(@CurrentActor() actor:Actor){return this.account.get(actor);}
  @Put("profile")
  @Header("Cache-Control","private, no-store")
  profile(@CurrentActor() actor:Actor,@Body() body:unknown){return this.account.updateProfile(actor,body);}
  @Post("addresses")
  @Header("Cache-Control","private, no-store")
  add(@CurrentActor() actor:Actor,@Body() body:unknown){return this.account.upsertAddress(actor,body);}
  @Put("addresses/:id")
  @Header("Cache-Control","private, no-store")
  update(@CurrentActor() actor:Actor,@Param("id") id:string,@Body() body:unknown){return this.account.upsertAddress(actor,body,id);}
  @Delete("addresses/:id")
  @Header("Cache-Control","private, no-store")
  remove(@CurrentActor() actor:Actor,@Param("id") id:string){return this.account.removeAddress(actor,id);}
}
