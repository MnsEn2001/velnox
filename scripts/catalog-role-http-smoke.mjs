// End-to-end catalog role acceptance. Synthetic accounts in a disposable loopback DB only.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import pg from "../services/api/node_modules/pg/lib/index.js";
import { hotpCode, totpStep } from "../services/api/src/auth/totp.ts";
import { createHandler } from "../services/gateway/src/index.ts";

let pgUrl;
try { pgUrl = new URL(process.env.TEST_DATABASE_URL || ""); } catch {}
if (process.env.VELNOX_QA_DISPOSABLE_DB !== "1" || !pgUrl || pgUrl.hostname !== "127.0.0.1" ||
    !["postgres:","postgresql:"].includes(pgUrl.protocol) || !pgUrl.pathname.slice(1)) {
  console.error("Role HTTP smoke requires opt-in and an isolated numeric loopback PostgreSQL URL.");
  process.exit(2);
}
const inquiryBrowserQA = process.env.VELNOX_QA_INQUIRY_BROWSER === "1";
const roleBrowserQA=process.env.VELNOX_QA_BROWSER==="1";
const roleInquiryQA=inquiryBrowserQA&&roleBrowserQA;
const orderBrowserQA = process.env.VELNOX_QA_ORDER_BROWSER === "1";
const checkoutBrowserQA = process.env.VELNOX_QA_CHECKOUT_BROWSER === "1" || orderBrowserQA;
const orderQa = process.env.VELNOX_QA_STAGING_ORDER === "1" || orderBrowserQA;
const checkoutQa = process.env.VELNOX_QA_CHECKOUT === "1" || orderQa || checkoutBrowserQA;
const checkoutRates = JSON.stringify([{offerId:"qa-ground", carrierName:"QA Carrier", serviceName:"Ground", priceSatang:1525, postalPrefix:"10"},
  {offerId:"qa-express",carrierName:"QA Express Carrier",serviceName:"Express",priceSatang:2576,postalPrefix:"10"}]);
