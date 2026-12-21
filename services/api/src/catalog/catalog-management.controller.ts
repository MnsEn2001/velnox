import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import type { Actor } from "@velnox/business-core";
import { CurrentActor } from "../auth/current-actor.js";
import { JwtAuthGuard } from "../auth/auth.guard.js";
import { CatalogManagementService } from "./catalog-management.service.js";

@Controller("v1/seller/stores/:storeId/products")
@UseGuards(JwtAuthGuard)
export class SellerCatalogController {
  constructor(private readonly catalog: CatalogManagementService) {}
  @Get() @Header("Cache-Control","no-store")
  list(@CurrentActor() actor:Actor,@Param("storeId") store:string,@Query("cursor") cursor?:unknown) {
    return this.catalog.list(actor,store,cursor);
  }
  @Get(":productId") @Header("Cache-Control","no-store")
  get(@CurrentActor() actor:Actor,@Param("storeId") store:string,@Param("productId") id:string) {
    return this.catalog.get(actor,store,id);
  }
  @Post()
  create(@CurrentActor() actor:Actor,@Param("storeId") store:string,@Body() body:unknown) {
    return this.catalog.create(actor,store,body);
  }
  @Patch(":productId")
  update(@CurrentActor() actor:Actor,@Param("storeId") store:string,@Param("productId") id:string,@Body() body:unknown) {
    return this.catalog.update(actor,store,id,body);
  }
  @Patch(":productId/variants/:variantId")
  updateVariant(@CurrentActor() actor:Actor,@Param("storeId") store:string,@Param("productId") id:string,@Param("variantId") variant:string,@Body() body:unknown) {
    return this.catalog.updateVariant(actor,store,id,variant,body);
  }
  @Post(":productId/submit") @HttpCode(200)
  submit(@CurrentActor() actor:Actor,@Param("storeId") store:string,@Param("productId") id:string) {
    return this.catalog.submit(actor,store,id);
  }
}

@Controller("v1/admin/catalog")
@UseGuards(JwtAuthGuard)
export class AdminCatalogController {
  constructor(private readonly catalog: CatalogManagementService) {}
  @Get("review") @Header("Cache-Control","no-store")
  queue(@CurrentActor() actor:Actor,@Query("cursor") cursor?:unknown) {
    return this.catalog.queue(actor,cursor);
  }
  @Get("products/:productId/review") @Header("Cache-Control","no-store")
  detail(@CurrentActor() actor:Actor,@Param("productId") id:string) {
    return this.catalog.moderationDetail(actor,id);
  }
  @Post("products/:productId/review") @HttpCode(200)
  review(@CurrentActor() actor:Actor,@Param("productId") id:string,@Body() body:unknown) {
    return this.catalog.review(actor,id,body);
  }
}
