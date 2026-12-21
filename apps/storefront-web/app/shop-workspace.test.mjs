import {test} from "node:test";
import assert from "node:assert/strict";
import {cleanWorkspace,readWorkspace,screenFromUrl,screenUrl,writeWorkspace} from "./shop-workspace.mjs";

const base="https://velshop.pages.dev/";
const id="00000000-0000-4000-8000-000000005101";
const variantId="00000000-0000-4000-8000-000000006101";
test("navigation normalises known tabs and does not carry product modal state",()=>{
  assert.equal(screenFromUrl(base+"?tab=oops"),"home");
  assert.equal(screenFromUrl(base+"?tab=messages"),"messages");
  assert.equal(screenUrl(base+"?product="+id+"#catalog","settings").href,base+"?tab=settings");
  assert.equal(screenUrl(base+"?tab=market#catalog","home").href,base);
});
test("only expected non-sensitive data is persisted",()=>{
  const storage=new Map();
  const fake={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  const product={id,title:"Metro Carry",variantId,priceSatang:12900,qty:2,email:"never-save@example.invalid"};
  assert.equal(writeWorkspace(fake,{cart:[product,{...product,qty:100}],saved:[product,product],activity:[{...product,kind:"cart",at:Date.now()}],compact:true}),true);
  const value=readWorkspace(fake);
  assert.equal(value.cart.length,1); assert.equal(value.cart[0].qty,2);
  assert.deepEqual(value.saved,[{id,title:"Metro Carry"}]);
  assert.equal(value.activity.length,1);
  assert.equal(value.compact,true);
  assert(!JSON.stringify(value).includes("never-save"));
});
test("corrupt or blocked storage is handled without crashing",()=>{
  const blocked={getItem(){throw Error()},setItem(){throw Error()}};
  assert.deepEqual(readWorkspace(blocked),cleanWorkspace(null));
  assert.deepEqual(readWorkspace({getItem:()=>"{broken"}),cleanWorkspace(null));
  assert.equal(writeWorkspace(blocked,{}),false);
  assert.deepEqual(cleanWorkspace({saved:[null,1,{id:"bad",title:"a"}]}).saved,[]);
});
