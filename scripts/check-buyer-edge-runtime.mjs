import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DatabaseService } from "../services/api/src/database/database.service.ts";
import { AuthService } from "../services/api/src/auth/auth.service.ts";
import { RbacService } from "../services/api/src/auth/rbac.service.ts";
import { BuyerAccountService } from "../services/api/src/buyer-account/buyer-account.service.ts";
import { CartService } from "../services/api/src/cart/cart.service.ts";
import { loadConfig } from "../services/api/src/config.ts";
import { hotpCode,totpStep } from "../services/api/src/auth/totp.ts";
import { verifyAccessToken,signAccessToken } from "../services/api/src/auth/jwt.ts";

const pg=new URL(process.env.TEST_DATABASE_URL??"postgres://not-configured.invalid");
if(process.env.VELNOX_QA_DISPOSABLE_DB!=="1"||pg.hostname!=="127.0.0.1"||
  pg.pathname!=="/velnox_buyer_edge_staging"||pg.username!=="velnox_qa") {
  console.error("Requires an isolated numeric loopback buyer-edge QA database");
  process.exit(2);
}
const bundle=process.env.VELNOX_QA_BUYER_EDGE_BUNDLE;
if(!bundle)throw Error("Missing Wrangler dry-run bundle");
const rootRequire=createRequire(import.meta.url);
const requireWrangler=createRequire(rootRequire.resolve("../services/gateway/node_modules/wrangler/package.json"));
const { Miniflare }=requireWrangler("miniflare");
const secret=randomBytes(32).toString("hex");
const issuerToken=randomBytes(32).toString("hex");
const mfaSecret=randomBytes(32).toString("hex");
const config=loadConfig({APP_ENV:"staging",DATABASE_URL_POOLED:pg.toString(),
  JWT_SECRET:secret,GATEWAY_SERVICE_TOKEN:randomBytes(32).toString("hex"),
  MFA_ENCRYPTION_KEY:randomBytes(32).toString("hex"),
});
const db=new DatabaseService(config),auth=new AuthService(config,db);
const rbac=new RbacService(db), currentAccount=new BuyerAccountService(db),currentCart=new CartService(db,rbac);
const origin="https://velnox-shop-staging.pages.dev";
const api="https://buyer-edge.test";
const fakeNeonUrl="postgresql://velnox_edge_buyer_ro:"+randomUUID()+"@fixture.neon.tech/velnox_buyer_edge_staging?sslmode=require";
const writeNeonUrl=fakeNeonUrl.replace("velnox_edge_buyer_ro:","velnox_edge_cart_rw:");
const profileNeonUrl=fakeNeonUrl.replace("velnox_edge_buyer_ro:","velnox_edge_profile_rw:");
const addressNeonUrl=fakeNeonUrl.replace("velnox_edge_buyer_ro:","velnox_edge_address_rw:");
const mediaNeonUrl=fakeNeonUrl.replace("velnox_edge_buyer_ro:","velnox_edge_media_auth:");
const mediaQuery="SELECT to_jsonb(buyer_edge.can_access_private_media($1::uuid,$2::uuid)) AS payload";
const addressQuery="SELECT buyer_edge.write_address($1::uuid,$2::uuid,$3::text,$4::uuid,$5::jsonb) AS payload";
const addressRole="velnox_edge_address_rw";
const profileQuery="SELECT buyer_edge.write_profile($1::uuid,$2::uuid,$3::text,$4::text,$5::text) AS payload";
const writeQuery="SELECT buyer_edge.write_cart($1::uuid,$2::uuid,$3::uuid,$4::integer) AS payload";
const bundledCode=readFileSync(resolve(bundle),"utf8");
const allowedQueries=new Set([
  "SELECT buyer_edge.read_account($1::uuid,$2::uuid) AS payload",
  "SELECT buyer_edge.read_cart($1::uuid,$2::uuid) AS payload",
]);
let calls=0, miniflare, step="init", respondRedirect=false;
let issuerOrigin,issuerCalls=0,authResponseMode="normal";
const issuerChildren=[];

