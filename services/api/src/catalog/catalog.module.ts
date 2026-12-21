import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { AdminCatalogController, SellerCatalogController } from "./catalog-management.controller.js";
import { CatalogManagementService } from "./catalog-management.service.js";
import { CatalogController } from "./catalog.controller.js";
import { CatalogService } from "./catalog.service.js";

@Module({
  imports: [AuthModule],
  controllers: [CatalogController, SellerCatalogController, AdminCatalogController],
  providers: [CatalogService, CatalogManagementService],
})
export class CatalogModule {}
