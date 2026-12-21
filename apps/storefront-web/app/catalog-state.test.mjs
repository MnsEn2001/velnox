import assert from "node:assert/strict";
import test from "node:test";
import {DEFAULT_CATALOG,catalogFromUrl,catalogUrl,mergeCatalogItems,parseCatalogPage} from "./catalog-state.mjs";

const base="https://shop.test/";
const item=(n,title="รายการสินค้า")=>({id:"a0000000-0000-4000-8000-"+String(n).padStart(12,"0"),title,priceSatang:10990});

test("catalog links round trip Thai search, store filters and sort without changing the selected product",()=>{
  const values={query:"ชา & แก้ว",category:"home",priceBand:"under200",stockOnly:true,priceSort:"low"};
  const url=catalogUrl(base+"?tab=market&product="+item(1).id,values);
  assert.equal(url.searchParams.get("product"),item(1).id);
  assert.equal(url.searchParams.get("tab"),"market");
  assert.deepEqual(catalogFromUrl(url),values);
});

test("ignore duplicate filters and unknown values; clear only parameters owned by the catalog",()=>{
  const invalid=base+"?q=one&q=two&category=else&price=bad&stock=yes&sort=bad&tab=market";
  assert.deepEqual(catalogFromUrl(invalid),DEFAULT_CATALOG);
  assert.equal(catalogUrl(invalid,DEFAULT_CATALOG).href,base+"?tab=market");
  const large=catalogUrl(base,{query:"ก".repeat(90)+"\n"});
  assert.equal(catalogFromUrl(large).query.length,80);
});

test("a page accepts only usable IDs and prices, avoids duplicates and preserves loaded items",()=>{
  const one=item(1), two=item(2);
  const page=parseCatalogPage({items:[one,{...one,title:"Duplicate"},{id:"bad",title:"Bad",priceSatang:50},null],nextCursor:one.id});
  assert.deepEqual(page,{items:[one],nextCursor:one.id});
  assert.deepEqual(mergeCatalogItems(page.items,[one,two,item(2,"Duplicate")]),[one,two]);
  assert.deepEqual(parseCatalogPage({items:[],nextCursor:"https://external.test"}),{items:[],nextCursor:null});
  assert.throws(()=>parseCatalogPage({items:null}));
});
