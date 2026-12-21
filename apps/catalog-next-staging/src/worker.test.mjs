import assert from "node:assert/strict";
import test from "node:test";
import {createHandler} from "./worker.mjs";

const url="https://catalog.test",origin="https://shop.test";
const env={APP_ENV:"staging",CATALOG_BASE_URL:url,CATALOG_ORIGINS:origin,CATALOG_ROLE:"velnox_catalog_next_ro",
  CATALOG_DEMO_ASSETS:{get:async key=>key==="catalog/demo/bag.png"?{body:new Uint8Array([137,80,78,71])}:null}};
const row={id:"00000000-0000-4000-8000-000000005101",title:"Demo bag",category:"bags",price_satang:"45900",
  image_url:"https://old.invalid/bag.png",available:true};
const worker=createHandler(async()=>[row]);
test("staging gives only the new asset location and accepts the new shop origin",async()=>{
  const r=await worker(new Request(url+"/v1/catalog/products",{headers:{Origin:origin}}),env);
  assert.equal(r.status,200);
  assert.equal(r.headers.get("access-control-allow-origin"),origin);
  assert.equal(r.headers.get("x-robots-tag"),"noindex, nofollow");
  const {items}=await r.json();
  assert.equal(items[0].imageUrl,url+"/demo/bag.png");
  assert.equal(items[0].priceSatang,45900);
});
test("only known PNG media are available; arbitrary private media and writes are blocked",async()=>{
  const img=await worker(new Request(url+"/demo/bag.png"),env);
  assert.equal(img.status,200);assert.equal(img.headers.get("content-type"),"image/png");
  assert.deepEqual([...new Uint8Array(await img.arrayBuffer())],[137,80,78,71]);
  assert.equal((await worker(new Request(url+"/demo/private.png"),env)).status,404);
  assert.equal((await worker(new Request(url+"/v1/buyer/account"),env)).status,404);
  assert.equal((await worker(new Request(url+"/v1/catalog/products",{method:"POST"}),env)).status,405);
});
test("wrong origin/target denied without DB calls",async()=>{
  const mustNotRead=createHandler(()=>{assert.fail("unexpected database call");});
  assert.equal((await mustNotRead(new Request(url+"/v1/catalog/products",{headers:{Origin:"https://different.invalid"}}),env)).status,403);
  assert.equal((await mustNotRead(new Request(url+"/v1/catalog/products"),{...env,APP_ENV:"production"})).status,503);
});
