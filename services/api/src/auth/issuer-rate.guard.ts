import { applyDecorators, type CanActivate, type ExecutionContext, Inject, Injectable, SetMetadata, UseGuards } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Response } from "express";
import { VelnoxError } from "@velnox/business-core";
import { APP_CONFIG, type AppConfig } from "../config.js";
import type { RequestWithContext } from "../common/http.js";
import { DatabaseService } from "../database/database.service.js";

export type IssuerRateScope = "password" | "session" | "logout";
const SCOPE_KEY = Symbol("velnox.issuer.rate.scope");

@Injectable()
export class IssuerRateGuard implements CanActivate {
  constructor(private readonly reflector:Reflector, private readonly db:DatabaseService,
    @Inject(APP_CONFIG) private readonly config:AppConfig) {}

  async canActivate(ctx:ExecutionContext):Promise<boolean> {
    const http=ctx.switchToHttp(), res=http.getResponse<Response>();
    res.setHeader("Cache-Control","private, no-store");
    const limits=this.config.authIssuerRateLimits;
    if(!limits)return true;
    if(http.getRequest<RequestWithContext>().gatewayVerified!==true)
      throw new VelnoxError("UNAUTHENTICATED","request must come through the Velnox gateway");
    const scope=this.reflector.get<IssuerRateScope>(SCOPE_KEY,ctx.getHandler());
    const unavailable=()=>new VelnoxError("DEPENDENCY_UNAVAILABLE","authentication temporarily unavailable");
    if(!scope)throw unavailable();
    let retry: number | undefined;
    try {
      const {rows}=await this.db.query<{retry_seconds:number}>(
        "SELECT auth_private.take_issuer_slot($1::text,$2::integer) AS retry_seconds",[scope,limits[scope]],
      );
      retry=rows[0]?.retry_seconds;
    } catch {throw unavailable();}
    if(typeof retry!=="number"||!Number.isInteger(retry)||retry<0||retry>60)throw unavailable();
    if(retry>0) {
      res.setHeader("Retry-After",String(retry));
      throw new VelnoxError("RATE_LIMITED","too many authentication requests");
    }
    return true;
  }
}

export function IssuerRate(scope:IssuerRateScope) {
  return applyDecorators(SetMetadata(SCOPE_KEY,scope),UseGuards(IssuerRateGuard));
}
