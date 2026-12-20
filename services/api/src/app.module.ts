import { Module, type MiddlewareConsumer, type NestModule } from "@nestjs/common";
import { APP_FILTER } from "@nestjs/core";
import { AuthModule } from "./auth/auth.module.js";
import { AdminModule } from "./admin/admin.module.js";
import { CoreModule } from "./core.module.js";
import { GatewayAuthMiddleware, RequestIdMiddleware, VelnoxExceptionFilter } from "./common/http.js";
import { HealthController } from "./health/health.controller.js";
import { SellerModule } from "./seller/seller.module.js";

@Module({
  imports: [CoreModule, AuthModule, SellerModule, AdminModule],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: VelnoxExceptionFilter }],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware, GatewayAuthMiddleware).forRoutes("*");
  }
}
