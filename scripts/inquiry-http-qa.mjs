import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import {createRequire} from "node:module";
import {createServer} from "node:net";
import {setTimeout as sleep} from "node:timers/promises";
const require=createRequire(new URL("../services/api/package.json",import.meta.url));
const {Client}=require("pg");
const database=new URL(process.env.TEST_DATABASE_URL??"invalid:");
assert.equal(process.env.VELNOX_QA_DISPOSABLE_DB,"1");
assert.equal(database.protocol,"postgresql:");
assert.equal(database.hostname,"127.0.0.1");
assert.equal(database.username,"velnox_qa");
assert.equal(database.pathname,"/velnox_inquiries_qa");
assert.equal(database.search,"");

const token=randomBytes(32).toString("hex");
const jwt=randomBytes(32).toString("hex");
const db=new Client({connectionString:database.toString()});
const children=[];
async function origin(gate){
  const port=await new Promise(resolve=>{
    const s=createServer();s.listen(0,"127.0.0.1",()=>{const n=s.address().port;s.close(()=>resolve(n));});
  });
  const child=spawn(process.execPath,["services/api/dist/services/api/src/main.js"],{
    stdio:"ignore",env:{PATH:process.env.PATH,APP_ENV:"staging",API_LISTEN_LOOPBACK:"1",PORT:String(port),
      DATABASE_URL_POOLED:database.toString(),GATEWAY_SERVICE_TOKEN:token,JWT_SECRET:jwt,INQUIRIES_STAGING:gate?"1":"0"},
  });
  children.push({child,done:once(child,"exit")});
  const host="http://127.0.0.1:"+port;
  for(let i=0;i<100&&child.exitCode===null;i++){
    if(await fetch(host+"/v1/health/ready",{signal:AbortSignal.timeout(500)}).then(r=>r.ok,()=>false))return host;
    await sleep(75);
  }
  throw Error("QA Nest did not start");
}
const buyerPath="/v1/buyer/inquiries";
const sellerPath=id=>"/v1/seller/stores/"+id+"/inquiries";
const messagePath=(prefix,id)=>prefix+"/"+id+"/messages";
await db.connect();
try {
  const host=await origin(true);
  async function send(path,{auth,body,status=200,service=true,base=host}={}){
    const r=await fetch(base+path,{method:body===undefined?"GET":"POST",
      headers:{...(service?{"x-velnox-gateway-token":token}:{}),...(auth?{authorization:"Bearer "+auth}:{}),
        ...(body===undefined?{}:{"content-type":"application/json"})},
      body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
    assert.equal(r.status,status,`${path} expected ${status}, got ${r.status}`);
    if(path.includes("/inquiries")&&r.ok)assert.equal(r.headers.get("cache-control"),"private, no-store");
    return r.json();
  }
  async function person(){
    const email=randomUUID()+"@example.invalid",password="DisposableQa!"+randomUUID();
    await send("/v1/auth/register",{body:{email,password,displayName:"QA",
      consents:{termsVersion:"qa",privacyVersion:"qa"}},status:202});
    const session=await send("/v1/auth/login",{body:{email,password}});
    assert.equal(typeof session.accessToken,"string");
    const {rows:[row]}=await db.query("SELECT id FROM users WHERE email=$1",[email]);
    return {auth:session.accessToken,id:row.id};
  }
  const buyer=await person(), otherBuyer=await person(), seller=await person(), otherSeller=await person(), fulfillment=await person();
  const store=randomUUID(), otherStore=randomUUID(), product=randomUUID(),draft=randomUUID();
  await db.query("INSERT INTO stores (id, owner_id, name, status) VALUES ($1,$2,'Alpha QA','approved'),($3,$4,'Beta QA','approved')",[store,seller.id,otherStore,otherSeller.id]);
  await db.query("INSERT INTO store_members (store_id,user_id,role) VALUES ($1,$2,'seller_owner'),($3,$4,'seller_owner'),($1,$5,'seller_fulfillment_staff')",[store,seller.id,otherStore,otherSeller.id,fulfillment.id]);
  await db.query("INSERT INTO products (id,store_id,title,status) VALUES ($1,$2,'Mug QA','published'),($3,$2,'Draft QA','draft')",[product,store,draft]);
  const sellerRoute=sellerPath(store), buyerAuth={auth:buyer.auth};
  await send(buyerPath,{status:401});
  await send(buyerPath,{...buyerAuth,service:false,status:401});
  await send(buyerPath,{...buyerAuth,base:await origin(false),status:404});
  await send(buyerPath,{...buyerAuth,body:{productId:draft,text:"draft"},status:404});
  await send(buyerPath,{...buyerAuth,body:{productId:product,text:"  "},status:400});
  await send(buyerPath,{...buyerAuth,body:{productId:product,text:"a".repeat(1001)},status:400});
  await send(buyerPath,{...buyerAuth,body:{productId:product,text:"hi",sender:"seller"},status:400});
  const sent=await Promise.all(["มีของไหม","ขอรายละเอียด"].map(text=>send(buyerPath,{...buyerAuth,body:{productId:product,text},status:201})));
  const id=sent[0].thread.id;
  assert.equal(sent[1].thread.id,id);
  assert.equal(sent[0].message.sender,"buyer");
  assert.deepEqual(Object.keys(sent[0].thread).sort(),["id","productId","productTitle","updatedAt"]);
  assert.equal(sent[0].thread.productTitle,"Mug QA");
  const second=await send(buyerPath,{auth:otherBuyer.auth,body:{productId:product,text:"Buyer two"},status:201});
  assert.notEqual(id,second.thread.id);
  await send(buyerPath+"/"+id,{auth:otherBuyer.auth,status:404});
  await send(messagePath(buyerPath,id),{auth:otherBuyer.auth,body:{text:"Other buyer"},status:404});
  await send(sellerRoute,{auth:otherSeller.auth,status:404});
  await send(sellerRoute,{auth:fulfillment.auth,status:404});
  await send(sellerPath(otherStore)+"/"+id,{auth:otherSeller.auth,status:404});
  await send(messagePath(sellerPath(otherStore),id),{auth:otherSeller.auth,body:{text:"Other store"},status:404});
  const storeInbox=await send(sellerRoute,{auth:seller.auth});
  assert.deepEqual(new Set(storeInbox.items.map(t=>t.id)),new Set([id,second.thread.id]));
  assert.deepEqual((await send(buyerPath,buyerAuth)).items.map(t=>t.id),[id]);
  const answer=await send(messagePath(sellerRoute,id),{auth:seller.auth,body:{text:"มีครับ"},status:201});
  assert.equal(answer.message.sender,"seller");
  const read=await send(buyerPath+"/"+id,buyerAuth);
  assert.equal(read.messages.length,3);
  assert.equal(read.messages.at(-1).text,"มีครับ");
  const reply=await send(messagePath(buyerPath,id),{...buyerAuth,body:{text:"ขอบคุณ"},status:201});
  assert.equal(reply.message.sender,"buyer");
  await db.query("UPDATE store_members SET revoked_at=now() WHERE store_id=$1 AND user_id=$2",[store,seller.id]);
  await send(sellerRoute,{auth:seller.auth,status:404});
  await db.query("UPDATE stores SET status='suspended' WHERE id=$1",[store]);
  await send(messagePath(buyerPath,id),{...buyerAuth,body:{text:"Suspended store"},status:404});
  const {rows:[saved]}=await db.query("SELECT count(*)::int AS n FROM product_inquiry_messages WHERE inquiry_id=$1",[id]);
  assert.equal(saved.n,4);
  await db.query(`INSERT INTO product_inquiry_messages (id,inquiry_id,sender,body,created_at)
    SELECT gen_random_uuid(),$1,'buyer','cap fixture',clock_timestamp()+i*interval '1 second'
    FROM generate_series(1,101) i`,[id]);
  assert.equal((await send(buyerPath+"/"+id,buyerAuth)).messages.length,100);
  await db.query(`WITH created AS (
    INSERT INTO products (id,store_id,title,status)
    SELECT gen_random_uuid(),$1,'Cap fixture','published' FROM generate_series(1,51)
    RETURNING id,store_id
  ) INSERT INTO product_inquiries (id,buyer_id,product_id,store_id)
    SELECT gen_random_uuid(),$2,id,store_id FROM created`,[store,buyer.id]);
  assert.equal((await send(buyerPath,buyerAuth)).items.length,50);
  console.log("PASS compiled Nest + disposable PostgreSQL: staging gate, real login, create/reply/read, concurrent thread reuse, buyer/store isolation, active grants, no-store");
} finally {
  for(const {child} of children)if(child.exitCode===null)child.kill("SIGTERM");
  await Promise.all(children.map(x=>x.done));
  await db.end();
}
