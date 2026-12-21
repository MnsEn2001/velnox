import { Module, RequestMethod, type MiddlewareConsumer, type NestModule } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { AuthModule } from "./auth/auth.module.js";
import { BuyerAccountController } from "./buyer-account/buyer-account.controller.js";
import { BuyerAccountService } from "./buyer-account/buyer-account.service.js";
import { AdminModule } from "./admin/admin.module.js";
import { CoreModule } from "./core.module.js";
import { CatalogModule } from "./catalog/catalog.module.js";
import { CartModule } from "./cart/cart.module.js";
import { CheckoutModule } from "./checkout/checkout.module.js";
import { GatewayAuthMiddleware, RequestIdMiddleware, VelnoxExceptionFilter } from "./common/http.js";
import { BuyerInquiryController, SellerInquiryController } from "./inquiry/inquiry.controller.js";
import { InquiryService } from "./inquiry/inquiry.service.js";
import { HealthController } from "./health/health.controller.js";
import { SellerModule } from "./seller/seller.module.js";

@Module({
  imports: [CoreModule, AuthModule, SellerModule, AdminModule, CatalogModule, CartModule, CheckoutModule],
  controllers: [HealthController, BuyerAccountController, BuyerInquiryController, SellerInquiryController],
  providers: [BuyerAccountService, InquiryService, { provide: APP_FILTER, useClass: VelnoxExceptionFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes("*");
    consumer.apply(GatewayAuthMiddleware).exclude(
      { path: "v1/health", method: RequestMethod.GET },
      { path: "v1/health/ready", method: RequestMethod.GET },
    ).forRoutes("*");
  }
}
