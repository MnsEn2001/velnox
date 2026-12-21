import assert from "node:assert/strict";
import {test} from "node:test";
import {makePrivatePhotosClient,validatePrivatePhoto} from "./private-photos-client.mjs";

const edge="https://buyer-edge.test",catalog="https://catalog.test",token="fixture",file=new Blob(["test bytes"],{type:"image/png"});

test("validates allowed kinds, formats and byte limits before network",async()=>{
  assert.doesNotThrow(()=>validatePrivatePhoto("avatar",new Blob([new Uint8Array(1024*1024)],{type:"image/png"})));
  assert.doesNotThrow(()=>validatePrivatePhoto("cover",new Blob([new Uint8Array(2*1024*1024)],{type:"image/webp"})));
  for(const [kind,blob,code] of [
    ["__proto__",file,400],["avatar",new Blob([],{type:"image/png"}),400],
    ["avatar",new Blob(["x"],{type:"image/svg+xml"}),415],
    ["avatar",new Blob([new Uint8Array(1024*1024+1)],{type:"image/jpeg"}),413],
    ["cover",new Blob([new Uint8Array(2*1024*1024+1)],{type:"image/png"}),413],
  ]){
    const api=makePrivatePhotosClient(edge,catalog,()=>assert.fail("must not fetch"));
    await assert.rejects(api.save(token,kind,blob),{status:code});
  }
  for(const origin of [catalog,"http://buyer-edge.test","https://buyer-edge.test/alt","https://name@buyer-edge.test",""]){
    const api=makePrivatePhotosClient(origin,catalog,()=>assert.fail("wrong destination"));
    await assert.rejects(api.exists(token,"avatar"),{status:503});
  }
});
test("uses owner-bound fixed endpoints, omits cookies and does not follow redirects",async()=>{
  const calls=[];
  const api=makePrivatePhotosClient(edge,catalog,async(url,opt)=>{
    calls.push({url,...opt});
    if(opt.method==="PUT")return Response.json({kind:"cover",status:"quarantined"});
    if(opt.method==="DELETE")return new Response(null,{status:204});
    return new Response("bytes",{headers:{"content-type":"application/octet-stream"}});
  });
  assert.equal(await api.save(token,"cover",file),true);
  assert.equal(await api.exists(token,"cover"),true);
  assert.equal(await api.remove(token,"cover"),true);
  await assert.rejects(api.exists("","cover"),{status:401});
  assert.equal(calls.length,3);
  for(const c of calls){
    assert.equal(c.url,edge+"/v1/buyer/account/private-photos/cover");
    assert.equal(c.credentials,"omit");assert.equal(c.redirect,"error");assert.equal(c.cache,"no-store");
    assert.equal(c.headers.Authorization,"Bearer "+token);
  }
  assert.equal(calls[0].headers["Content-Type"],"image/png");
  assert.equal(calls[0].body,file);
  assert.equal(calls[1].body,undefined);
});
test("fails closed on expired session, missing storage, and unexpected successful responses",async()=>{
  let reply;
  const api=makePrivatePhotosClient(edge,catalog,async()=>reply);
  reply=new Response(null,{status:404});
  assert.equal(await api.exists(token,"avatar"),false);
  reply=new Response(null,{status:401});
  await assert.rejects(api.remove(token,"avatar"),{status:401});
  reply=new Response(null,{status:503});
  await assert.rejects(api.save(token,"avatar",file),{status:503});
  reply=Response.json({kind:"cover",status:"quarantined"});
  await assert.rejects(api.save(token,"avatar",file),{status:0});
  reply=Response.json({kind:"avatar",status:"published"});
  await assert.rejects(api.save(token,"avatar",file),{status:0});
  reply=Response.json({ok:true});
  await assert.rejects(api.exists(token,"avatar"),{status:0});
});
