import { Controller, Get, Header, Query, UseGuards } from "@nestjs/common";
import type { Actor } from "@velnox/business-core";
import { JwtAuthGuard } from "../auth/auth.guard.js";
import { CurrentActor } from "../auth/current-actor.js";
import { AuditService } from "./audit.service.js";

@Controller("v1/admin/audit")
@UseGuards(JwtAuthGuard)
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get("moderation")
  @Header("Cache-Control", "private, no-store")
  list(@CurrentActor() actor: Actor, @Query("action") action?: unknown, @Query("entity") entity?: unknown,
       @Query("reference") reference?: unknown, @Query("cursor") cursor?: unknown) {
    return this.audit.moderationHistory(actor, { action, entity, reference, cursor });
  }
}
