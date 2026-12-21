import { Injectable } from "@nestjs/common";
import { VelnoxError, type Actor } from "@velnox/business-core";
import type { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service.js";
import { exactly, UUID } from "../checkout/checkout-offers.js";

import { parseBuyerAddress } from "./address-input.js";
const MAX_ADDRESSES=10;
const ADDRESS_COLUMNS='id,label,recipient,line,district,province,postal_code AS "postalCode",is_default AS "isDefault"';
const invalid=()=>new VelnoxError("VALIDATION_FAILED","invalid buyer account fields");

function safeText(raw:unknown,max:number):string {
  if(typeof raw!=="string"||/[\p{Cc}\p{Cf}]/u.test(raw))throw invalid();
  const value=raw.trim().normalize("NFC");
  if(!value||Array.from(value).length>max)throw invalid();
  return value;
}
function pick(value:unknown,allowed:string[]) {
  if(typeof value!=="string"||!allowed.includes(value))throw invalid();
  return value;
}
function addressInput(input:unknown) {
  const a=parseBuyerAddress(input);
  if(!a)throw invalid();
  return {fields:[a.label,a.recipient,a.line,a.district,a.province,a.postalCode],isDefault:a.isDefault};
}

@Injectable()
export class BuyerAccountService {
  constructor(private readonly db:DatabaseService) {}
  private async withOwner<T>(actor:Actor, run:(client:PoolClient,id:string)=>Promise<T>) {
    if(!actor.grants.some(g=>g.role==="buyer"))throw new VelnoxError("FORBIDDEN","buyer account required");
    return this.db.transaction(async client=>{
      // Lock the owner row on every write/read so the address cap and default stay consistent.
      const result=await client.query("SELECT id FROM public.users WHERE id=$1 AND status='active' FOR UPDATE",[actor.userId]);
      if(!result.rowCount)throw new VelnoxError("UNAUTHENTICATED","buyer account is no longer active");
      return run(client,actor.userId);
    });
  }
  private async view(client:PoolClient,id:string) {
    const profile=await client.query(
      `SELECT u.email,coalesce(u.display_name,'') AS "displayName",u.email_verified_at IS NOT NULL AS "emailVerified",
        coalesce(p.avatar_style,'initials') AS "avatarStyle",coalesce(p.cover_style,'ink') AS "coverStyle"
      FROM public.users u LEFT JOIN public.buyer_preferences p ON p.buyer_id=u.id WHERE u.id=$1`,[id],
    );
    const {rows:addresses}=await client.query(
      `SELECT ${ADDRESS_COLUMNS} FROM public.buyer_addresses WHERE buyer_id=$1 ORDER BY is_default DESC,created_at,id`,[id],
    );
    return {profile:profile.rows[0],addresses};
  }

  async get(actor:Actor) {return this.withOwner(actor,(client,id)=>this.view(client,id));}

  async updateProfile(actor:Actor,body:unknown) {
    const obj=exactly(body,["displayName","avatarStyle","coverStyle"]);
    const name=safeText(obj.displayName,80);
    const avatar=pick(obj.avatarStyle,["initials","leaf","sun","wave"]);
    const cover=pick(obj.coverStyle,["ink","forest","sand","sky"]);
    return this.withOwner(actor,async(client,id)=>{
      await client.query("UPDATE public.users SET display_name=$2 WHERE id=$1",[id,name]);
      await client.query(
        `INSERT INTO public.buyer_preferences(buyer_id,avatar_style,cover_style) VALUES($1,$2,$3)
         ON CONFLICT(buyer_id) DO UPDATE SET avatar_style=EXCLUDED.avatar_style,cover_style=EXCLUDED.cover_style,updated_at=clock_timestamp()`,
        [id,avatar,cover],
      );
      return this.view(client,id);
    });
  }
  async upsertAddress(actor:Actor,body:unknown,addressId?:string) {
    const a=addressInput(body);
    if(addressId!==undefined&&!UUID.test(addressId))throw invalid();
    return this.withOwner(actor,async(client,id)=>{
      const {rows}=await client.query<{id:string,is_default:boolean}>(
        "SELECT id,is_default FROM public.buyer_addresses WHERE buyer_id=$1",[id],
      );
      const previous=addressId?rows.find(r=>r.id===addressId.toLowerCase()):null;
      if(addressId&&!previous)throw new VelnoxError("NOT_FOUND","address not found");
      if(!addressId&&rows.length>=MAX_ADDRESSES)throw new VelnoxError("CONFLICT","address limit reached");
      const nextDefault=a.isDefault||rows.length===0||previous?.is_default===true;
      if(nextDefault)await client.query("UPDATE public.buyer_addresses SET is_default=false WHERE buyer_id=$1 AND is_default",[id]);
      if(addressId) {
        await client.query(
          `UPDATE public.buyer_addresses SET label=$3,recipient=$4,line=$5,district=$6,province=$7,postal_code=$8,is_default=$9
            WHERE buyer_id=$1 AND id=$2`,[id,addressId,...a.fields,nextDefault],
        );
      } else {
        await client.query(
          `INSERT INTO public.buyer_addresses(buyer_id,label,recipient,line,district,province,postal_code,is_default)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[id,...a.fields,nextDefault],
        );
      }
      return this.view(client,id);
    });
  }

  async removeAddress(actor:Actor,addressId:string) {
    if(!UUID.test(addressId))throw invalid();
    return this.withOwner(actor,async(client,id)=>{
      const {rows:[removed]}=await client.query<{is_default:boolean}>(
        "DELETE FROM public.buyer_addresses WHERE buyer_id=$1 AND id=$2 RETURNING is_default",[id,addressId],
      );
      if(!removed)throw new VelnoxError("NOT_FOUND","address not found");
      if(removed.is_default)await client.query(
        `UPDATE public.buyer_addresses SET is_default=true
         WHERE buyer_id=$1 AND id=(SELECT id FROM public.buyer_addresses WHERE buyer_id=$1 ORDER BY created_at,id LIMIT 1)`,[id],
      );
      return this.view(client,id);
    });
  }
}
