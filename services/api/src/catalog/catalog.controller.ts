import { Controller, Get, Header, Param, Query } from "@nestjs/common";
import { CatalogService } from "./catalog.service.js";

@Controller("v1/catalog/products")
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  list(@Query() query: Record<string, unknown>) {
    return this.catalog.list(query);
  }

  @Get(":productId")
  @Header("Cache-Control", "no-store")
  get(@Param("productId") id: string) {
    return this.catalog.get(id);
  }
}
