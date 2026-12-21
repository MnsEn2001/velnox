import { Body, Controller, Get, Header, Param, Post, UseGuards } from "@nestjs/common";
import type { Actor } from "@velnox/business-core";
import { JwtAuthGuard } from "../auth/auth.guard.js";
import { CurrentActor } from "../auth/current-actor.js";
import { InquiryService } from "./inquiry.service.js";

@Controller("v1/buyer/inquiries")
@UseGuards(JwtAuthGuard)
export class BuyerInquiryController {
  constructor(private readonly inquiry:InquiryService){}
  @Get()
  @Header("Cache-Control","private, no-store")
  list(@CurrentActor() actor:Actor){return this.inquiry.list(actor);}
  @Get(":threadId")
  @Header("Cache-Control","private, no-store")
  detail(@CurrentActor() actor:Actor,@Param("threadId") threadId:string){return this.inquiry.detail(actor,threadId);}
  @Post()
  @Header("Cache-Control","private, no-store")
  start(@CurrentActor() actor:Actor,@Body() body:unknown){return this.inquiry.start(actor,body);}
  @Post(":threadId/messages")
  @Header("Cache-Control","private, no-store")
  reply(@CurrentActor() actor:Actor,@Param("threadId") threadId:string,@Body() body:unknown){return this.inquiry.reply(actor,threadId,body);}
}

@Controller("v1/seller/stores/:storeId/inquiries")
@UseGuards(JwtAuthGuard)
export class SellerInquiryController {
  constructor(private readonly inquiry:InquiryService){}
  @Get()
  @Header("Cache-Control","private, no-store")
  list(@CurrentActor() actor:Actor,@Param("storeId") storeId:string){return this.inquiry.list(actor,{storeId});}
  @Get(":threadId")
  @Header("Cache-Control","private, no-store")
  detail(@CurrentActor() actor:Actor,@Param("storeId") storeId:string,@Param("threadId") threadId:string){
    return this.inquiry.detail(actor,threadId,{storeId});
  }
  @Post(":threadId/messages")
  @Header("Cache-Control","private, no-store")
  reply(@CurrentActor() actor:Actor,@Param("storeId") storeId:string,@Param("threadId") threadId:string,@Body() body:unknown){
    return this.inquiry.reply(actor,threadId,body,{storeId});
  }
}
