import assert from "node:assert/strict";
import { test } from "node:test";
import { handlePrivatePhoto } from "./private-media.ts";

const owner="6A32071D-B9A8-4CB5-AA1C-1E62BBA4037A";
const url="https://buyer.invalid/v1/buyer/account/private-photos/avatar";
const headers={"cache-control":"private, no-store","x-content-type-options":"nosniff"};

for(const [scenario,expected,secondCheck] of [
  ["revocation",401,()=>false],
  ["authorization outage",503,()=>{throw new Error("offline")}],
  ["authorized",200,()=>true],
]) test("private R2 download: "+scenario,async()=>{
  let count=0,cancelled=false,lookups=0;
  const stream=new ReadableStream({start(c){c.enqueue(Uint8Array.of(10,20));},cancel(){cancelled=true}});
  const env={BUYER_PRIVATE_PHOTOS:{async get(key){lookups++;
    assert.equal(count,1);
    assert.equal(key,"buyer-quarantine/v1/"+owner.toLowerCase()+"/avatar");
    return {body:stream,size:2};
  }},BUYER_PHOTO_RATE_LIMITER:{async limit(){return {success:true}}}};
  const res=await handlePrivatePhoto(new Request(url),env,owner,"avatar",async()=>++count===1?true:secondCheck(),headers);
  assert.equal(res.status,expected);
  assert.equal(count,2);
  assert.equal(lookups,1);
  assert.equal(res.headers.get("cache-control"),"private, no-store");
  if(expected===200){
    assert.equal(res.headers.get("content-type"),"application/octet-stream");
    assert.match(res.headers.get("content-disposition"),/^attachment;/);
    assert.match(res.headers.get("content-security-policy"),/sandbox/);
    assert.equal(cancelled,false);
    await res.body.cancel();
  }else{
    assert.equal(cancelled,true);
    assert.equal(res.headers.has("content-disposition"),false);
    assert.deepEqual(await res.json(),{code:expected===401?"UNAUTHENTICATED":"DEPENDENCY_UNAVAILABLE"});
  }
});

test("denied access never reads R2",async()=>{
  const env={BUYER_PRIVATE_PHOTOS:{async get(){assert.fail("authenticated guard must run first")}},
    BUYER_PHOTO_RATE_LIMITER:{async limit(){return {success:true}}}};
  const res=await handlePrivatePhoto(new Request(url),env,owner,"avatar",async()=>false,headers);
  assert.equal(res.status,401);
});
