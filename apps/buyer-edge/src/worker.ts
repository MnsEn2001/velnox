import {verifyAccessToken} from "../../../services/api/src/auth/jwt.js";

import {parseBuyerAddress} from "../../../services/api/src/buyer-account/address-input.js";

import {requestJson} from "./request-json.js";
import {authPath,handleBuyerAuth,type BuyerAuthEnv} from "./auth-bridge.js";

import {privatePhoto,handlePrivatePhoto,type BuyerMediaEnv} from "./private-media.js";

type Resource="account"|"cart"|"cartWrite"|"profileWrite"|"addressWrite"|"mediaAuth";
interface Env extends BuyerAuthEnv, BuyerMediaEnv {
  APP_ENV:string;
  BUYER_EDGE_READS:string;
  BUYER_EDGE_CART_WRITES:string;
  BUYER_EDGE_PROFILE_WRITES:string;
  BUYER_EDGE_ADDRESS_WRITES:string;
  BUYER_SITE_ORIGIN:string;
  EDGE_DATABASE_URL:string;
  EDGE_CART_WRITE_DATABASE_URL:string;
  EDGE_PROFILE_WRITE_DATABASE_URL:string;
  EDGE_ADDRESS_WRITE_DATABASE_URL:string;
  JWT_SECRET:string;
}
const QUERIES:Record<Resource,string>={
  mediaAuth:"SELECT to_jsonb(buyer_edge.can_access_private_media($1::uuid,$2::uuid)) AS payload",
  account:"SELECT buyer_edge.read_account($1::uuid,$2::uuid) AS payload",
  cart:"SELECT buyer_edge.read_cart($1::uuid,$2::uuid) AS payload",
  cartWrite:"SELECT buyer_edge.write_cart($1::uuid,$2::uuid,$3::uuid,$4::integer) AS payload",
  addressWrite:"SELECT buyer_edge.write_address($1::uuid,$2::uuid,$3::text,$4::uuid,$5::jsonb) AS payload",
  profileWrite:"SELECT buyer_edge.write_profile($1::uuid,$2::uuid,$3::text,$4::text,$5::text) AS payload",
};
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const JWT=/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/;
const CART_ITEM="/v1/cart/items/";
const ADDRESS_PATH="/v1/buyer/account/addresses";
const ADDRESS_CODES=new Map<string,number>([["UNAUTHENTICATED",401],["NOT_FOUND",404],["CONFLICT",409],["VALIDATION_FAILED",400]]);
const PROFILE_PATH="/v1/buyer/account/profile";
const AVATARS=new Set(["initials","leaf","sun","wave"]);
const COVERS=new Set(["ink","forest","sand","sky"]);
const CART_CODES=new Map<string,number>([["UNAUTHENTICATED",401],["NOT_FOUND",404],["INSUFFICIENT_STOCK",409],["CONFLICT",409],["VALIDATION_FAILED",400]]);
const routes=new Map<string,Resource>([["/v1/buyer/account","account"],["/v1/cart","cart"]]);

async function load(env:Env,resource:Resource,params:Array<string|number|null>) {
  const [dsn,role]=resource==="cartWrite"?[env.EDGE_CART_WRITE_DATABASE_URL,"velnox_edge_cart_rw"]:
    resource==="profileWrite"?[env.EDGE_PROFILE_WRITE_DATABASE_URL,"velnox_edge_profile_rw"]:
    resource==="addressWrite"?[env.EDGE_ADDRESS_WRITE_DATABASE_URL,"velnox_edge_address_rw"]:
    resource==="mediaAuth"?[env.EDGE_MEDIA_DATABASE_URL,"velnox_edge_media_auth"]:
    [env.EDGE_DATABASE_URL,"velnox_edge_buyer_ro"];
  if(!dsn)throw Error("missing database target");
  const conn=new URL(dsn);
  if(conn.protocol!=="postgresql:"||!conn.hostname.endsWith(".neon.tech")||conn.port||
    conn.username!==role||!conn.password||conn.pathname!=="/velnox_buyer_edge_staging") throw Error("invalid test target");
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),4500);
  try {
    const res=await fetch("https://"+conn.hostname+"/sql",{
      signal:controller.signal,redirect:"manual",method:"POST",
      headers:{"content-type":"application/json","Neon-Connection-String":dsn,
        "Neon-Raw-Text-Output":"true","Neon-Array-Mode":"false"},
      body:JSON.stringify({query:QUERIES[resource],params}),
    });
    if(res.status!==200)throw Error("buyer database unavailable");
    const body=await res.json() as {rows?:Array<{payload:string|null}>};
    if(!Array.isArray(body.rows)||body.rows.length!==1||!Object.hasOwn(body.rows[0]!,"payload"))throw Error("bad buyer result");
    const payload=body.rows[0]!.payload;
    if(payload===null)return null;
    if(typeof payload!=="string"||payload.length>196608)throw Error("bad buyer payload");
    return JSON.parse(payload) as unknown;
  } finally {clearTimeout(timer);}
}

