import {test} from "node:test";
import assert from "node:assert/strict";
import {productFromURL, productURL, shareProductURL} from "./product-link.mjs";

const base="https://example.test/staging?campaign=store#catalog";
const id="4E809629-53F3-4ECE-910A-28228F9AC617";
test("opens the exact public product UUID and preserves storefront path",()=>{
  assert.deepEqual(productFromURL(productURL(base,id)),{id:id.toLowerCase()});
  assert.equal(productURL(productURL(base,id),null),base);
  assert.equal(shareProductURL(base,id),"https://example.test/staging?product="+id.toLowerCase());
});
test("does not let malformed, ambiguous, or path-like IDs query the API",()=>{
  for(const value of ["/../admin","",id+"&product="+id]) assert.deepEqual(productFromURL("https://example.test/?product="+value),{invalid:true});
  assert.equal(productFromURL(base),null);
  assert.throws(()=>productURL(base,"/../admin"),TypeError);
});
