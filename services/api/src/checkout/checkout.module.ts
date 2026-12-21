import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { CheckoutController } from "./checkout.controller.js";
import { CheckoutService } from "./checkout.service.js";
import { StagingOrderController } from "../staging-order/staging-order.controller.js";
import { StagingOrderService } from "../staging-order/staging-order.service.js";

@Module({imports:[AuthModule], controllers:[CheckoutController, StagingOrderController], providers:[CheckoutService, StagingOrderService]})
export class CheckoutModule {}
