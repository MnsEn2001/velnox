// Optional step for the real role HTTP smoke after publishing a test product.
import assert from "node:assert/strict";

export async function runCatalogCartHttpQa({ hit, json, buyerAuth, otherAuth, variantId, priceSatang }) {
  const cart = "/v1/cart";
  const item = cart + "/items/" + variantId;
  await hit("GET", cart, 401);
  await hit("PUT", item, 401, { body: { quantity: 1 } });
  const created = await hit("PUT", item, 200, { ...buyerAuth, body: { quantity: 2 } });
  assert.equal(created.headers.get("cache-control"), "private, no-store");
  const actual = await created.json();
  assert.deepEqual(actual.items.map(x=>[x.variantId,x.quantity,x.unitPriceSatang,x.status]), [[variantId,2,priceSatang,"available"]]);
  assert.equal(actual.subtotalSatang, priceSatang * 2);
  assert.equal((await json("PUT", item, 200, { ...buyerAuth, body: { quantity: 2 } })).items.length,1);
  await hit("PUT", item, 400, { ...buyerAuth, body: { quantity: 1, unitPriceSatang: 1 } });
  await hit("PUT", item, 409, { ...buyerAuth, body: { quantity: 99 } });

  const own = await json("GET",cart,200,otherAuth);
  assert.deepEqual(own.items,[]);
  await hit("DELETE",item,200,otherAuth); // no effect on the other account
  assert.equal((await json("GET",cart,200,buyerAuth)).items[0]?.quantity,2);
  assert.deepEqual((await json("DELETE",item,200,buyerAuth)).items,[]);
  assert.deepEqual((await json("GET",cart,200,buyerAuth)).items,[]);
}