function runtime(fixture,write=fixture,profile=write,address=profile,authOn=false,authRate=authOn,media=fixture) {
  return new Miniflare({
    modules:true,script:bundledCode,compatibilityDate:"2025-07-18",compatibilityFlags:["nodejs_compat"],
    ratelimits:{...(authRate?{BUYER_AUTH_RATE_LIMITER:{simple:{limit:3,period:60}}}:{}),
      ...(media?{BUYER_PHOTO_RATE_LIMITER:{simple:{limit:24,period:60}}}:{})},
    ...(media?{r2Buckets:["BUYER_PRIVATE_PHOTOS"]}:{}),
    bindings:{APP_ENV:"staging",BUYER_EDGE_READS:fixture?"1":"0",BUYER_SITE_ORIGIN:origin,
      EDGE_DATABASE_URL:fakeNeonUrl,EDGE_CART_WRITE_DATABASE_URL:writeNeonUrl,
      BUYER_EDGE_CART_WRITES:write?"1":"0",BUYER_EDGE_PROFILE_WRITES:profile?"1":"0",EDGE_PROFILE_WRITE_DATABASE_URL:profileNeonUrl,BUYER_EDGE_ADDRESS_WRITES:address?"1":"0",EDGE_ADDRESS_WRITE_DATABASE_URL:addressNeonUrl,JWT_SECRET:secret,
      ...(media?{BUYER_EDGE_PRIVATE_MEDIA:"1",EDGE_MEDIA_DATABASE_URL:mediaNeonUrl}:{}),
      ...(authOn?{BUYER_EDGE_AUTH:"1",BUYER_AUTH_ISSUER_TOKEN:issuerToken}:{})},
    ...(authOn?{serviceBindings:{
      BUYER_AUTH_ISSUER:async request=>{
        issuerCalls++;
        assert.equal(request.headers.get("x-velnox-gateway-token"),issuerToken);
        assert.equal(request.headers.get("cookie"),null);
        assert.equal(request.headers.get("authorization"),null);
        assert.equal(request.headers.get("x-forwarded-for"),null);
        assert.equal(request.headers.get("origin"),null);
        const url=new URL(request.url);
        assert.equal(url.origin,"https://velnox-identity.internal");
        if(authResponseMode==="redirect")return new Response(null,{status:307,headers:{Location:"https://unrelated.invalid/","set-cookie":"ignored=1"}});
        const result=await fetch(issuerOrigin+url.pathname,{method:request.method,redirect:"manual",
          headers:{"content-type":"application/json","x-velnox-gateway-token":issuerToken},
          body:await request.text(),signal:AbortSignal.timeout(5000)});
        const headers=new Headers(result.headers);
        headers.set("set-cookie","ignored=1");
        headers.set("access-control-allow-origin","https://unrelated.invalid");
        return new Response(result.body,{status:result.status,headers});
      },
    }}:{}),

    outboundService:async request=>{
      calls++;
      assert.equal(request.url,"https://fixture.neon.tech/sql");
      assert.equal(request.method,"POST");
      if(respondRedirect)return new Response(null,{status:302,headers:{Location:"https://other.invalid/"}});
      const {query,params}=await request.json();
      const writing=query===writeQuery, profileWrite=query===profileQuery,addressWrite=query===addressQuery,mediaAuth=query===mediaQuery;
      assert.equal(allowedQueries.has(query)||writing||profileWrite||addressWrite||mediaAuth,true);
      assert.equal(request.headers.get("Neon-Connection-String"),mediaAuth?mediaNeonUrl:addressWrite?addressNeonUrl:writing?writeNeonUrl:profileWrite?profileNeonUrl:fakeNeonUrl);
      assert.equal(params.length,writing?4:profileWrite||addressWrite?5:2);
      try {
        const {rows}=await db.transaction(async client=>{
          await client.query(mediaAuth?"SET LOCAL ROLE velnox_edge_media_auth":addressWrite?"SET LOCAL ROLE velnox_edge_address_rw":writing?"SET LOCAL ROLE velnox_edge_cart_rw":profileWrite?"SET LOCAL ROLE velnox_edge_profile_rw":"SET LOCAL ROLE velnox_edge_buyer_ro");
          return client.query(query,params);
        });
        return Response.json({rows:rows.map(r=>({payload:r.payload===null?null:JSON.stringify(r.payload)}))});
      } catch(error) {
        const code=typeof error?.code==="string"&&/^[A-Z0-9]{5}$/.test(error.code)?error.code:"unknown";
        console.error("Fixture SQL failed with "+code);
        return Response.json({error:"fixture SQL failed"},{status:500});
      }
    },
  });
}
async function newBuyer(prefix) {
  const email=prefix+"-"+randomUUID()+"@example.invalid",password="DisposableQA!"+randomUUID();
  await auth.register({email,password,displayName:"Synthetic "+prefix,
    consents:{termsVersion:"test-edge-v1",privacyVersion:"test-edge-v1"}});
  const session=await auth.login({email,password});
  const claims=verifyAccessToken(session.accessToken,secret);
  assert.ok(claims);
  return {email,token:session.accessToken,userId:claims.sub,sessionId:claims.sid};
}
try {
  await db.query("CREATE ROLE velnox_edge_buyer_ro NOLOGIN NOINHERIT");
  await db.query("GRANT USAGE ON SCHEMA buyer_edge TO velnox_edge_buyer_ro");
  await db.query("GRANT EXECUTE ON FUNCTION buyer_edge.read_account(uuid,uuid),buyer_edge.read_cart(uuid,uuid) TO velnox_edge_buyer_ro");
  await db.query("CREATE ROLE velnox_edge_cart_rw NOLOGIN NOINHERIT");
  await db.query("GRANT USAGE ON SCHEMA buyer_edge TO velnox_edge_cart_rw");
  await db.query("GRANT EXECUTE ON FUNCTION buyer_edge.write_cart(uuid,uuid,uuid,integer) TO velnox_edge_cart_rw");
  await db.query("CREATE ROLE velnox_edge_profile_rw NOLOGIN NOINHERIT");
  await db.query("GRANT USAGE ON SCHEMA buyer_edge TO velnox_edge_profile_rw");
  await db.query("GRANT EXECUTE ON FUNCTION buyer_edge.write_profile(uuid,uuid,text,text,text) TO velnox_edge_profile_rw");
  await db.query("CREATE ROLE velnox_edge_address_rw NOLOGIN NOINHERIT");
  await db.query("GRANT USAGE ON SCHEMA buyer_edge TO velnox_edge_address_rw");
  await db.query("GRANT EXECUTE ON FUNCTION buyer_edge.write_address(uuid,uuid,text,uuid,jsonb) TO velnox_edge_address_rw");
  await db.query("CREATE ROLE velnox_edge_media_auth NOLOGIN NOINHERIT");
  await db.query("GRANT USAGE ON SCHEMA buyer_edge TO velnox_edge_media_auth");
  await db.query("GRANT EXECUTE ON FUNCTION buyer_edge.can_access_private_media(uuid,uuid) TO velnox_edge_media_auth");
  step="restricted DB roles";
  for(const [role,queries] of [
    ["velnox_edge_buyer_ro",["SELECT * FROM public.users","SELECT * FROM public.buyer_addresses",
      "SELECT buyer_edge.active_buyer(gen_random_uuid(),gen_random_uuid())","DELETE FROM public.shopper_cart_items",
      "SELECT buyer_edge.write_cart(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),1)"]],
    ["velnox_edge_cart_rw",["SELECT * FROM public.users","SELECT * FROM public.buyer_addresses",
      "DELETE FROM public.shopper_cart_items","SELECT buyer_edge.read_account(gen_random_uuid(),gen_random_uuid())"]],
    ["velnox_edge_profile_rw",["UPDATE public.users SET display_name='denied'",
      "SELECT buyer_edge.read_account(gen_random_uuid(),gen_random_uuid())","DELETE FROM public.shopper_cart_items"]],
    ["velnox_edge_media_auth",["SELECT * FROM public.users","SELECT * FROM public.buyer_addresses",
      "SELECT buyer_edge.read_account(gen_random_uuid(),gen_random_uuid())",
      "SELECT buyer_edge.active_buyer(gen_random_uuid(),gen_random_uuid())"]],
    [addressRole,["SELECT * FROM public.buyer_addresses","DELETE FROM public.buyer_addresses",
      "SELECT buyer_edge.read_account(gen_random_uuid(),gen_random_uuid())",
      "SELECT buyer_edge.write_profile(gen_random_uuid(),gen_random_uuid(),'name','leaf','forest')"]],
  ]) {
    for(const query of queries)await assert.rejects(db.transaction(async client=>{
      await client.query("SET LOCAL ROLE "+role);
      await client.query(query);
    }),{code:"42501"});
  }
  step="existing issuer and synthetic account fixtures";
  const buyer=await newBuyer("first"),other=await newBuyer("second");
  const store=randomUUID(),product=randomUUID(),variant=randomUUID();
  await db.query("INSERT INTO public.stores(id,owner_id,name,status) VALUES($1,$2,'Edge fixture shop','approved')",[store,other.userId]);
  await db.query("INSERT INTO public.products(id,store_id,title,status) VALUES($1,$2,'Edge fixture bag','published')",[product,store]);
  await db.query("INSERT INTO public.variants(id,product_id,sku,price_satang,stock) VALUES($1,$2,'EDGE-DEMO',45900,4)",[variant,product]);
  await db.query("INSERT INTO public.shopper_cart_items(buyer_id,variant_id,quantity) VALUES($1,$2,2)",[buyer.userId,variant]);
  await db.query(`INSERT INTO public.buyer_addresses(buyer_id,label,recipient,line,district,province,postal_code,is_default)
    VALUES($1,'Edge fixture','Fake recipient','Synthetic road','Test district','Test province','10500',true)`,[buyer.userId]);

  step="Workerd remains closed by default";
  miniflare=runtime(false);
  assert.equal((await miniflare.dispatchFetch(api+"/v1/buyer/account")).status,503);
  assert.equal(calls,0);
  await miniflare.dispose();miniflare=runtime(true,false);
  assert.equal((await miniflare.dispatchFetch(api+"/v1/cart/items/"+variant,{method:"PUT"})).status,503);
  assert.equal(calls,0);
  await miniflare.dispose();miniflare=runtime(true,true,true,false);
  const addressPath="/v1/buyer/account/addresses";
  assert.equal((await miniflare.dispatchFetch(api+addressPath,{method:"POST"})).status,503);
  assert.equal(calls,0);
  await miniflare.dispose();miniflare=runtime(true,true,true,true,false,false,false);
  assert.equal((await miniflare.dispatchFetch(api+"/v1/buyer/account/private-photos/avatar")).status,503);
  assert.equal(calls,0);
  await miniflare.dispose();miniflare=runtime(true);

  const hit=(path,{method="GET",token,originHeader=origin,extra={},body}={})=>miniflare.dispatchFetch(api+path,{
    method,headers:{origin:originHeader,...(token?{authorization:"Bearer "+token}:{}),...(body?{"content-type":"application/json"}:{}),...extra},
    ...(body?{body:JSON.stringify(body)}:{}),
  });
  step="routing and CORS before DB";
  assert.equal((await hit("/v1/auth/login",{method:"POST"})).status,503);
  assert.equal((await hit("/v1/cart",{token:buyer.token,method:"PUT"})).status,405);
  assert.equal((await hit("/v1/cart?buyerId="+other.userId,{token:buyer.token})).status,400);
  assert.equal((await hit("/v1/cart",{token:buyer.token,originHeader:"https://unrelated.invalid"})).status,403);
  const preflight=await hit("/v1/cart",{method:"OPTIONS",extra:{
    "access-control-request-method":"GET","access-control-request-headers":"authorization",
  }});
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get("access-control-allow-origin"),origin);
  assert.equal((await hit("/v1/cart",{method:"OPTIONS",extra:{"access-control-request-method":"PUT"}})).status,403);
  assert.equal((await hit("/v1/cart")).status,401);
  const expired=signAccessToken({sub:buyer.userId,sid:buyer.sessionId,env:"staging",ttlSeconds:1},secret,new Date(Date.now()-90000)).token;
  const wrongEnv=signAccessToken({sub:buyer.userId,sid:buyer.sessionId,env:"production",ttlSeconds:30},secret).token;
  for(const token of [expired,wrongEnv,buyer.token.slice(0,-2)+"AA"]) {
    assert.equal((await hit("/v1/cart",{token})).status,401);
  }
  assert.equal(calls,0);
  step="private photos use real local R2 bindings, kept in quarantine";
  const photoRoot="/v1/buyer/account/private-photos/";
  const photoPng=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+xvp8AAAAASUVORK5CYII=","base64");
  const photoRequest=(kind,method,token,bytes=undefined,type="image/png",extra={})=>miniflare.dispatchFetch(api+photoRoot+kind,{
    method,headers:{origin,...(token?{authorization:"Bearer "+token}:{}),...(bytes?{"content-type":type}:{}),...extra},
    ...(bytes?{body:bytes}:{}),
  });
  const photos=await miniflare.getR2Bucket("BUYER_PRIVATE_PHOTOS");
  assert.equal((await photoRequest("avatar","PUT",undefined,photoPng)).status,401);
  assert.equal((await photoRequest("avatar","PUT",buyer.token,photoPng,undefined,{origin:"https://unrelated.invalid"})).status,403);
  assert.equal((await photoRequest("avatar","GET",buyer.token)).status,404);
  const flight=await photoRequest("avatar","OPTIONS",undefined,undefined,undefined,{
    "access-control-request-method":"PUT","access-control-request-headers":"authorization,content-type",
  });
  assert.equal(flight.status,204);
  assert.equal((await photoRequest("avatar","PUT",buyer.token,Buffer.from("not an image"))).status,415);
  assert.equal((await photoRequest("avatar","PUT",buyer.token,photoPng,"image/svg+xml")).status,415);
  assert.equal((await photoRequest("avatar","PUT",buyer.token,Buffer.alloc(1024*1024+1))).status,413);
  assert.equal((await photos.list()).objects.length,0);

  const avatar=await photoRequest("avatar","PUT",buyer.token,photoPng);
  assert.equal(avatar.status,200);
  assert.deepEqual(await avatar.json(),{kind:"avatar",status:"quarantined"});
  assert.equal((await photoRequest("cover","PUT",buyer.token,photoPng)).status,200);
  assert.equal((await photos.list()).objects.length,2);
  assert.equal((await photoRequest("avatar","GET",other.token)).status,404);
  assert.equal((await photoRequest("avatar?owner="+buyer.userId,"GET",other.token)).status,400);
  assert.equal((await photoRequest("avatar","DELETE",other.token)).status,204);
  const ownedPhoto=await photoRequest("avatar","GET",buyer.token);
  assert.equal(ownedPhoto.status,200);
  assert.equal(ownedPhoto.headers.get("cache-control"),"private, no-store");
  assert.equal(ownedPhoto.headers.get("content-type"),"application/octet-stream");
  assert.match(ownedPhoto.headers.get("content-disposition"),/^attachment/);
  assert.deepEqual(Buffer.from(await ownedPhoto.arrayBuffer()),photoPng);
  assert.equal((await photoRequest("cover","DELETE",buyer.token)).status,204);
  assert.equal((await photoRequest("cover","GET",buyer.token)).status,404);
  assert.equal((await photos.list()).objects.length,1);
  calls=0; // Subsequent existing read tests track only their own Neon requests.
  step="existing login token reads only own PostgreSQL data";
  respondRedirect=true;
  assert.equal((await hit("/v1/buyer/account",{token:buyer.token})).status,503);
  assert.equal(calls,1);
  respondRedirect=false;
  const mine=await hit("/v1/buyer/account",{token:buyer.token});
  assert.equal(mine.status,200);
  assert.equal(mine.headers.get("cache-control"),"private, no-store");
  const account=await mine.json();assert.equal(account.profile.email,buyer.email);
  assert.equal(account.addresses[0].postalCode,"10500");
  assert.equal(Object.hasOwn(account.profile,"password_hash"),false);
  const actor=await rbac.loadActor(buyer.userId,false);
  assert.deepEqual(account,await currentAccount.get(actor));
  const cart=await (await hit("/v1/cart",{token:buyer.token})).json();
  assert.equal(cart.subtotalSatang,91800);
  assert.equal(cart.items[0].sku,"EDGE-DEMO");
  assert.deepEqual(cart,await currentCart.get(actor));
  const isolated=await (await hit("/v1/buyer/account",{token:other.token})).json();
  assert.equal(isolated.profile.email,other.email);assert.equal(isolated.addresses.length,0);
  const otherCart=await (await hit("/v1/cart",{token:other.token})).json();
  assert.equal(otherCart.items.length,0);
  step="profile write is owner-bound, limited to styling fields, and matches Nest reads";
  const profilePath="/v1/buyer/account/profile";
  const preferences={displayName:"ผู้ซื้อ Velnox ทดสอบ",avatarStyle:"leaf",coverStyle:"forest"};
  const updated=await hit(profilePath,{method:"PUT",token:buyer.token,body:preferences});
  assert.equal(updated.status,200);
  const profileAccount=await updated.json();
  assert.equal(profileAccount.profile.displayName,preferences.displayName);
  assert.equal(profileAccount.profile.coverStyle,"forest");
  assert.deepEqual(profileAccount,await currentAccount.get(actor));
  assert.equal((await hit(profilePath,{method:"PUT",token:buyer.token,body:{...preferences,email:other.email}})).status,400);
  assert.equal((await hit(profilePath,{method:"PUT",token:buyer.token,body:{...preferences,coverStyle:"url(https://unrelated.invalid)"}})).status,400);
  assert.deepEqual((await (await hit("/v1/buyer/account",{token:other.token})).json()).profile,isolated.profile);
  step="address create, edit, delete and address cap on Workerd with scoped PostgreSQL";
  const addressBody={label:"บ้าน",recipient:"ผู้รับทดสอบ",line:"ถนนทดสอบ 1",district:"เขตทดสอบ",
    province:"จังหวัดทดสอบ",postalCode:"10500",isDefault:true};
  const add=(token,body=addressBody)=>hit(addressPath,{method:"POST",token,body});
  const edit=(id,token,body=addressBody)=>hit(addressPath+"/"+id,{method:"PUT",token,body});
  const removeAddress=(id,token)=>hit(addressPath+"/"+id,{method:"DELETE",token});
  assert.equal((await hit(addressPath,{method:"OPTIONS",extra:{"access-control-request-method":"POST","access-control-request-headers":"authorization,content-type"}})).status,204);
  assert.equal((await hit(addressPath,{method:"OPTIONS",extra:{"access-control-request-method":"PUT"}})).status,403);
  assert.equal((await add(undefined)).status,401);
  assert.equal((await add(buyer.token,{...addressBody,buyerId:other.userId})).status,400);
  assert.equal((await add(buyer.token,{...addressBody,postalCode:"00500"})).status,400);
  assert.equal((await add(buyer.token,{...addressBody,line:"x".repeat(8200)})).status,400);
  const added=await add(buyer.token);
  assert.equal(added.status,201);
  assert.equal(added.headers.get("cache-control"),"private, no-store");
  const afterAdd=await added.json();
  assert.equal(afterAdd.addresses.length,2);
  assert.deepEqual(afterAdd,await currentAccount.get(actor));
  const [newAddress,originalAddress]=afterAdd.addresses;
  assert.equal(newAddress.isDefault,true);
  assert.equal(originalAddress.isDefault,false);
  for(const ownerError of [await edit(newAddress.id,other.token),await removeAddress(newAddress.id,other.token)]) {
    assert.equal(ownerError.status,404);
  }
  const revision=async id=>(await db.query("SELECT revision FROM public.buyer_addresses WHERE id=$1",[id])).rows[0].revision;
  const initialRevision=await revision(newAddress.id);
  assert.equal((await edit(newAddress.id,buyer.token,{...addressBody,label:"ชื่อใหม่",isDefault:false})).status,200);
  assert.equal(await revision(newAddress.id),initialRevision);
  const changedAddress=await edit(newAddress.id,buyer.token,{...addressBody,line:"ถนนทดสอบ 2"});
  assert.equal(changedAddress.status,200);
  assert.notEqual(await revision(newAddress.id),initialRevision);
  assert.equal((await changedAddress.json()).addresses[0].postalCode,addressBody.postalCode);
  const removedAddress=await removeAddress(newAddress.id,buyer.token);
  assert.equal(removedAddress.status,200);
  const afterRemove=await removedAddress.json();
  assert.equal(afterRemove.addresses.length,1);
  assert.equal(afterRemove.addresses[0].id,originalAddress.id);
  assert.equal(afterRemove.addresses[0].isDefault,true);
  assert.equal((await removeAddress(newAddress.id,buyer.token)).status,404);
  const accountActorOther=await rbac.loadActor(other.userId,false);
  const firstOther=await add(other.token,{...addressBody,isDefault:false});
  assert.equal(firstOther.status,201);
  assert.equal((await firstOther.json()).addresses[0].isDefault,true);
  for(let i=0;i<8;i++) {
    assert.equal((await add(other.token,{...addressBody,label:"ทดสอบ "+i,isDefault:false})).status,201);
  }
  const race=await Promise.all([
    add(other.token,{...addressBody,label:"Worker"}).then(r=>r.status),
    currentAccount.upsertAddress(accountActorOther,{...addressBody,label:"Nest"}).then(()=>201,error=>{
      assert.equal(error?.code,"CONFLICT");return 409;
    }),
  ]);
  assert.deepEqual(race.sort(),[201,409]);
  const capacity=await currentAccount.get(accountActorOther);
  assert.equal(capacity.addresses.length,10);
  assert.equal(capacity.addresses.filter(a=>a.isDefault).length,1);
  step="write CORS, owner isolation, changed quantities and no stock reservation";
  const itemPath="/v1/cart/items/"+variant, put=(v,token,quantity)=>hit("/v1/cart/items/"+v,{method:"PUT",token,body:{quantity}});
  const putFlight=await hit(itemPath,{method:"OPTIONS",extra:{"access-control-request-method":"PUT","access-control-request-headers":"authorization,content-type"}});
  assert.equal(putFlight.status,204);
  assert.equal(putFlight.headers.get("access-control-allow-methods"),"PUT, DELETE, OPTIONS");
  assert.equal((await hit(itemPath,{method:"PUT",token:buyer.token,body:{quantity:1,buyerId:other.userId}})).status,400);
  assert.equal((await put(variant,buyer.token,1.5)).status,400);
  assert.equal((await put(variant,buyer.token,100)).status,400);
  const changed=await put(variant,buyer.token,3);
  assert.equal(changed.status,200);
  const changeView=await changed.json();
  assert.equal(changeView.subtotalSatang,137700);
  assert.deepEqual(changeView,await currentCart.get(actor));
  assert.equal((await put(variant,buyer.token,5)).status,409);
  assert.equal((await put(variant,other.token,2)).status,200);
  assert.equal((await (await hit("/v1/cart",{token:buyer.token})).json()).items[0].quantity,3);
  const removed=await hit(itemPath,{method:"DELETE",token:other.token});
  assert.equal(removed.status,200);
  assert.equal((await removed.json()).items.length,0);
  assert.equal((await hit(itemPath,{method:"DELETE",token:other.token})).status,200);
  assert.equal((await db.query("SELECT reserved FROM public.variants WHERE id=$1",[variant])).rows[0].reserved,0);

  step="rollback if combined total would exceed safe money range";
  const highA=randomUUID(),highB=randomUUID();
  await db.query("INSERT INTO public.variants(id,product_id,sku,price_satang,stock) VALUES($1,$3,'HIGH-A',4503599627370496,2),($2,$3,'HIGH-B',4503599627370496,2)",[highA,highB,product]);
  assert.equal((await put(highA,other.token,1)).status,200);
  assert.equal((await put(highB,other.token,1)).status,409);
  const stillSingle=await (await hit("/v1/cart",{token:other.token})).json();
  assert.equal(stillSingle.items.length,1);
  assert.equal(stillSingle.subtotalSatang,4503599627370496);
  await hit("/v1/cart/items/"+highA,{method:"DELETE",token:other.token});

  step="concurrent line-cap check under buyer lock";
  const {rows:more}=await db.query(`INSERT INTO public.variants(id,product_id,sku,price_satang,stock)
    SELECT gen_random_uuid(),$1,'CAP-'||i,100,10 FROM generate_series(1,101) i RETURNING id`,[product]);
  await db.query(`INSERT INTO public.shopper_cart_items(buyer_id,variant_id,quantity)
    SELECT $1,id,1 FROM unnest($2::uuid[]) id`,[other.userId,more.slice(0,99).map(row=>row.id)]);
  const otherActor=await rbac.loadActor(other.userId,false);
  const result=await Promise.all([
    put(more[99].id,other.token,1).then(r=>r.status),
    currentCart.put(otherActor,more[100].id,{quantity:1}).then(()=>200,error=>{
      assert.equal(error?.code,"CONFLICT");
      return 409;
    }),
  ]);
  assert.deepEqual(result.sort(),[200,409]);
  assert.equal((await (await hit("/v1/cart",{token:other.token})).json()).items.length,100);
  // Original API and Worker share the same lock and tables; never mutate stock here.
  assert.equal((await db.query("SELECT reserved FROM public.variants WHERE id=$1",[variant])).rows[0].reserved,0);

  step="published status, session binding and revocation";
  await db.query("UPDATE public.products SET status='suspended' WHERE id=$1",[product]);
  const unavailable=await (await hit("/v1/cart",{token:buyer.token})).json();
  assert.equal(unavailable.items[0].title,null);
  assert.equal(unavailable.items[0].status,"not_public");
  assert.deepEqual(unavailable,await currentCart.get(actor));
  const mismatched=signAccessToken({sub:other.userId,sid:buyer.sessionId,env:"staging",ttlSeconds:30},secret).token;
  assert.equal((await hit("/v1/buyer/account",{token:mismatched})).status,401);
  await db.query("UPDATE public.user_roles SET revoked_at=clock_timestamp() WHERE user_id=$1 AND role='buyer'",[other.userId]);
  assert.equal((await hit("/v1/cart",{token:other.token})).status,401);
  assert.equal((await put(variant,other.token,1)).status,401);
  await db.query("UPDATE public.sessions SET status='revoked',revoked_at=clock_timestamp() WHERE id=$1",[buyer.sessionId]);
  assert.equal((await hit("/v1/buyer/account",{token:buyer.token})).status,401);
  assert.equal((await hit(itemPath,{method:"DELETE",token:buyer.token})).status,401);
  assert.equal((await hit(profilePath,{method:"PUT",token:buyer.token,body:preferences})).status,401);
  assert.equal((await photoRequest("avatar","GET",buyer.token)).status,401);
  assert.equal((await photoRequest("avatar","DELETE",buyer.token)).status,401);
  assert.equal((await photos.list()).objects.length,1);
  console.log("PASS private photo PUT/GET/DELETE on local R2: owner isolation, revocation, limits, bytes, and download-only quarantine");
  assert.equal((await add(buyer.token)).status,401);
  assert.equal((await removeAddress(originalAddress.id,buyer.token)).status,401);
  step="compiled issuer on disposable PostgreSQL";
  async function startIssuer() {
    const lease=createServer();
    lease.listen(0,"127.0.0.1");
    await once(lease,"listening");
    const port=lease.address().port;
    await new Promise(resolve=>lease.close(resolve));
    const origin="http://127.0.0.1:"+port;
    const child=spawn(process.execPath,["services/api/dist/services/api/src/main.js"],{
      stdio:"ignore",env:{PATH:process.env.PATH,APP_ENV:"staging",PORT:String(port),API_LISTEN_LOOPBACK:"1",
        DATABASE_URL_POOLED:pg.toString(),GATEWAY_SERVICE_TOKEN:issuerToken,JWT_SECRET:secret,MFA_ENCRYPTION_KEY:mfaSecret,
        AUTH_ISSUER_RATE_LIMIT:"1",AUTH_ISSUER_PASSWORD_LIMIT:"10",AUTH_ISSUER_SESSION_LIMIT:"10",AUTH_ISSUER_LOGOUT_LIMIT:"10"},
    });
    issuerChildren.push({child,closed:new Promise(resolve=>{child.once("exit",resolve);child.once("error",resolve);})});
    for(let i=0;i<60&&child.exitCode===null;i++){
      try {if((await fetch(origin+"/v1/health/ready",{signal:AbortSignal.timeout(500)})).ok)return origin;}
      catch {}
      await sleep(100);
    }
    throw Error("private issuer failed readiness");
  }
  issuerOrigin=await startIssuer();
  assert.equal((await fetch(issuerOrigin+"/v1/auth/login",{method:"POST",headers:{"content-type":"application/json"},body:"{}"})).status,401);
  await miniflare.dispose();miniflare=runtime(true,true,true,true,true,false);
  const register="/v1/auth/register",login="/v1/auth/login",refresh="/v1/auth/refresh",logout="/v1/auth/logout";
  const email="edge-issuer-"+randomUUID()+"@example.invalid",password="DisposableQA!"+randomUUID();
  const authSend=(path,body,ip="192.0.2.11",more={})=>hit(path,{method:"POST",body,
    extra:{...(ip?{"cf-connecting-ip":ip}:{}),...more}});
  const registration={email,password,displayName:"Edge issuer QA",consents:{termsVersion:"qa",privacyVersion:"qa"}};
  assert.equal((await authSend(register,registration)).status,503);
  assert.equal(issuerCalls,0);
  await miniflare.dispose();miniflare=runtime(true,true,true,true,true);
  step="auth request gates";
  assert.equal((await hit(register,{method:"OPTIONS",extra:{"access-control-request-method":"POST","access-control-request-headers":"content-type"}})).status,204);
  assert.equal((await hit(register,{method:"OPTIONS",extra:{"access-control-request-method":"POST","access-control-request-headers":"authorization"}})).status,403);
  assert.equal((await hit(register,{method:"POST",body:registration,originHeader:"https://blocked.invalid"})).status,403);
  assert.equal((await authSend(register+"?unexpected=1",registration)).status,400);
  assert.equal((await hit(register,{method:"GET"})).status,405);
  assert.equal((await authSend(register,registration,"not-an-address")).status,503);
  assert.equal((await authSend(register,{...registration,displayName:"x".repeat(4200)},"192.0.2.12")).status,400);
  assert.equal(issuerCalls,0);
  authResponseMode="redirect";
  const redirected=await authSend(register,registration,"192.0.2.13");
  assert.equal(redirected.status,503);
  assert.equal(redirected.headers.get("location"),null);
  assert.equal(redirected.headers.get("set-cookie"),null);
  authResponseMode="normal";

  step="register and login through Workerd, read and revoke real session";
  const registered=await authSend(register,registration,undefined,{"x-velnox-gateway-token":"caller-ignored",
    "x-forwarded-for":"192.0.2.94","cookie":"caller=ignored","authorization":"Bearer caller-ignored"});
  assert.equal(registered.status,202);
  assert.deepEqual(await registered.json(),{accepted:true});
  assert.equal(registered.headers.get("cache-control"),"private, no-store");
  assert.equal(registered.headers.get("set-cookie"),null);
  assert.equal(registered.headers.get("access-control-allow-origin"),origin);
  assert.equal((await authSend(register,{...registration,password:"Other-Password!"+randomUUID()})).status,202);
  const hash=(await db.query("SELECT password_hash FROM public.users WHERE email=$1",[email])).rows[0].password_hash;
  assert.match(hash,/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  const wrong=await authSend(login,{email,password:"Wrong"});
  const unknown=await authSend(login,{email:"absent-"+randomUUID()+"@example.invalid",password:"Wrong"});
  assert.equal(wrong.status,401);
  assert.equal(unknown.status,401);
  assert.deepEqual(await wrong.json(),await unknown.json());
  const loginResult=await authSend(login,{email,password});
  assert.equal(loginResult.status,200);
  const creds=await loginResult.json();
  assert.equal((await hit("/v1/buyer/account",{token:creds.accessToken})).status,200);
  const callCount=issuerCalls;
  assert.equal((await authSend(login,{email,password},"192.0.2.11",{"x-forwarded-for":"192.0.2.29"})).status,429);
  assert.equal(issuerCalls,callCount);
  const renewed=await authSend(refresh,{refreshToken:creds.refreshToken});
  assert.equal(renewed.status,200);
  const next=await renewed.json();
  assert.equal((await hit("/v1/buyer/account",{token:next.accessToken})).status,200);
  assert.equal((await authSend(logout,{refreshToken:next.refreshToken})).status,200);
  assert.equal((await hit("/v1/buyer/account",{token:next.accessToken})).status,401);
  assert.equal((await authSend(refresh,{refreshToken:next.refreshToken})).status,401);
  step="MFA challenge remains mandatory and recovery proof is one time";
  const enrollLogin=await (await authSend(login,{email,password},"192.0.2.15")).json();
  const issuerMfa=(path,body)=>fetch(issuerOrigin+"/v1/auth/mfa/"+path,{method:"POST",headers:{
    "x-velnox-gateway-token":issuerToken,"authorization":"Bearer "+enrollLogin.accessToken,
    "content-type":"application/json",
  },body:JSON.stringify(body)});
  const enroll=await issuerMfa("enroll",{});
  assert.equal(enroll.status,200);
  const enrolled=await enroll.json();
  const activate=await issuerMfa("activate",{code:hotpCode(enrolled.secret,totpStep(Date.now()))});
  assert.equal(activate.status,200);
  const challenge=await (await authSend(login,{email,password},"192.0.2.15")).json();
  assert.equal(challenge.mfaRequired,true);
  assert.equal(challenge.accessToken,undefined);
  const verify="/v1/auth/mfa/verify";
  const proof={challengeToken:challenge.challengeToken,code:enrolled.recoveryCodes[0]};
  const verified=await authSend(verify,proof);
  assert.equal(verified.status,200);
  const verifiedCreds=await verified.json();
  assert.equal(verifyAccessToken(verifiedCreds.accessToken,secret).mfa,true);
  assert.equal((await authSend(verify,proof)).status,401);
  assert.equal((await hit("/v1/buyer/account",{token:verifiedCreds.accessToken})).status,200);
  step="issuer-wide budget is shared between two private replicas";
  const secondary=await startIssuer();
  const direct=(host,path,body)=>fetch(host+path,{method:"POST",headers:{
    "content-type":"application/json","x-velnox-gateway-token":issuerToken,
  },body:JSON.stringify(body),signal:AbortSignal.timeout(7000)});
  // Fill eight of ten QA slots, then submit valid synthetic logins across two ports.
  await db.query("UPDATE auth_private.issuer_budget SET window_started_at=clock_timestamp(),used=8 WHERE scope='password'");
  const shared=await Promise.all([issuerOrigin,secondary,issuerOrigin,secondary].map(host=>direct(host,login,{email,password})));
  assert.deepEqual(shared.map(r=>r.status).sort(),[200,200,429,429]);
  assert.equal((await db.query("SELECT used FROM auth_private.issuer_budget WHERE scope='password'")).rows[0].used,10);
  const blockedAtWorker=await authSend(login,{email,password},"192.0.2.26");
  assert.equal(blockedAtWorker.status,429);
  assert.match(blockedAtWorker.headers.get("retry-after"),/^(?:[1-9]|[1-5][0-9]|60)$/);
  assert.equal(blockedAtWorker.headers.get("access-control-expose-headers"),"Retry-After");
  assert.equal(blockedAtWorker.headers.get("cache-control"),"private, no-store");
  const stillCanLogout=await authSend(logout,{refreshToken:verifiedCreds.refreshToken},"192.0.2.27");
  assert.equal(stillCanLogout.status,200);
  assert.equal((await hit("/v1/buyer/account",{token:verifiedCreds.accessToken})).status,401);

  step="expired budget restarts and contention fails closed";
  await db.query("UPDATE auth_private.issuer_budget SET window_started_at=clock_timestamp()-interval '61 seconds' WHERE scope='password'");
  assert.equal((await authSend(login,{email,password},"192.0.2.28")).status,200);
  assert.equal((await db.query("SELECT used FROM auth_private.issuer_budget WHERE scope='password'")).rows[0].used,1);
  await db.transaction(async client=>{
    await client.query("SELECT 1 FROM auth_private.issuer_budget WHERE scope='password' FOR UPDATE");
    assert.equal((await authSend(login,{email,password},"192.0.2.29")).status,503);
  });
  assert.equal((await db.query("SELECT used FROM auth_private.issuer_budget WHERE scope='password'")).rows[0].used,1);

  step="issuer budget grants do not permit raw table access";
  await db.query("CREATE ROLE velnox_issuer_rate_qa NOLOGIN NOINHERIT");
  await db.query("GRANT USAGE ON SCHEMA auth_private TO velnox_issuer_rate_qa");
  await assert.rejects(db.transaction(async c=>{
    await c.query("SET LOCAL ROLE velnox_issuer_rate_qa");
    await c.query("SELECT auth_private.take_issuer_slot('password',10)");
  }),{code:"42501"});
  await db.query("GRANT EXECUTE ON FUNCTION auth_private.take_issuer_slot(text,integer) TO velnox_issuer_rate_qa");
  for(const sql of ["SELECT * FROM auth_private.issuer_budget","UPDATE auth_private.issuer_budget SET used=0"]) {
    await assert.rejects(db.transaction(async c=>{
      await c.query("SET LOCAL ROLE velnox_issuer_rate_qa");
      await c.query(sql);
    }),{code:"42501"});
  }
  await db.transaction(async c=>{
    await c.query("SET LOCAL ROLE velnox_issuer_rate_qa");
    assert.equal((await c.query("SELECT auth_private.take_issuer_slot('password',10) AS retry")).rows[0].retry,0);
  });
  if(process.env.VELNOX_QA_BROWSER_PHOTOS==="1"){
    step="browser account photo quarantine with real local dependencies";
    await db.query("UPDATE auth_private.issuer_budget SET window_started_at=clock_timestamp()-interval '61 seconds'");
    const users=[];
    for(let i=0;i<2;i++){
      const account={email:"qa-photo-"+randomUUID()+"@example.invalid",password:"DisposableQA!"+randomUUID(),displayName:"Photo QA "+i};
      // The first account must be created by the browser, never by the harness.
      if(i===1){
        const registered=await authSend(register,{...account,consents:{termsVersion:"qa",privacyVersion:"qa"}},"192.0.2.101");
        assert.equal(registered.status,202);
      }
      users.push(account);
    }
    const {testPrivatePhotosInBrowser}=await import("./private-photos-browser-qa.mjs");
    await testPrivatePhotosInBrowser({worker:miniflare,webOrigin:origin,workerOrigin:api,users,png:photoPng});
    const signup=(await db.query(`SELECT consent_type, version FROM consents
      JOIN users ON users.id=consents.user_id WHERE users.email=$1 ORDER BY consent_type`,[users[0].email])).rows;
    assert.deepEqual(signup,[
      {consent_type:"privacy",version:"staging-2026-12-21"},
      {consent_type:"terms",version:"staging-2026-12-21"},
    ]);
    console.log("PASS browser signup stored the expected notice versions in disposable PostgreSQL");
  }
  console.log("PASS shared issuer quota across two loopback Nest replicas; 429/Retry-After, logout reserved budget and fail-closed DB contention");
  console.log("PASS Workerd auth bridge -> compiled Nest issuer -> local PostgreSQL: signup, login, exact Argon2id settings, no-cache/CORS, rate rejection, refresh, logout and MFA");
  console.log("PASS address create/edit/remove, default recovery, ownership, revision and mixed Nest/Worker 10-address cap");
  console.log("PASS profile styling writes matched the original API and denied cross-account/invalid/revoked writes");
  console.log("PASS Workerd -> scoped PostgreSQL: account and cart reads, writes, owner isolation, stock and money checks, mixed Nest/Worker cap race, revoked sessions");
} catch(error) {
  const loc=String(error?.stack??"").match(/check-buyer-edge-runtime\.mjs:(\d+:\d+)/)?.[1];
  console.error("Buyer Edge QA failed at "+step+" ("+(error?.name??"Error")+")"+(loc?" line "+loc:"")+
    (typeof error?.actual==="number"?" status/count="+error.actual:"")+" DB calls="+calls);
  process.exitCode=1;
} finally {
  await miniflare?.dispose().catch(()=>undefined);
  for(const {child} of issuerChildren)if(child.exitCode===null)child.kill("SIGTERM");
  await Promise.all(issuerChildren.map(({closed})=>closed));
  await db.onApplicationShutdown();
}