const cases = [];
function passed(label) { cases.push(label); console.log("PASS " + label); }
async function listener(server) {
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  return server.address().port;
}
const lease = createServer();
const nestPort = await listener(lease);
await new Promise(resolve=>lease.close(resolve));
const origin = "http://127.0.0.1:" + nestPort;
const referrer = "https://velnox-role-qa.invalid";
const token = randomUUID();
const nest = spawn(process.execPath, ["services/api/dist/services/api/src/main.js"], {
  stdio:"ignore",
  // Do not inherit non-test DB settings or provider credentials.
  env:{PATH:process.env.PATH, INQUIRIES_STAGING:inquiryBrowserQA&&(orderBrowserQA||roleInquiryQA)?"1":undefined, APP_ENV:(checkoutQa||roleBrowserQA) ? "staging" : "development", CHECKOUT_STAGING_SHIPPING_OFFERS:(checkoutQa||roleBrowserQA) ? checkoutRates : undefined, CHECKOUT_STAGING_ORDERS:(orderQa||roleBrowserQA) ? "1" : undefined, DATABASE_URL_POOLED:pgUrl.toString(),
    PORT:String(nestPort), GATEWAY_SERVICE_TOKEN:token, JWT_SECRET:randomBytes(32).toString("hex"),
    MFA_ENCRYPTION_KEY:randomBytes(32).toString("hex")},
});
const closed = once(nest,"exit").catch(()=>null);
const db = new pg.Client({connectionString:pgUrl.toString(),connectionTimeoutMillis:5000});
let proxy;
try {
  let ready = false;
  for(let i=0;i<40 && nest.exitCode===null;i++) {
    try { ready=(await fetch(origin+"/v1/health/ready",{signal:AbortSignal.timeout(700)})).ok; } catch {}
    if(ready) break;
    await sleep(200);
  }
  assert.equal(ready,true,"compiled Nest health");
  await db.connect();
  assert.equal((await db.query("SELECT to_regclass('public.schema_migrations') IS NOT NULL AS migrated")).rows[0]?.migrated,true);
  const gateway=createHandler({APP_ENV:"development",ORIGIN_URL:origin,GATEWAY_SERVICE_TOKEN:token,ALLOWED_ORIGINS:referrer});
  proxy=createServer(async(req,res)=>{
    try {
      const chunks=[];
      for await(const chunk of req) chunks.push(chunk);
      const body=chunks.length ? Buffer.concat(chunks) : undefined;
      const request=new Request("http://127.0.0.1"+req.url,{method:req.method,headers:req.headers,body});
      const response=await gateway(request);
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {res.writeHead(500).end();}
  });
  const gatewayUrl="http://127.0.0.1:"+await listener(proxy);
  async function hit(method,path,expected,{body,access,headers:extra}={}) {
    const headers={accept:"application/json",origin:referrer,...extra};
    if(body!==undefined)headers["content-type"]="application/json";
    if(access)headers.authorization="Bearer "+access;
    const response=await fetch(gatewayUrl+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
    assert.equal(response.status,expected,method+" "+path.split("?")[0]);
    return response;
  }
  async function json(method,path,expected,opts) {
    return (await hit(method,path,expected,opts)).json();
  }
  const signup="/v1/auth/register",login="/v1/auth/login",logout="/v1/auth/logout";
  const storeBase="/v1/seller/stores",catalog="/v1/catalog/products",company="/v1/admin/catalog";
  const password=()=> "Strong-Test-9!" + randomBytes(18).toString("hex");
  async function newAccount(prefix) {
    const email=prefix+"-"+randomUUID()+"@example.invalid", pass=password();
    await hit("POST",signup,202,{body:{email,password:pass,displayName:"QA "+prefix,consents:{termsVersion:"2026-01",privacyVersion:"2026-01"}}});
    const result=await db.query("SELECT id FROM users WHERE email=$1",[email]);
    const {id} = result.rows[0] ?? {};
    assert.equal(typeof id,"string","synthetic user was created");
    const credentials={email,password:pass};
    const session=await json("POST",login,200,{body:credentials});
    assert.equal(typeof session.accessToken,"string","login issued access token");
    return {id,credentials,session};
  }
  const anonymous=await hit("GET",catalog,200);
  assert.equal(anonymous.headers.get("access-control-allow-origin"),referrer);
  assert.equal(anonymous.headers.get("cache-control"),"no-store");
  assert.equal((await fetch(origin+catalog)).status,401);
  await hit("GET",company+"/review",401);
  await hit("OPTIONS",catalog,403,{headers:{origin:"https://denied.invalid"}});
  passed("public catalog, protected Nest origin and distinct CORS policy");

  const seller=await newAccount("seller"), other=await newAccount("other-seller"), buyer=await newAccount("buyer"), moderator=await newAccount("moderator");
  const sellerAuth={access:seller.session.accessToken}, otherAuth={access:other.session.accessToken}, buyerAuth={access:buyer.session.accessToken};
  if(process.env.VELNOX_QA_BUYER_ACCOUNT==="1") {
    const base="/v1/buyer/account", profile={displayName:"ผู้ซื้อทดสอบ",avatarStyle:"leaf",coverStyle:"forest"};
    const address={label:"บ้านทดสอบ",recipient:"ผู้รับทดสอบ",line:"เลขที่ 1",district:"บางรัก",province:"กรุงเทพมหานคร",postalCode:"10500",isDefault:false};
    await hit("GET",base,401);
    const privateProfile=await hit("GET",base,200,buyerAuth);
    assert.equal(privateProfile.headers.get("cache-control"),"private, no-store");
    await hit("PUT",base+"/profile",400,{...buyerAuth,body:{...profile,role:"admin"}});
    const savedProfile=await json("PUT",base+"/profile",200,{...buyerAuth,body:profile});
    assert.equal(savedProfile.profile.displayName,profile.displayName);
    assert.equal(savedProfile.profile.coverStyle,"forest");
    const first=await json("POST",base+"/addresses",201,{...buyerAuth,body:address});
    assert.equal(first.addresses[0].isDefault,true);
    const addressPath=base+"/addresses/"+first.addresses[0].id;
    await hit("PUT",addressPath,404,{...otherAuth,body:address});
    await hit("DELETE",addressPath,404,otherAuth);
    const unrelated=await json("GET",base,200,otherAuth);
    assert.equal(unrelated.addresses.length,0);
    await hit("POST",base+"/addresses",400,{...buyerAuth,body:{...address,buyerId:other.id}});
    const replacements=await Promise.all(["ที่ทำงาน","จุดรับ"].map(label=>
      hit("POST",base+"/addresses",201,{...buyerAuth,body:{...address,label,isDefault:true}}),
    ));
    assert.equal(replacements.length,2);
    const book=await json("GET",base,200,buyerAuth);
    assert.equal(book.addresses.length,3);assert.equal(book.addresses.filter(x=>x.isDefault).length,1);
    const after=await json("DELETE",base+"/addresses/"+book.addresses[0].id,200,buyerAuth);
    assert.equal(after.addresses.length,2);assert.equal(after.addresses.filter(x=>x.isDefault).length,1);
    passed("buyer profile + address book persisted, no cross-buyer access, single default under contention");
  }
  const ownStore=await json("POST",storeBase,201,{...sellerAuth,body:{name:"QA VelSeller"}});
  const otherStore=await json("POST",storeBase,201,{...otherAuth,body:{name:"QA Other Shop"}});
  const application=await json("POST",storeBase,201,{...sellerAuth,body:{name:"QA Store Edit"}});
  const applicationPath=storeBase+"/"+application.id;
  const changes={name:"QA Store Edited",description:"Updated under the same owner"};
  await hit("PATCH",applicationPath,401,{body:changes});
  await hit("PATCH",applicationPath,403,{...otherAuth,body:changes});
  await hit("PATCH",applicationPath,400,{...sellerAuth,body:{name:"  "}});
  const edited=await json("PATCH",applicationPath,200,{...sellerAuth,body:changes});
  assert.equal(edited.name,changes.name);
  assert.equal(edited.status,"draft");
  assert.equal((await json("POST",applicationPath+"/submit",200,sellerAuth)).status,"pending");
  await hit("PATCH",applicationPath,409,{...sellerAuth,body:{name:"Do not change after submission"}});
  const storeReview="/v1/admin/stores/review";
  await hit("GET",storeReview,401);
  await hit("GET",storeReview,403,sellerAuth);
  passed("store drafts editable by the owner only; pending applications locked to prevent edits during review");
  // Explicit fixtures: the seller/admin catalog flow begins with pre-approved stores and a granted moderator.
  // Auth, session propagation, MFA enrollment/activation/verification and all product states use real HTTP.
  await db.query("UPDATE stores SET status='approved' WHERE id=ANY($1::uuid[])", [[ownStore.id,otherStore.id]]);
  await db.query("INSERT INTO user_roles(user_id,role) VALUES ($1,'moderator')",[moderator.id]);
  const sellerCatalog=storeBase+"/"+ownStore.id+"/products";
  const otherCatalog=storeBase+"/"+otherStore.id+"/products";
  const title="ทดสอบซื้อจริง "+randomUUID();
  const draftInput={title,description:"QA draft",category:"home",variants:[{sku:"QA-MAIN",priceSatang:49925,stock:0}]};
  await hit("POST",sellerCatalog,401,{body:draftInput});
  await hit("POST",sellerCatalog,403,{...buyerAuth,body:draftInput});
  await hit("POST",sellerCatalog,403,{...otherAuth,body:draftInput});
  const draft=await json("POST",sellerCatalog,201,{...sellerAuth,body:draftInput});
  assert.equal(draft.status,"draft");
  const draftRoute=sellerCatalog+"/"+draft.id;
  const publicProduct=catalog+"/"+draft.id;
  const publicSearch=catalog+"?q="+encodeURIComponent(title);
  const projection=async ()=>(await db.query(
    "SELECT title,price_satang,available,variants FROM public.velnox_public_catalog WHERE id=$1::uuid",[draft.id],
  )).rows;
  const variantRoute=draftRoute+"/variants/"+draft.variants[0].id;
  assert.deepEqual(await projection(),[],"draft must not reach the Worker DB view");
  assert.deepEqual((await json("GET",publicSearch,200)).items,[]);
  await hit("GET",publicProduct,404);
  const privateList=await json("GET",sellerCatalog,200,sellerAuth);
  assert.equal(privateList.items.some(product=>product.id===draft.id),true);
  await hit("GET",draftRoute,403,otherAuth);
  await hit("GET",otherCatalog+"/"+draft.id,404,otherAuth);
  await hit("PATCH",otherCatalog+"/"+draft.id,404,{...otherAuth,body:{title:"cross-tenant write must fail"}});
  await hit("PATCH",draftRoute+"/variants/"+draft.variants[0].id,400,{...sellerAuth,body:{priceSatang:1.5,stock:2}});
  const qaStock=await json("PATCH",variantRoute,200,{...sellerAuth,body:{priceSatang:49925,stock:8}});
  assert.equal(qaStock.stock,8);
  assert.equal(qaStock.priceSatang,49925);
  await hit("PATCH",variantRoute,403,{...otherAuth,body:{priceSatang:49925,stock:0}});
  const updated=await json("PATCH",draftRoute,200,{...sellerAuth,body:{description:"QA ready"}});
  assert.equal(updated.description,"QA ready");
  assert.equal((await json("POST",draftRoute+"/submit",200,sellerAuth)).status,"review");
  await hit("POST",draftRoute+"/submit",409,sellerAuth);
  await hit("PATCH",draftRoute,409,{...sellerAuth,body:{title:"editing during moderation must fail"}});
  await hit("GET",publicProduct,404,buyerAuth);
  await hit("PATCH",variantRoute,409,{...sellerAuth,body:{priceSatang:49925,stock:0}});
  assert.deepEqual(await projection(),[],"review must not reach the Worker DB view");
  assert.deepEqual((await json("GET",publicSearch,200)).items,[]);
  passed("seller draft/stock update/submit; buyer cannot see private draft/review; wrong-tenant reads/writes blocked");

  const moderatorInitial={access:moderator.session.accessToken};
  await hit("GET",company+"/review",403,sellerAuth);
  await hit("GET",company+"/review",403,buyerAuth);
  await hit("GET",company+"/review",403,moderatorInitial);
  const enrollment=await json("POST","/v1/auth/mfa/enroll",200,moderatorInitial);
  assert.equal(typeof enrollment.secret,"string","real enrollment secret");
  assert.equal(typeof enrollment.recoveryCodes?.[0],"string","real recovery credential");
  const activationCode=hotpCode(enrollment.secret,totpStep(Date.now()));
  await hit("POST","/v1/auth/mfa/activate",200,{...moderatorInitial,body:{code:activationCode}});
  const challenge=await json("POST",login,200,{body:moderator.credentials});
  assert.equal(challenge.mfaRequired,true);
  assert.equal(challenge.accessToken,undefined,"challenge must not mint an access token");
  const activeModerator=await json("POST","/v1/auth/mfa/verify",200,{body:{challengeToken:challenge.challengeToken,code:enrollment.recoveryCodes[0]}});
  assert.equal(typeof activeModerator.accessToken,"string");
  await hit("POST","/v1/auth/mfa/verify",401,{body:{challengeToken:challenge.challengeToken,code:enrollment.recoveryCodes[0]}});
  const modAuth={access:activeModerator.accessToken};
  const queued=await json("GET",company+"/review",200,modAuth);
  assert.equal(queued.items.some(product=>product.id===draft.id),true);
  const moderation=company+"/products/"+draft.id+"/review";
  const detail=await json("GET",moderation,200,modAuth);
  assert.equal(detail.variants[0].priceSatang,49925);
  assert.equal(detail.variants[0].stock,8);
  await hit("POST",moderation,403,{...buyerAuth,body:{action:"approve",reason:"Synthetic user cannot publish"}});
  await hit("POST",moderation,403,{...moderatorInitial,body:{action:"approve",reason:"Unverified session cannot publish"}});
  const publication=await json("POST",moderation,200,{...modAuth,body:{action:"approve",reason:"QA verified publication review"}});
  assert.equal(publication.status,"published");
  await hit("POST",moderation,409,{...modAuth,body:{action:"approve",reason:"Duplicate review must fail"}});
  passed("real moderator login + MFA; buyer and non-MFA publication denied; publication cannot repeat");

  const product=await json("GET",publicProduct,200,buyerAuth);
  assert.equal(product.title,title);
  assert.equal(product.priceSatang,49925);
  assert.equal(product.available,true);
  const [published]=await projection();
  assert.equal(published.title,title);
  assert.equal(published.price_satang,"49925");
  assert.equal(published.available,true);
  assert.deepEqual(published.variants,[{id:draft.variants[0].id,sku:"QA-MAIN",priceSatang:"49925",available:true}]);
  assert.equal(Object.hasOwn(product.variants[0],"stock"),false);
  if (checkoutQa) {
    const {runCatalogCheckoutHttpQa} = await import("./catalog-checkout-http-qa.mjs");
    await runCatalogCheckoutHttpQa({hit,json,buyerAuth,otherAuth,variantId:product.variants[0].id,storeId:ownStore.id,priceSatang:49925});
    passed("authenticated quote, configured buyer carrier selection, stale cart and second-buyer isolation");
  }
  if (orderQa) {
    const {runStagingOrderHttpQa} = await import("./catalog-staging-order-http-qa.mjs");
    await runStagingOrderHttpQa({hit,json,buyerAuth,otherAuth,variantId:product.variants[0].id,storeId:ownStore.id});
    passed("checkout quote to real unpaid test order; idempotency, immutable carrier, ownership and cancellation");
  }
  if (checkoutBrowserQA) {
    const {runCheckoutBrowser}=await import("./catalog-checkout-browser-qa.mjs");
    const browserBuyer = await newAccount("browser-buyer");
    if(process.env.VELNOX_QA_BUYER_ACCOUNT==="1") {
      const data=await json("POST","/v1/buyer/account/addresses",201,{access:browserBuyer.session.accessToken,
        body:{label:"ปลายทาง QA",recipient:"ผู้รับสังเคราะห์",line:"99 TEST",district:"บางรัก",
          province:"กรุงเทพมหานคร",postalCode:"10500",isDefault:true},
      });
      browserBuyer.addressId=data.addresses[0].id;
    }
    const variantId=product.variants[0].id;
    let second=null;
    if(orderBrowserQA) {
      const secondary=await json("POST",otherCatalog,201,{...otherAuth,body:{title:"สินค้าร้านที่สอง QA",description:"QA only",
        category:"home",variants:[{sku:"QA-SECOND",priceSatang:29978,stock:6}]}});
      await hit("POST",otherCatalog+"/"+secondary.id+"/submit",200,otherAuth);
      await hit("POST",company+"/products/"+secondary.id+"/review",200,{...modAuth,body:{action:"approve",reason:"QA second seller order"}});
      second={variantId:secondary.variants[0].id,title:secondary.title,storeId:otherStore.id,storeName:"QA Other Shop"};
      // Real account/cart endpoints prepare the second seller line; browser adds the first from its product link.
      await hit("PUT","/v1/cart/items/"+second.variantId,200,{access:browserBuyer.session.accessToken,body:{quantity:1}});
    }
    const variantIds=[variantId,...(second?[second.variantId]:[])];
    const before=(await db.query("SELECT id,stock,reserved FROM variants WHERE id=ANY($1::uuid[]) ORDER BY id",[variantIds])).rows;
    assert.equal(before.length,variantIds.length);
    assert(before.every(v=>v.reserved===0),"test variant reservation baseline");
    await runCheckoutBrowser({origin,token,buyer:browserBuyer,variantId,title,orderEnabled:orderBrowserQA,
      primary:{storeId:ownStore.id,storeName:"QA VelSeller"},second,
      inquiry:inquiryBrowserQA&&orderBrowserQA?{ productId:product.id, reply:async(threadId,text)=>{
        const base="/v1/seller/stores/"+ownStore.id+"/inquiries";
        const detail=await json("GET",base+"/"+threadId,200,sellerAuth);
        assert.equal(detail.messages[0]?.sender,"buyer");
        await hit("POST",base+"/"+threadId+"/messages",201,{...sellerAuth,body:{text}});
      }}:null,
      assertNoOrders:async()=>{
        const {rows}=await db.query("SELECT count(*)::int AS count FROM orders WHERE buyer_id=$1",[browserBuyer.id]);
        assert.equal(rows[0]?.count,0,"checkout quote must not create an order");
      },
      assertOrder:async (orderId,status)=>{
        const group=await db.query("SELECT status,snapshot FROM staging_order_groups WHERE id=$1 AND buyer_id=$2",[orderId,browserBuyer.id]);
        assert.equal(group.rows[0]?.status,status,"persisted order status");
        const orders=(await db.query("SELECT store_id,status,total_satang FROM orders WHERE buyer_id=$1 AND staging_group_id=$2",[browserBuyer.id,orderId])).rows;
        assert.equal(orders.length,variantIds.length,"one persisted suborder per store");
        assert.deepEqual(orders.map(o=>o.store_id).sort(),[ownStore.id,...(second?[second.storeId]:[])].sort());
        assert(orders.every(o=>o.status===status));
        const snapshot=group.rows[0].snapshot;
        assert.equal(orders.reduce((sum,o)=>sum+Number(o.total_satang),0),snapshot.payableSatang,"store allocations must match quoted payable");
        assert.equal(snapshot.suborders.reduce((sum,o)=>sum+o.roundingDiscountSatang,0),snapshot.platformRoundingDiscountSatang);
        assert.deepEqual(snapshot.suborders.map(o=>[o.storeId,o.offer.offerId]).sort(),[
          [ownStore.id,"qa-express"],...(second?[[second.storeId,"qa-ground"]]:[]),
        ].sort(),"per-store chosen carriers are stored on the unpaid order");
        const variants=(await db.query("SELECT id,stock,reserved FROM variants WHERE id=ANY($1::uuid[]) ORDER BY id",[variantIds])).rows;
        assert.deepEqual(variants,before.map(v=>({...v,reserved:status==="unpaid_staging"?1:0})),
          "reservations on both stores held / released; stock totals unchanged");
      },
    });
  }
  const listing=await json("GET",catalog+"?q="+encodeURIComponent(title),200);
  assert.equal(listing.items.length,1);
  assert.equal(listing.items[0].id,draft.id);
  const approvals=await db.query(`
    SELECT (SELECT count(*)::int FROM audit_log WHERE resource_id=$1::text AND action='admin.product_approved') AS audit,
           (SELECT count(*)::int FROM outbox WHERE aggregate_id=$1::text::uuid AND type='admin.product_approved') AS outbox
  `,[draft.id]);
  assert.deepEqual(approvals.rows[0],{audit:1,outbox:1});
  await hit("POST",logout,200,{body:{refreshToken:activeModerator.refreshToken}});
  await hit("GET",company+"/review",401,modAuth);
  await hit("POST",logout,200,{body:{refreshToken:seller.session.refreshToken}});
  await hit("GET",sellerCatalog,401,sellerAuth);
  passed("approved catalog visible to guest and buyer; audit/outbox committed once; revoked sessions blocked");
  if (process.env.VELNOX_QA_BROWSER === "1") {
    // Use the same enrolled moderator, but explicitly grant the separate store-approval role for this journey.
    await db.query("INSERT INTO user_roles(user_id,role) VALUES ($1,'superadmin')",[moderator.id]);
    const { runRoleBrowser } = await import("./catalog-role-browser-qa.mjs");
    await runRoleBrowser({
      origin, token, seller, moderator, recoveryCode:enrollment.recoveryCodes[1],
      orderScenario: {
        otherOwnedStoreId:ownStore.id,
        create:async(title, storeId)=>{
          const {items}=await json("GET",catalog+"?q="+encodeURIComponent(title),200);
          assert.equal(items.length,1);
          const item=await json("GET",catalog+"/"+items[0].id,200);
          const latest="/v1/seller/stores/"+storeId+"/staging-orders";
          await hit("GET",latest,401);
          await hit("GET",latest,403,otherAuth);
          await hit("PUT","/v1/cart/items/"+item.variants[0].id,200,{...buyerAuth,body:{quantity:1}});
          const {quoteId}=await json("POST","/v1/checkout/quotes",201,{...buyerAuth,body:{postalCode:"10110"}});
          await hit("PUT","/v1/checkout/quotes/"+quoteId+"/selection",200,{...buyerAuth,body:{selections:[{storeId,offerId:"qa-express"}]}});
          const order=await json("POST","/v1/checkout/staging-orders",201,{...buyerAuth,body:{quoteId,idempotencyKey:randomUUID()}});
          assert.equal(order.status,"unpaid_staging");
          return {id:order.suborders.find(o=>o.storeId===storeId).id,cancel:()=>hit("DELETE","/v1/checkout/staging-orders/"+order.orderId,200,buyerAuth)};
        },
      },
      inquiry:roleInquiryQA?{
        start:async(title,text)=>{
          const {items}=await json("GET",catalog+"?q="+encodeURIComponent(title),200);
          assert.equal(items.length,1);
          return (await json("POST","/v1/buyer/inquiries",201,{...buyerAuth,body:{productId:items[0].id,text}})).thread.id;
        },
        assertReply:async(threadId,expected)=>{
          const {messages}=await json("GET","/v1/buyer/inquiries/"+threadId,200,buyerAuth);
          assert.equal(messages.at(-1)?.sender,"seller");
          assert.equal(messages.at(-1)?.text,expected);
        },
      }:null,
      assertPublic:async (title,visible)=>{
        const response=await json("GET",catalog+"?q="+encodeURIComponent(title),200);
        assert.equal(response.items.length,visible?1:0);
        if (visible) assert.equal(response.items[0].priceSatang,24350);
      },
    });
  }
  console.log("Catalog role HTTP smoke: "+cases.length+" scenario groups passed.");
} catch(error) {
  // Keep synthetic secrets out of every diagnostic, even if a crypto/auth assertion fails.
  const failure=String(error?.message ?? "").match(/^(GET|POST|PATCH|PUT|DELETE|OPTIONS) \/[-A-Za-z0-9/_]+/);
  console.error("Catalog role HTTP smoke failed after "+cases.length+" groups"+(failure?" at "+failure[0]:String(error?.message ?? "").startsWith("role browser failed")?" ("+error.message+")":String(error?.message ?? "").startsWith("checkout browser failed: ")?" ("+error.message+")":"")+".");
  process.exitCode=1;
} finally {
  proxy?.close();
  await db.end().catch(()=>undefined);
  nest.kill("SIGTERM");
  await Promise.race([closed,sleep(1000)]);
}
