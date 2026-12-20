import { Global, Module } from "@nestjs/common";
import { APP_CONFIG, loadConfig } from "./config.js";
import { DatabaseService } from "./database/database.service.js";

/** module กลางที่ให้ config และ database pool แก่ทุกโมดูล */
@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: () => loadConfig(process.env) }, DatabaseService],
  exports: [APP_CONFIG, DatabaseService],
})
export class CoreModule {}
