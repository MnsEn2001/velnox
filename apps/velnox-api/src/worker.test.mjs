import assert from "node:assert/strict";
import test from "node:test";
import {createVelnoxApi} from "./worker.mjs";

const url="https://api.example.invalid",shop="https://velshop.pages.dev";
const row={id:"00000000-0000-4000-8000-000000005101",title:"QA bag",category:"fashion",price_satang:"45900",available:true};
const paths=[];
const env={APP_ENV:"staging",CATALOG_ROLE:"velnox_catalog_main_ro",CATALOG_BASE_URL:url,CATALOG_ORIGINS:shop,
  CATALOG_DEMO_ASSETS:{get:async k=>{paths.push(k);return {body:new Uint8Array([137,80,78,71])};}}};
const req=(path,init)=>new Request(url+path,init);

test("canonical Worker health and public allowlisted catalog backed by its R2 fixture path",async()=>{
  const run=createVelnoxApi(async()=>[row]);
  assert.deepEqual(await (await run(req("/health"),env)).json(),{status:"ok",service:"velnox-api",mode:"catalog-only"});
  const catalog=await run(req("/v1/catalog/products",{headers:{origin:shop}}),env);
  assert.equal(catalog.status,200);
  assert.equal(catalog.headers.get("access-control-allow-origin"),shop);
  const {items}=await catalog.json();
  assert.equal(items[0].imageUrl,url+"/demo/bag.png");
  assert.equal((await run(req("/demo/bag.png"),env)).status,200);
  assert.deepEqual(paths,["catalog/fixtures/bag.png"]);
});
test("does not expose general R2, nonfixture rows, account paths or write routes",async()=>{
  const run=createVelnoxApi(async()=>[{...row,id:"10000000-0000-4000-8000-000000005101"}]);
  assert.equal((await run(req("/v1/catalog/products"),env)).status,503);
  assert.equal((await run(req("/demo/buyer.png"),env)).status,404);
  assert.equal((await run(req("/v1/buyer/account"),env)).status,404);
  assert.equal((await run(req("/v1/catalog/products",{method:"POST"}),env)).status,405);
  assert.equal((await run(req("/v1/catalog/products",{headers:{origin:"https://velseller.pages.dev"}}),env)).status,403);
  assert.equal((await run(req("/health"),{...env,CATALOG_ROLE:"velnox_catalog_next_ro"})).status,503);
});
