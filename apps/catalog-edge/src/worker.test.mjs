import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handler } from './worker.mjs';
const id = '128c33bc-81a9-45dc-9cb9-e3dbd298b5bc';
const row = {id,title:'แก้วน้ำ',price_satang:'32500',available:true,image_url:'javascript:alert(1)'};
const req = path => new Request('https://api.test'+path,{headers:{origin:'https://shop.test'}});
test('lists normalized products with bounded client filters and exact CORS',async()=>{
 const h=handler(async (_,sql,args)=>{
   assert.match(sql,/velnox_public_catalog/);
   assert.deepEqual(args,[null,'แก้ว',null,3]);
   return [row];
 });
 const r=await h(req('/v1/catalog/products?q='+encodeURIComponent('แก้ว')+'&limit=2'),{CATALOG_ORIGINS:'https://shop.test'});
 assert.equal(r.headers.get('access-control-allow-origin'),'https://shop.test');
 const [x]=(await r.json()).items;
 assert.equal(x.priceSatang,32500);assert.equal(x.imageUrl,null);
});
test('invalid filter and non-read methods fail before querying',async()=>{
 const h=handler(()=>{throw new Error('unexpected query');});
 assert.equal((await h(req('/v1/catalog/products?limit=0'),{})).status,400);
 assert.equal((await h(new Request('https://api.test/v1/catalog/products',{method:'POST'}),{})).status,405);
});
test('database errors do not expose credentials',async()=>{
 const h=handler(()=>{throw new Error('private DSN');});
 const r=await h(req('/v1/catalog/products'),{});
 assert.equal(r.status,503); assert.deepEqual(await r.json(),{error:'catalog_unavailable'});
});
