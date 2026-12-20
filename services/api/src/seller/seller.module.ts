import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module.js";
import { SellerController } from "./seller.controller.js";
import { SellerService } from "./seller.service.js";

@Module({
  imports: [AuthModule],
  controllers: [SellerController],
  providers: [SellerService],
})
export class SellerModule {}
