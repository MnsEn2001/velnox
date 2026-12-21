import assert from "node:assert/strict";

// Call using genuine buyer sessions and an approved test product, through the
// loopback gateway. The caller owns and configures the disposable DB.
export async function runCatalogCheckoutHttpQa({hit,json,buyerAuth,otherAuth,variantId,storeId,priceSatang}) {
  const cart = "/v1/cart/items/"+variantId;
  const quotes = "/v1/checkout/quotes";
  const body = {postalCode:"10110"};
  await hit("POST",quotes,401,{body});
  await hit("PUT",cart,200,{...buyerAuth,body:{quantity:1}});
  await hit("POST",quotes,400,{...buyerAuth,body:{...body,priceSatang:0}});
  const response = await hit("POST",quotes,201,{...buyerAuth,body});
  assert.equal(response.headers.get("cache-control"),"private, no-store");
  const quote = await response.json();
  assert.equal(quote.status,"open");
  assert.equal(quote.subtotalSatang,priceSatang);
  assert.equal(quote.shipments[0].storeId,storeId);
  const route = quotes+"/"+quote.quoteId;
  await hit("GET",route,404,otherAuth);
  await hit("PUT",route+"/selection",404,{...otherAuth,body:{selections:[{storeId,offerId:"qa-ground"}]}});
  await hit("PUT",route+"/selection",400,{...buyerAuth,body:{selections:[{storeId,offerId:"invented"}]}});
  const choice = {selections:[{storeId,offerId:"qa-ground"}]};
  const selected = await json("PUT",route+"/selection",200,{...buyerAuth,body:choice});
  assert.equal(selected.status,"selected");
  assert.equal(selected.shippingSatang,1525);
  assert.equal(selected.payableSatang,Math.floor((priceSatang+1525)/100)*100);
  assert.deepEqual(await json("GET",route,200,buyerAuth),selected);
  await hit("PUT",cart,200,{...buyerAuth,body:{quantity:2}});
  await hit("PUT",route+"/selection",409,{...buyerAuth,body:choice});
  await hit("DELETE",cart,200,buyerAuth);
}
