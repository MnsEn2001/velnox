import {test} from "node:test";
import assert from "node:assert/strict";
import {handler} from "./worker.mjs";
const run=handler(), shop="https://velnox-shop-staging.pages.dev", endpoint="https://api.example.test";
test("service binding forwards only read-only catalog; strips all credential headers",async()=>{
  const env={SHOP_ORIGIN:shop,CATALOG:{async fetch(req){
    assert.equal(req.url,"https://catalog.internal/v1/catalog/products?q=bag");
    assert.equal(req.headers.get("authorization"),null);
    assert.equal(req.headers.get("cookie"),null);
    return Response.json({items:[{id:"synthetic"}]},{headers:{"set-cookie":"ignored=fixture"}});
  }}};
  const r=await run(new Request(endpoint+"/v1/catalog/products?q=bag",{headers:{origin:shop,authorization:"Bearer synthetic",cookie:"synthetic=1"}}),env);
  assert.equal(r.status,200);assert.equal(r.headers.get("Access-Control-Allow-Origin"),shop);
  assert.equal(r.headers.get("set-cookie"),null);
  assert.equal((await r.json()).items.length,1);
});
test("denies unknown origins, writes, auth endpoints and unrelated query input",async()=>{
  const env={SHOP_ORIGIN:shop,CATALOG:{async fetch(){assert.fail("must not reach catalog")}}};
  const req=(path,method="GET",origin=shop)=>new Request(endpoint+path,{method,headers:{origin}});
  assert.equal((await run(req("/v1/catalog/products","GET","https://wrong.test"),env)).status,403);
  assert.equal((await run(req("/v1/auth/register","POST"),env)).status,404);
  assert.equal((await run(req("/v1/catalog/products","POST"),env)).status,405);
  assert.equal((await run(req("/v1/catalog/products?session=ignored"),env)).status,400);
});
test("allows credential-free GET preflight and fails closed on unexpected service responses",async()=>{
  const env={SHOP_ORIGIN:shop,CATALOG:{async fetch(){return new Response(null,{status:302})}}};
  const preflight=await run(new Request(endpoint+"/v1/catalog/products",{method:"OPTIONS",headers:{origin:shop,"access-control-request-method":"GET"}}),env);
  assert.equal(preflight.status,204);
  assert.equal((await run(new Request(endpoint+"/v1/catalog/products",{headers:{origin:shop}}),env)).status,503);
});
