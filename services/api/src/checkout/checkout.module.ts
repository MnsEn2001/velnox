import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { CheckoutController } from "./checkout.controller.js";
import { CheckoutService } from "./checkout.service.js";
import { StagingOrderController } from "../staging-order/staging-order.controller.js";
import { StagingOrderService } from "../staging-order/staging-order.service.js";

import { SellerStagingOrderController } from "../staging-order/seller-staging-order.controller.js";
import { SellerStagingOrderService } from "../staging-order/seller-staging-order.service.js";

@Module({imports:[AuthModule], controllers:[CheckoutController, StagingOrderController, SellerStagingOrderController], providers:[CheckoutService, StagingOrderService, SellerStagingOrderService]})
export class CheckoutModule {}
