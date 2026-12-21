import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";

export async function runStagingOrderHttpQa({hit,json,buyerAuth,otherAuth,variantId,storeId}) {
  const cart = "/v1/cart/items/"+variantId;
  const staging = "/v1/checkout/staging-orders";
  const quotes = "/v1/checkout/quotes";
  await hit("PUT",cart,200,{...buyerAuth,body:{quantity:1}});
  const {quoteId}=await json("POST",quotes,201,{...buyerAuth,body:{postalCode:"10110"}});
  const selection = {selections:[{storeId,offerId:"qa-ground"}]};
  const select = quotes+"/"+quoteId+"/selection";
  await hit("PUT",select,200,{...buyerAuth,body:selection});
  const body={quoteId,idempotencyKey:randomUUID()};
  await hit("POST",staging,401,{body});
  await hit("POST",staging,404,{...otherAuth,body});
  const res=await hit("POST",staging,201,{...buyerAuth,body});
  assert.equal(res.headers.get("cache-control"),"private, no-store");
  const order=await res.json();
  assert.equal(order.status,"unpaid_staging");
  assert.equal(order.shippingSatang,1525);
  assert.equal(order.payableSatang,51400);
  assert.deepEqual(await json("POST",staging,201,{...buyerAuth,body}),order);
  const route=staging+"/"+order.orderId;
  await hit("GET",route,404,otherAuth);
  await hit("DELETE",route,404,otherAuth);
  await hit("PUT",select,409,{...buyerAuth,body:selection});
  assert.equal((await json("GET",route,200,buyerAuth)).status,"unpaid_staging");
  assert.equal((await json("DELETE",route,200,buyerAuth)).status,"cancelled");
  assert.equal((await json("POST",staging,201,{...buyerAuth,body})).status,"cancelled");
  await hit("DELETE",cart,200,buyerAuth);
}
