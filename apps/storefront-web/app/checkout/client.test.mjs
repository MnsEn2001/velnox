import test from "node:test";
import assert from "node:assert/strict";
import { commerceOrigin,initialVariant,makeCheckoutClient,shipmentSelections } from "./client.mjs";
const A="90000000-0000-4000-8000-000000000001",B="90000000-0000-4000-8000-000000000002",Q="90000000-0000-4000-8000-000000000003";
test("rejects non-HTTPS, URL credentials, paths, and the read-only catalog origin",()=>{
  assert.equal(commerceOrigin("http://fixture.test"),null);
  assert.equal(commerceOrigin("https://secret:bad@fixture.test"),null);
  assert.equal(commerceOrigin("https://api.fixture.test/v1"),null);
  assert.equal(commerceOrigin("https://api.fixture.test","https://api.fixture.test/"),null);
  assert.equal(commerceOrigin("https://checkout.fixture.test","https://read.fixture.test"),"https://checkout.fixture.test");
});
test("does not trust prefilled price or untrusted variant URL",()=>{
  assert.equal(initialVariant("?variant="+A+"&price=1"),A);
  assert.equal(initialVariant("?variant=../../checkout"),null);
});
test("requires exactly one recognized option per shipment, with no implicit selection",()=>{
  const q={shipments:[{storeId:A,offers:[{offerId:"option-a"}]},{storeId:B,offers:[{offerId:"option-b"}]}]};
  assert.equal(shipmentSelections(q,{}),null);
  assert.equal(shipmentSelections(q,{[A]:"option-a",[B]:"option-a"}),null);
  assert.deepEqual(shipmentSelections(q,{[A]:"option-a",[B]:"option-b"}),[{storeId:A,offerId:"option-a"},{storeId:B,offerId:"option-b"}]);
});
test("requests only IDs and choice from commerce API, not price or catalog credentials",async()=>{
  const calls=[];
  const client=makeCheckoutClient("https://write.fixture.test","https://read.fixture.test",async(url,init)=>{
    calls.push({url,body:JSON.parse(init.body),headers:init.headers,redirect:init.redirect});
    return Response.json({payableSatang:51400});
  });
  await client.select("synthetic-session",Q,[{storeId:A,offerId:"option-a"}]);
  assert.deepEqual(calls,[{
    url:"https://write.fixture.test/v1/checkout/quotes/"+Q+"/selection",
    body:{selections:[{storeId:A,offerId:"option-a"}]},
    headers:{Accept:"application/json","Content-Type":"application/json",Authorization:"Bearer synthetic-session"}, redirect:"error"
  }]);
});
test("same quote replays the same staging-order idempotency key without any payment fields",async()=>{
  const calls=[];
  const client=makeCheckoutClient("https://write.fixture.test","https://read.fixture.test",async(url,init)=>{
    calls.push({url,body:JSON.parse(init.body)});
    return Response.json({status:"unpaid_staging"});
  });
  await client.order("synthetic",Q);await client.order("synthetic",Q);
  assert.deepEqual(calls,[
    {url:"https://write.fixture.test/v1/checkout/staging-orders",body:{quoteId:Q,idempotencyKey:Q}},
    {url:"https://write.fixture.test/v1/checkout/staging-orders",body:{quoteId:Q,idempotencyKey:Q}}
  ]);
});
