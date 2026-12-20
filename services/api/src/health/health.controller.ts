import { Controller, Get, Inject, ServiceUnavailableException } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { DatabaseService } from "../database/database.service.js";

@Controller("v1/health")
export class HealthController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly db: DatabaseService,
  ) {}

  @Get()
  live() {
    return { status: "ok", service: "velnox-api", env: this.config.appEnv, time: new Date().toISOString() };
  }

  @Get("ready")
  async ready() {
    const dbUp = await this.db.ping();
    if (!dbUp) {
      throw new ServiceUnavailableException("database unavailable");
    }
    return { status: "ok", service: "velnox-api", env: this.config.appEnv, db: "up", time: new Date().toISOString() };
  }
}
