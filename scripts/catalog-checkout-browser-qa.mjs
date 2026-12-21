// Opt-in from catalog-role-http-smoke: live local fixture API, no mocked browser requests.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer as httpServer } from "node:http";
import { createServer as httpsServer } from "node:https";
import { extname, resolve, sep } from "node:path";
import { createRequire } from "node:module";
import { createHandler } from "../services/gateway/src/index.ts";

const require=createRequire(import.meta.url);
const types={".js":"application/javascript",".html":"text/html; charset=utf-8",".css":"text/css",".ico":"image/x-icon",".svg":"image/svg+xml",".png":"image/png"};
async function listen(server,port=0){
  server.listen(port,"127.0.0.1");
  await once(server,"listening");
  return server.address().port;
}

export async function runCheckoutBrowser({origin,token,buyer,variantId,title,assertNoOrders,orderEnabled=false,assertOrder}) {
  const port=Number(process.env.VELNOX_QA_CHECKOUT_HTTPS_PORT||"18453");
  if(!Number.isInteger(port)||port<1024||port>65535)throw new Error("invalid checkout QA HTTPS port");
  const key=await readFile(process.env.VELNOX_QA_HTTPS_KEY);
  const cert=await readFile(process.env.VELNOX_QA_HTTPS_CERT);
  const pw=require(process.env.PLAYWRIGHT_MODULE||"playwright");
  const packagedModule=process.env.VELNOX_QA_CHROMIUM_MODULE?require(process.env.VELNOX_QA_CHROMIUM_MODULE):null;
  const packaged=packagedModule?.default ?? packagedModule;
  const root=resolve(process.env.VELNOX_QA_CHECKOUT_OUT||"apps/storefront-web/out");
  const site=httpServer(async(req,res)=>{
    try {
      const pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
      let file=resolve(root,"."+pathname+(pathname.endsWith("/")?"index.html":""));
      if(!file.startsWith(root+sep))throw new Error("file outside export");
      if(!extname(file))file+=".html";
      const result=await readFile(file);
      res.writeHead(200,{"content-type":types[extname(file)]||"application/octet-stream","cache-control":"no-store"});
      res.end(result);
    } catch {res.writeHead(404).end();}
  });
  let proxy,browser,context,step="server startup";
  try {
    const web="http://127.0.0.1:"+await listen(site);
    const gateway=createHandler({APP_ENV:"staging",ORIGIN_URL:origin,GATEWAY_SERVICE_TOKEN:token,ALLOWED_ORIGINS:web});
    proxy=httpsServer({key,cert},async(req,res)=>{
      try{
        const chunks=[];
        for await(const chunk of req)chunks.push(chunk);
        const body=chunks.length?Buffer.concat(chunks):undefined;
        const request=new Request("https://127.0.0.1:"+port+req.url,{method:req.method,headers:req.headers,body});
        const response=await gateway(request);
        res.writeHead(response.status,Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
      } catch {res.writeHead(500).end();}
    });
    await listen(proxy,port);
    browser=await pw.chromium.launch(packaged?{
      executablePath:await packaged.executablePath(),
      args:[...packaged.args.filter(x=>!["--disable-web-security","--allow-running-insecure-content","--disable-site-isolation-trials"].includes(x)),"--no-proxy-server"],
    }:{headless:true,args:["--no-proxy-server"]});
    context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:320,height:780},locale:"th-TH"});
    const page=await context.newPage();
    page.setDefaultTimeout(8000);
    const fromApi=response=>response.url().startsWith("https://127.0.0.1:"+port+"/");
    const commerceCalls=[],allCalls=[];
    page.on("request",req=>{
      allCalls.push(new URL(req.url()).origin);
      if(req.url().startsWith("https://127.0.0.1:"+port+"/"))commerceCalls.push(new URL(req.url()).pathname);
    });
    async function checkWidths(stage) {
      for(const width of [320,390,1440]){
        await page.setViewportSize({width,height:820});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,stage+" overflows at "+width);
        assert.equal(await page.getByRole("heading",{name:"ตะกร้าและการจัดส่ง"}).isVisible(),true);
      }
    }
    if(process.env.VELNOX_QA_BUYER_ACCOUNT==="1") {
      step="buyer registration";
      const email="velshop-qa-"+randomUUID()+"@example.invalid", password="Qa-Only-"+randomUUID();
      await page.goto(web+"/account");
      await page.getByRole("button",{name:"สมัครสมาชิก",exact:true}).click();
      await page.getByLabel("ชื่อที่แสดง",{exact:true}).fill("บัญชีทดสอบ");
      await page.getByLabel("อีเมล",{exact:true}).fill(email);
      await page.getByLabel("รหัสผ่าน",{exact:true}).fill(password);
      await page.getByLabel("ฉันยอมรับว่าเป็นบัญชีทดสอบ", {exact:false}).check();
      const registered=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith("/v1/auth/register")&&r.request().method()==="POST");
      await page.getByRole("button",{name:"สร้างบัญชีทดสอบ",exact:true}).click();
      assert.equal((await registered).status(),202);
      const login=async()=>{
        step="buyer sign-in form";
        await page.getByRole("heading",{name:"เข้าสู่ระบบผู้ซื้อ",exact:true}).waitFor();
        await page.getByLabel("อีเมล",{exact:true}).fill(email);
        await page.getByLabel("รหัสผ่าน",{exact:true}).fill(password);
        const loginResult=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith("/v1/auth/login")&&r.request().method()==="POST");
        await page.getByRole("button",{name:"เข้าสู่ระบบ",exact:true}).click();
        assert.equal((await loginResult).status(),200);
        step="authenticated buyer profile load";
        await page.getByRole("heading",{name:"โปรไฟล์และการแสดงผล",exact:true}).waitFor();
      };
      await login();
      step="save buyer preferences";
      await page.getByLabel("ชื่อที่แสดง",{exact:true}).fill("ผู้ซื้อ VelShop");
      step="choose avatar";
      await page.locator("select[name=avatarStyle]").selectOption("leaf");
      step="choose cover";
      await page.locator("select[name=coverStyle]").selectOption("sky");
      step="post buyer preferences";
      const savedProfile=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith("/v1/buyer/account/profile")&&r.request().method()==="PUT");
      await page.getByRole("button",{name:"บันทึกโปรไฟล์",exact:true}).click();
      assert.equal((await savedProfile).status(),200);
      step="see updated profile";
      await page.getByRole("heading",{name:"ผู้ซื้อ VelShop",exact:true}).waitFor();
      assert.equal(await page.locator(".buyer-cover").getAttribute("data-cover"),"sky");
      step="create and edit buyer address";
      await page.getByRole("button",{name:"เพิ่มที่อยู่",exact:true}).click();
      const form=page.getByRole("form",{name:"แบบฟอร์มที่อยู่"});
      for(const [name,contents] of [
        ["ชื่อที่อยู่","บ้านทดสอบ"],["ชื่อผู้รับ","ผู้รับทดสอบ"],["บ้านเลขที่ / ถนน / ตำบลหรือแขวง","99 ซอยทดสอบ"],
        ["อำเภอ / เขต","บางรัก"],["จังหวัด","กรุงเทพมหานคร"],["รหัสไปรษณีย์","10500"],
      ]) await form.getByLabel(name,{exact:true}).fill(contents);
      await form.getByRole("button",{name:"บันทึกที่อยู่",exact:true}).click();
      await page.getByText("ที่อยู่หลัก",{exact:true}).waitFor();
      await page.getByRole("button",{name:"แก้ไข บ้านทดสอบ",exact:true}).click();
      await form.getByLabel("ชื่อที่อยู่",{exact:true}).fill("บ้านทดสอบแก้ไข");
      await form.getByRole("button",{name:"บันทึกที่อยู่",exact:true}).click();
      await page.getByText("บ้านทดสอบแก้ไข",{exact:true}).waitFor();
      step="profile persists and renders on mobile/tablet/desktop";
      await page.reload();
      await login();
      step="see updated profile";
      await page.getByRole("heading",{name:"ผู้ซื้อ VelShop",exact:true}).waitFor();
      assert.equal(await page.locator(".buyer-cover").getAttribute("data-cover"),"sky");
      for(const width of [320,390,768,1440]){
        await page.setViewportSize({width,height:820});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        assert.equal(await page.getByText("บ้านทดสอบแก้ไข",{exact:true}).isVisible(),true);
      }
      assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
      step="delete persisted address and log out";
      await page.getByRole("button",{name:"ลบ บ้านทดสอบแก้ไข",exact:true}).click();
      await page.getByRole("button",{name:"ยืนยันลบที่อยู่",exact:true}).click();
      await page.getByText("ยังไม่มีที่อยู่",{exact:true}).waitFor();
      await page.getByRole("button",{name:"ออกจากระบบ",exact:true}).click();
      await page.getByRole("heading",{name:"เข้าสู่ระบบผู้ซื้อ",exact:true}).waitFor();
      console.log("PASS browser buyer signup, authenticated profile/cover/avatar, persisted address edit/delete and logout; widths 320/390/768/1440");
    } else {
      step="disabled account page does not accept credentials";
      await page.goto(web+"/account");
      await page.getByText(/เว็บไซต์นี้ยังไม่เชื่อม API บัญชี/).waitFor();
      assert.equal(await page.locator("input").count(),0);
    }
    step="real buyer login";
    await page.goto(web+"/checkout?variant="+encodeURIComponent(variantId));
    await page.getByLabel("อีเมล",{exact:true}).fill(buyer.credentials.email);
    await page.getByLabel("รหัสผ่าน",{exact:true}).fill(buyer.credentials.password);
    const login=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith("/v1/auth/login")&&r.request().method()==="POST");
    await page.getByRole("button",{name:"ดำเนินการต่อ",exact:true}).click();
    assert.equal((await login).status(),200);
    step="cart add";
    const cartResponse=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith("/v1/cart/items/"+variantId)&&r.request().method()==="PUT");
    await page.getByRole("button",{name:"เพิ่มเข้าตะกร้าบัญชี",exact:true}).click();
    assert.equal((await cartResponse).status(),200);
    await page.getByText(title,{exact:true}).waitFor();
    const postal=page.getByLabel("รหัสไปรษณีย์",{exact:true});
    const requestQuote=page.getByRole("button",{name:"ขอราคาจัดส่ง",exact:true});
    await checkWidths("cart");
    step="postal validation and real quote";
    const quotesBefore=commerceCalls.filter(x=>x==="/v1/checkout/quotes").length;
    await postal.fill("101");
    await requestQuote.click();
    assert.equal(await postal.evaluate(el=>el.validity.patternMismatch),true);
    assert.equal(commerceCalls.filter(x=>x==="/v1/checkout/quotes").length,quotesBefore);
    if(buyer.addressId) {
      step="choose an owned saved address";
      await page.locator("select#checkout-saved-address").selectOption(buyer.addressId);
    } else await postal.fill("10110");
    const quoteResponse=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith("/v1/checkout/quotes")&&r.request().method()==="POST");
    await requestQuote.click();
    const quoteHttp=await quoteResponse;
    assert.equal(quoteHttp.status(),201);
    const quote=await quoteHttp.json();
    if(buyer.addressId) {
      assert.deepEqual(quoteHttp.request().postDataJSON(),{addressId:buyer.addressId});
      assert.deepEqual(quote.destination,{kind:"saved",addressId:buyer.addressId,postalCode:"10500"});
      assert.equal(JSON.stringify(quote).includes("99 TEST"),false);
      console.log("PASS real browser chooses saved address; postcode resolved server-side without returning street");
    } else assert.deepEqual(quote.destination,{kind:"postal",postalCode:"10110"});
    assert.equal(quote.subtotalSatang,49925);
    assert.equal(quote.shipments[0].offers.length,2);
    await page.getByRole("heading",{name:"ผู้ซื้อเลือกขนส่ง"}).waitFor();
    const confirm=page.getByRole("button",{name:"ยืนยันตัวเลือกและตรวจยอด",exact:true});
    assert.equal(await confirm.isDisabled(),true,"must not default to a carrier");
    assert.equal(await page.locator('input[type="radio"]:checked').count(),0);
    await checkWidths("offer list");
    step="explicit first carrier and rounding";
    const selectUrl="/v1/checkout/quotes/"+quote.quoteId+"/selection";
    await page.getByRole("radio",{name:/QA Carrier Ground/}).check();
    const first=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith(selectUrl)&&r.request().method()==="PUT");
    await confirm.click();
    const firstResponse=await first;
    assert.equal(firstResponse.status(),200);
    const firstReceipt=await firstResponse.json();
    assert.equal(firstReceipt.shippingSatang,1525);
    assert.equal(firstReceipt.platformRoundingDiscountSatang,50);
    assert.equal(firstReceipt.payableSatang,51400);
    await page.getByText("ยอดที่ยืนยันได้",{exact:true}).waitFor();
    assert.match(await page.locator(".checkout-shell .pay").innerText(),/514/);
    await page.getByText(/^บันทึกตัวเลือกแล้ว ยังไม่ได้/).waitFor();
    await checkWidths("confirmed receipt");
    step="alternative choice resets old receipt and confirms again";
    await page.getByRole("radio",{name:/QA Carrier Express/}).check();
    assert.equal(await page.getByText("ยอดที่ยืนยันได้",{exact:true}).count(),0);
    const second=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith(selectUrl)&&r.request().method()==="PUT");
    await confirm.click();
    const secondResponse=await second;
    assert.equal(secondResponse.status(),200);
    const secondReceipt=await secondResponse.json();
    assert.equal(secondReceipt.shippingSatang,2576);
    assert.equal(secondReceipt.platformRoundingDiscountSatang,1);
    assert.equal(secondReceipt.payableSatang,52500);
    await page.getByText("ยอดที่ยืนยันได้",{exact:true}).waitFor();
    assert.match(await page.locator(".checkout-shell .pay").innerText(),/525/);
    assert.equal(commerceCalls.some(path=>/^\/v1\/(orders|payments)(\/|$)/.test(path)),false);
    await assertNoOrders();
    assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
    console.log("PASS real buyer browser sign-in, account cart, postal validation, two carriers + explicit selection/reconfirmation, 50/1 satang rounding, no order/payment from quotes, 320/390/1440px");
    const createOrder=page.getByRole("button",{name:"สร้างออเดอร์ทดสอบ (ไม่ตัดเงิน)",exact:true});
    if(!orderEnabled) {
      assert.equal(await createOrder.count(),0,"order UI must not appear in quote-only mode");
      return;
    }
    step="explicit unpaid order request";
    const orderRoute="/v1/checkout/staging-orders";
    const orderCreated=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith(orderRoute)&&r.request().method()==="POST");
    await createOrder.click();
    const created=await orderCreated;
    assert.equal(created.status(),201);
    assert.deepEqual(created.request().postDataJSON(),{quoteId:quote.quoteId,idempotencyKey:quote.quoteId});
    const order=await created.json();
    assert.equal(order.status,"unpaid_staging");
    assert.equal(order.payableSatang,52500);
    assert.equal(order.shippingSatang,2576);
    assert.deepEqual(order.destination,quote.destination);
    await page.getByText("จองสต็อกชั่วคราว ยังไม่ชำระเงิน",{exact:true}).waitFor();
    await assertOrder(order.orderId,"unpaid_staging");
    await checkWidths("unpaid order status");
    step="refresh real order status";
    const orderPath=orderRoute+"/"+order.orderId;
    const statusCheck=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith(orderPath)&&r.request().method()==="GET");
    await page.getByRole("button",{name:"ตรวจสถานะ",exact:true}).click();
    const checked=await statusCheck;
    assert.equal(checked.status(),200);
    assert.equal((await checked.json()).status,"unpaid_staging");
    step="cancel and release reservation";
    const canceled=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith(orderPath)&&r.request().method()==="DELETE");
    await page.getByRole("button",{name:"ยกเลิกออเดอร์ทดสอบ",exact:true}).click();
    const cancel=await canceled;
    assert.equal(cancel.status(),200);
    assert.equal((await cancel.json()).status,"cancelled");
    await page.getByText("ยกเลิกและคืนสต็อกแล้ว",{exact:true}).waitFor();
    await assertOrder(order.orderId,"cancelled");
    assert.equal(commerceCalls.filter(path=>path===orderRoute).length,1,"one browser create request");
    assert.equal(commerceCalls.some(path=>/(stripe|payment|provider)/i.test(path)),false);
    assert.equal(allCalls.every(x=>x===web||x==="https://127.0.0.1:"+port),true,"no external provider requests");
    console.log("PASS one real UI-created unpaid staging order, fresh status GET, cancel + reservation released, no payment/provider calls");
  } catch {
    throw new Error("checkout browser failed: "+step);
  } finally {
    await context?.close();
    await browser?.close();
    proxy?.close();
    site.close();
  }
}
