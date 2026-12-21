import {test} from "node:test";
import assert from "node:assert/strict";
import {makeInquiryClient} from "./shop-inquiries.mjs";

const origin="https://buyer.example.test";
const catalog="https://catalog.example.test";
const thread="00000000-0000-4000-8000-000000000001";
test("private buyer inquiry routes use authorization, no credentials or redirects",async()=>{
  const calls=[];
  const api=makeInquiryClient(origin,catalog,async(url,o)=>{calls.push([url,o]);return Response.json({items:[]});});
  await api.list("staging-buyer-token");await api.start("staging-buyer-token",thread,"รายละเอียดสินค้า?");
  await api.read("staging-buyer-token",thread);await api.reply("staging-buyer-token",thread,"ขอบคุณ");
  const prefix=origin+"/v1/buyer/inquiries";
  assert.deepEqual(calls.map(([url,o])=>[url,o.method]),[[prefix,"GET"],[prefix,"POST"],[prefix+"/"+thread,"GET"],[prefix+"/"+thread+"/messages","POST"]]);
  for(const [,o] of calls){
    assert.equal(o.headers.Authorization,"Bearer staging-buyer-token");
    assert.equal(o.redirect,"error");assert.equal(o.credentials,"omit");assert.equal(o.cache,"no-store");
  }
  assert.deepEqual(JSON.parse(calls[1][1].body),{productId:thread,text:"รายละเอียดสินค้า?"});
});
test("missing session, catalog origin and malformed route do not send a request",async()=>{
  const fetcher=async()=>{assert.fail("unexpected fetch");};
  await assert.rejects(makeInquiryClient(catalog,catalog,fetcher).list("x"),{status:503});
  const api=makeInquiryClient(origin,catalog,fetcher);
  await assert.rejects(api.list(),{status:401});
  assert.throws(()=>api.read("x","invalid"),{status:400});
});
