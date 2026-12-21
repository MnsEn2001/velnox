import type { PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { VelnoxError, type Actor } from "@velnox/business-core";
import { APP_CONFIG, type AppConfig } from "../config.js";
import { DatabaseService } from "../database/database.service.js";

const columns = 'i.id, i.product_id AS "productId", p.title AS "productTitle", i.updated_at AS "updatedAt"';
type Thread = { id: string; productId: string; productTitle: string; updatedAt: Date };
type Message = { id: string; sender: "buyer" | "seller"; text: string; createdAt: Date };
type Side = { storeId: string } | undefined;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function missing(): never { throw new VelnoxError("NOT_FOUND","inquiry or product not found"); }
function id(value:unknown):string {
  if(typeof value!=="string"||!uuid.test(value))return missing();
  return value.toLowerCase();
}
function input(body:unknown,start:boolean){
  if(typeof body!=="object"||body===null||Array.isArray(body)){
    throw new VelnoxError("VALIDATION_FAILED","message text is required");
  }
  const value=body as Record<string, unknown>;
  if(Object.keys(value).some(key=>key!=="text"&&!(start&&key==="productId"))){
    throw new VelnoxError("VALIDATION_FAILED","unsupported inquiry fields");
  }
  const text=typeof value.text==="string"?value.text.trim():"";
  if(!text||[...text].length>1000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)){
    throw new VelnoxError("VALIDATION_FAILED","message must contain 1–1000 plain text characters");
  }
  return {text,productId:start?id(value.productId):undefined};
}

@Injectable()
export class InquiryService {
  constructor(private readonly db:DatabaseService,@Inject(APP_CONFIG) private readonly config:AppConfig){}
  private scope(actor:Actor,side:Side){
    if(this.config.appEnv!=="staging"||!this.config.stagingInquiries)return missing();
    if(side){
      const storeId=id(side.storeId);
      // Fulfillment-only grants and platform administrators are not inquiry participants.
      if(!actor.grants.some(g=>g.storeId===storeId&&(g.role==="seller_owner"||g.role==="seller_catalog_staff")))return missing();
      return {where:"i.store_id", key:storeId,sender:"seller" as const};
    }
    if(!actor.grants.some(g=>g.role==="buyer"&&!g.storeId)){
      throw new VelnoxError("FORBIDDEN","buyer role required");
    }
    return {where:"i.buyer_id",key:actor.userId,sender:"buyer" as const};
  }
  async list(actor:Actor,side?:Side){
    const {where,key}=this.scope(actor,side);
    const rows=await this.db.query<Thread>(`SELECT ${columns} FROM product_inquiries i JOIN products p ON p.id=i.product_id
      WHERE ${where}=$1 ORDER BY i.updated_at DESC,i.id DESC LIMIT 50`,[key]);
    return {items:rows.rows};
  }
  async detail(actor:Actor,threadId:string,side?:Side){
    const {where,key}=this.scope(actor,side);
    const rows=await this.db.query<Thread & {messages:Message[]}>(`SELECT ${columns},
      COALESCE((SELECT json_agg(m ORDER BY m."createdAt",m.id) FROM (
        SELECT id,sender,body AS text,created_at AS "createdAt" FROM product_inquiry_messages
        WHERE inquiry_id=i.id ORDER BY created_at DESC,id DESC LIMIT 100
      ) m),'[]'::json) AS messages FROM product_inquiries i JOIN products p ON p.id=i.product_id
      WHERE ${where}=$1 AND i.id=$2`,[key,id(threadId)]);
    if(!rows.rows[0])return missing();
    const {messages,...thread}=rows.rows[0];
    return {thread,messages};
  }
  async start(actor:Actor,body:unknown){
    this.scope(actor,undefined);
    const {text,productId}=input(body,true);
    return this.db.transaction(async client=>{
      const {rows:[record]}=await client.query<{id:string}>(
        `INSERT INTO product_inquiries (id,buyer_id,product_id,store_id)
         SELECT $1,$2,p.id,p.store_id FROM products p JOIN stores s ON s.id=p.store_id
         WHERE p.id=$3 AND p.status='published' AND s.status='approved'
         ON CONFLICT (buyer_id,product_id) DO UPDATE SET updated_at=product_inquiries.updated_at
         RETURNING id`,[randomUUID(),actor.userId,productId]);
      if(!record)return missing();
      return this.append(client,actor,record.id,text,undefined);
    });
  }
  async reply(actor:Actor,threadId:string,body:unknown,side?:Side){
    this.scope(actor,side);
    const {text}=input(body,false);
    return this.db.transaction(client=>this.append(client,actor,id(threadId),text,side));
  }
  private async append(client:PoolClient,
    actor:Actor,threadId:string,text:string,side:Side){
    const {where,key,sender}=this.scope(actor,side);
    const {rows:[thread]}=await client.query<Thread>(`UPDATE product_inquiries i SET updated_at=GREATEST(clock_timestamp(),i.updated_at+interval '1 microsecond')
      FROM products p JOIN stores s ON s.id=p.store_id WHERE p.id=i.product_id AND i.id=$2 AND ${where}=$1
      AND s.status='approved' RETURNING ${columns}`,[key,threadId]);
    if(!thread)return missing();
    const {rows:[message]}=await client.query<Message>(`INSERT INTO product_inquiry_messages (id,inquiry_id,sender,body,created_at)
      SELECT $1,id,$3,$4,updated_at FROM product_inquiries WHERE id=$2
      RETURNING id,sender,body AS text,created_at AS "createdAt"`,
      [randomUUID(),threadId,sender,text]);
    if(!message)throw new Error("inquiry insert returned no row");
    return {thread,message};
  }
}
