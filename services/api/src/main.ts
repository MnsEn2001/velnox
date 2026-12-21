import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { AppModule } from "./app.module.js";
import { APP_CONFIG, type AppConfig } from "./config.js";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  app.disable("x-powered-by");
  app.enableShutdownHooks();
  const config = app.get<AppConfig>(APP_CONFIG);
  await app.listen(config.port, process.env.API_LISTEN_LOOPBACK === "1" ? "127.0.0.1" : "0.0.0.0");
  console.log(JSON.stringify({ level: "info", event: "api_listening", env: config.appEnv, port: config.port }));
}

bootstrap().catch((err) => {
  // ห้าม log ค่า secret; แสดงเฉพาะข้อความ error
  console.error(JSON.stringify({ level: "error", event: "api_bootstrap_failed", message: err instanceof Error ? err.message : "unknown" }));
  process.exit(1);
});