export default {
  async fetch(request:Request,env:Env) {
    const origin=request.headers.get("origin"), allowed=origin!==null&&origin===env.BUYER_SITE_ORIGIN;
    const headers={"cache-control":"private, no-store","vary":"Origin","x-content-type-options":"nosniff",
      ...(allowed?{"access-control-allow-origin":origin}:{})};
    const json=(status:number,value:unknown)=>Response.json(value,{status,headers});
    const url=new URL(request.url);
    if(authPath(url.pathname))return handleBuyerAuth(request,url,env,origin,allowed,headers);
    if(env.APP_ENV!=="staging"||env.BUYER_EDGE_READS!=="1")return json(503,{code:"DEPENDENCY_UNAVAILABLE"});
    const item=url.pathname.startsWith(CART_ITEM), profile=url.pathname===PROFILE_PATH;
    const addressList=url.pathname===ADDRESS_PATH, addressItem=url.pathname.startsWith(ADDRESS_PATH+"/");
    const address=addressList||addressItem, addressId=addressItem?url.pathname.slice(ADDRESS_PATH.length+1):null;
    const variantId=item?url.pathname.slice(CART_ITEM.length):null;
    const photo=privatePhoto(url.pathname);
    const resource=photo?"mediaAuth":item?"cartWrite":profile?"profileWrite":address?"addressWrite":routes.get(url.pathname);
    if(!resource)return json(404,{code:"NOT_FOUND"});
    if(item&&(!variantId||!UUID.test(variantId)))return json(400,{code:"VALIDATION_FAILED"});
    if(item&&env.BUYER_EDGE_CART_WRITES!=="1")return json(503,{code:"DEPENDENCY_UNAVAILABLE"});
    if(profile&&env.BUYER_EDGE_PROFILE_WRITES!=="1")return json(503,{code:"DEPENDENCY_UNAVAILABLE"});
    if(addressItem&&(!addressId||!UUID.test(addressId)))return json(400,{code:"VALIDATION_FAILED"});
    if(address&&env.BUYER_EDGE_ADDRESS_WRITES!=="1")return json(503,{code:"DEPENDENCY_UNAVAILABLE"});
    if(photo&&(env.BUYER_EDGE_PRIVATE_MEDIA!=="1"||!env.BUYER_PRIVATE_PHOTOS||!env.BUYER_PHOTO_RATE_LIMITER))
      return json(503,{code:"DEPENDENCY_UNAVAILABLE"});
    const methods=photo?["GET","PUT","DELETE"]:addressList?["POST"]:addressItem?["PUT","DELETE"]:item?["PUT","DELETE"]:profile?["PUT"]:["GET"];
    if(origin&&!allowed)return json(403,{code:"FORBIDDEN"});
    if(url.search)return json(400,{code:"VALIDATION_FAILED"});
    if(request.method==="OPTIONS"){
      const method=request.headers.get("access-control-request-method");
      const requested=(request.headers.get("access-control-request-headers")??"").toLowerCase().split(",").map(x=>x.trim()).filter(Boolean);
      if(!allowed||!method||!methods.includes(method)||
        requested.some(x=>x!=="authorization"&&!((item||profile||address||photo)&&x==="content-type")))return json(403,{code:"FORBIDDEN"});
      return new Response(null,{status:204,headers:{...headers,"access-control-allow-methods":methods.join(", ")+", OPTIONS",
        "access-control-allow-headers":item||profile||address||photo?"Authorization, Content-Type":"Authorization"}});
    }
    if(!methods.includes(request.method))return json(405,{code:"METHOD_NOT_ALLOWED"});
    if(typeof env.JWT_SECRET!=="string"||env.JWT_SECRET.length<32)return json(503,{code:"DEPENDENCY_UNAVAILABLE"});
    const auth=request.headers.get("authorization")??"";
    const token=auth.length<=4096?JWT.exec(auth)?.[1]:undefined;
    if(!token)return json(401,{code:"UNAUTHENTICATED"});
    try {
      const claims=verifyAccessToken(token,env.JWT_SECRET);
      if(!claims||claims.env!==env.APP_ENV||!UUID.test(claims.sub)||!UUID.test(claims.sid))return json(401,{code:"UNAUTHENTICATED"});
      if(photo)return await handlePrivatePhoto(request,env,claims.sub,photo,
        async()=>{
          const permit=await load(env,"mediaAuth",[claims.sub,claims.sid]);
          if(typeof permit!=="boolean")throw Error("invalid media authorization");
          return permit;
        },headers);
      if(address) {
        const op=request.method==="POST"?"add":request.method==="PUT"?"update":"remove";
        let data:string|null=null;
        if(op==="remove") {
          if(request.body!==null)return json(400,{code:"VALIDATION_FAILED"});
        } else {
          const parsed=parseBuyerAddress(await requestJson(request,8192));
          if(!parsed)return json(400,{code:"VALIDATION_FAILED"});
          data=JSON.stringify(parsed);
        }
        const result=await load(env,"addressWrite",[claims.sub,claims.sid,op,addressId,data]) as {code?:unknown,account?:unknown}|null;
        if(result?.code==="OK"&&result.account)return json(op==="add"?201:200,result.account);
        if(typeof result?.code==="string"){
          const status=ADDRESS_CODES.get(result.code);
          if(status)return json(status,{code:result.code});
        }
        return json(503,{code:"DEPENDENCY_UNAVAILABLE"});
      }
      if(profile) {
        const body=await requestJson(request,1024);
        const name=typeof body?.displayName==="string"?body.displayName.trim().normalize("NFC"):"";
        if(!body||Object.keys(body).length!==3||!name||Array.from(name).length>80||/[\p{Cc}\p{Cf}]/u.test(name)||
          typeof body.avatarStyle!=="string"||!AVATARS.has(body.avatarStyle)||
          typeof body.coverStyle!=="string"||!COVERS.has(body.coverStyle))return json(400,{code:"VALIDATION_FAILED"});
        const result=await load(env,"profileWrite",[claims.sub,claims.sid,name,body.avatarStyle,body.coverStyle]) as {code?:unknown,account?:unknown}|null;
        if(result?.code==="OK"&&result.account)return json(200,result.account);
        if(result?.code==="UNAUTHENTICATED")return json(401,{code:result.code});
        if(result?.code==="VALIDATION_FAILED")return json(400,{code:result.code});
        return json(503,{code:"DEPENDENCY_UNAVAILABLE"});
      }
      if(item) {
        let quantity:number|null=null;
        if(request.method==="PUT") {
          const body=await requestJson(request,256);
          const proposed=body?.quantity;
          if(!body||Object.keys(body).length!==1||typeof proposed!=="number"||!Number.isInteger(proposed)||proposed<1||proposed>99) {
            return json(400,{code:"VALIDATION_FAILED"});
          }
          quantity=proposed;
        } else if(request.body!==null)return json(400,{code:"VALIDATION_FAILED"});
        const result=await load(env,"cartWrite",[claims.sub,claims.sid,variantId,quantity]) as {code?:unknown,cart?:unknown}|null;
        if(result?.code==="OK"&&result.cart)return json(200,result.cart);
        if(typeof result?.code==="string"){
          const status=CART_CODES.get(result.code);
          if(status)return json(status,{code:result.code});
        }
        return json(503,{code:"DEPENDENCY_UNAVAILABLE"});
      }
      const result=await load(env,resource,[claims.sub,claims.sid]);
      return result===null?json(401,{code:"UNAUTHENTICATED"}):json(200,result);
    } catch {
      return json(503,{code:"DEPENDENCY_UNAVAILABLE"});
    }
  },
};
