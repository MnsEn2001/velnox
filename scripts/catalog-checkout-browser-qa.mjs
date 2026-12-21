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

export async function runCheckoutBrowser({origin,token,buyer,variantId,title,assertNoOrders,orderEnabled=false,assertOrder,primary,second,inquiry}) {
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
    }:{headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-proxy-server"]});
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
    if(orderEnabled){
      step="old-market navigation and account cart handoff";
      await page.goto(web+"/?tab=market");
      await page.getByRole("textbox",{name:"ค้นหาสินค้า",exact:true}).fill(title);
      const active=page.locator('[aria-label="ตัวกรองที่ใช้อยู่"]');
      await active.getByRole("button",{name:"ล้างคำค้นจากตัวกรอง",exact:true}).waitFor();
      await page.locator(".tile").filter({hasText:title}).first().waitFor();
      await active.getByRole("button",{name:"ล้างคำค้นจากตัวกรอง",exact:true}).click();
      assert.equal(await page.getByRole("textbox",{name:"ค้นหาสินค้า",exact:true}).inputValue(),"");
      await page.getByRole("navigation",{name:"เมนูหลัก"}).getByRole("link",{name:"ตะกร้า",exact:true}).click();
      await page.getByRole("link",{name:"เปิดตะกร้าในบัญชี",exact:true}).click();
      await page.getByRole("heading",{name:"ตะกร้าและการจัดส่ง",exact:true}).waitFor();
      console.log("PASS VelShop old-market search chip clears query and cart navigation opens the real staging checkout");
    }
    const browserStorage=()=>page.evaluate(()=>({local:Object.entries(localStorage).sort(),session:Object.entries(sessionStorage).sort()}));
    const beforeCheckoutStorage=await browserStorage();
    assert.deepEqual(beforeCheckoutStorage.session,[]);
    assert(beforeCheckoutStorage.local.every(([key])=>key==="velshop:workspace:v1"));
    step="real buyer login";
    if(orderEnabled){
      // Follow the actual product action, not a fabricated checkout URL, to cover history races.
      step="shop product detail opens the real checkout candidate";
      await page.goto(web+"/?tab=market&q="+encodeURIComponent(title));
      await page.locator(".tile").filter({hasText:title}).first().click();
      await page.getByRole("dialog").getByRole("button",{name:"เพิ่มลงตะกร้า",exact:true}).click();
      await page.waitForURL(u=>u.pathname.replace(/\/$/,"")==="/checkout"&&u.searchParams.get("variant")===variantId);
    }else await page.goto(web+"/checkout?variant="+encodeURIComponent(variantId));
    step="real buyer login";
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
    if(second)await page.getByText(second.title,{exact:true}).waitFor();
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
    const subtotal=second?79903:49925;
    assert.equal(quote.subtotalSatang,subtotal);
    assert.deepEqual(quote.shipments.map(x=>x.storeId).sort(),[primary.storeId,...(second?[second.storeId]:[])].sort());
    assert(quote.shipments.every(x=>x.offers.length===2));
    await page.getByRole("heading",{name:"ผู้ซื้อเลือกขนส่ง"}).waitFor();
    const confirm=page.getByRole("button",{name:"ยืนยันตัวเลือกและตรวจยอด",exact:true});
    const group=store=>page.getByRole("group",{name:new RegExp(store.storeName)});
    assert.equal(await confirm.isDisabled(),true,"must not default to a carrier");
    assert.equal(await page.locator('input[type="radio"]:checked').count(),0);
    await checkWidths("offer list");
    step="explicit first carrier selection and per-store rounding";
    const selectUrl="/v1/checkout/quotes/"+quote.quoteId+"/selection";
    await group(primary).getByRole("radio",{name:/QA Carrier Ground/}).check();
    if(second){
      assert.equal(await confirm.isDisabled(),true,"no receipt until each store has a chosen carrier");
      assert.equal(await group(second).locator('input:checked').count(),0);
      await group(second).getByRole("radio",{name:/QA Express Carrier Express/}).check();
    }
    const money=new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB",maximumFractionDigits:2,minimumFractionDigits:0});
    const shippingList=page.getByRole("list",{name:"ขนส่งที่ยืนยันแยกตามพัสดุ"});
    async function assertReceipt(primaryOffer,secondOffer){
      const choices=[[primary,primaryOffer],...(second?[[second,secondOffer]]:[])];
      const expected=Object.fromEntries(choices.map(([s,o])=>[s.storeId,o]));
      const ship=choices.reduce((sum,[,o])=>sum+(o==="qa-ground"?1525:2576),0);
      const amount=Math.floor((subtotal+ship)/100)*100;
      const response=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith(selectUrl)&&r.request().method()==="PUT");
      await confirm.click();
      const saved=await response;
      assert.equal(saved.status(),200);
      assert.deepEqual(Object.fromEntries(saved.request().postDataJSON().selections.map(x=>[x.storeId,x.offerId])),expected);
      const receipt=await saved.json();
      assert.equal(receipt.shippingSatang,ship);
      assert.equal(receipt.platformRoundingDiscountSatang,subtotal+ship-amount);
      assert.equal(receipt.payableSatang,amount);
      assert.deepEqual(Object.fromEntries(receipt.selections.map(x=>[x.storeId,x.offerId])),expected);
      await page.getByText("ยอดที่ยืนยันได้",{exact:true}).waitFor();
      assert.equal(await page.locator(".pay strong").innerText(),money.format(amount/100));
      assert.equal(await shippingList.getByRole("listitem").count(),choices.length);
      for(const [s,o] of choices){
        const entry=shippingList.getByRole("listitem").filter({hasText:s.storeName});
        const expectedName=o==="qa-ground"?"QA Carrier · Ground":"QA Express Carrier · Express";
        const price=o==="qa-ground"?1525:2576;
        await entry.getByText(expectedName,{exact:true}).waitFor();
        await entry.getByText(money.format(price/100),{exact:true}).waitFor();
      }
      return receipt;
    }
    await assertReceipt("qa-ground","qa-express");
    await page.getByText(/^บันทึกตัวเลือกแล้ว ยังไม่ได้/).waitFor();
    await checkWidths("confirmed receipt");
    step="switch a carrier clears the outdated receipt and requires reconfirmation";
    const nextPrimary=group(primary).getByRole("radio",{name:/QA Express Carrier Express/});
    await nextPrimary.press("Space");
    await shippingList.waitFor({state:"detached"});
    await page.getByText("ยอดที่ยืนยันได้",{exact:true}).waitFor({state:"detached"});
    assert.equal(await nextPrimary.isChecked(),true);
    if(second){
      step="confirm both express parcels";
      const changed=await assertReceipt("qa-express","qa-express");
      assert.equal(changed.payableSatang,85000);
      step="switch the second parcel and clear the receipt";
      const nextSecond=group(second).getByRole("radio",{name:/QA Carrier Ground/});
      await nextSecond.press("Space");
      await shippingList.waitFor({state:"detached"});
      assert.equal(await nextSecond.isChecked(),true);
    }
    step="confirm final two-carrier receipt";
    const secondReceipt=await assertReceipt("qa-express","qa-ground");
    if(second)assert.equal(secondReceipt.payableSatang,84000);
    else assert.equal(secondReceipt.payableSatang,52500);
    assert.equal(commerceCalls.some(path=>/^\/v1\/(orders|payments)(\/|$)/.test(path)),false);
    await assertNoOrders();
    assert.deepEqual(await browserStorage(),beforeCheckoutStorage,"checkout never writes credentials or order state to browser storage");
    console.log(second?"PASS browser selected different carriers for two sellers and switched both: receipt shows each parcel, one whole-baht total; no order/payment before confirmation; 320/390/1440px":
      "PASS one-seller checkout: buyer selects carrier, confirmed receipt shows parcel and whole-baht amount; 320/390/1440px");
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
    assert.equal(order.payableSatang,secondReceipt.payableSatang);
    assert.equal(order.shippingSatang,secondReceipt.shippingSatang);
    assert.deepEqual(order.destination,quote.destination);
    assert.equal(order.suborders.reduce((sum,s)=>sum+s.totalSatang,0),order.payableSatang);
    assert.deepEqual(Object.fromEntries(order.suborders.map(s=>[s.storeId,s.offer.offerId])),
      Object.fromEntries(secondReceipt.selections.map(s=>[s.storeId,s.offerId])));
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
    step="buyer sees cancelled test order in actual history";
    const historyRoute="/v1/checkout/staging-orders";
    const historyResponse=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith(historyRoute)&&r.request().method()==="GET");
    await page.getByRole("link",{name:"ดูประวัติคำสั่งซื้อทดสอบ",exact:true}).click();
    const history=await historyResponse;
    assert.equal(history.status(),200);
    assert.match(history.headers()["cache-control"],/no-store/);
    assert.deepEqual((await history.json()).items.map(x=>[x.orderId,x.status]),[[order.orderId,"cancelled"]]);
    const historyList=page.getByRole("list",{name:"รายการคำสั่งซื้อทดสอบ"});
    await historyList.getByText("ยกเลิกแล้ว",{exact:true}).waitFor();
    await historyList.getByText("เลขที่คำสั่งซื้อ "+order.orderId,{exact:true}).waitFor();
    console.log("PASS buyer sees own cancelled test order in real browser history");
    if(inquiry) {
      step="private buyer inquiry login";
      await page.goto(web+"/account");
      await page.getByLabel("อีเมล",{exact:true}).fill(buyer.credentials.email);
      await page.getByLabel("รหัสผ่าน",{exact:true}).fill(buyer.credentials.password);
      await page.getByRole("button",{name:"เข้าสู่ระบบ",exact:true}).click();
      await page.getByRole("heading",{name:"โปรไฟล์และการแสดงผล"}).waitFor();
      await page.getByRole("link",{name:"กลับหน้าร้าน",exact:true}).click();
      step="buyer opens actual fixture product and sends to seller";
      await page.locator(".tile").filter({hasText:title}).click();
      const dialog=page.getByRole("dialog",{name:title,exact:true});
      await dialog.getByRole("button",{name:"สอบถามร้านค้า"}).click();
      const asked="ขอรายละเอียดสินค้าทดสอบ", reply="ร้านค้าอ่านและตอบกลับแล้ว";
      await dialog.getByLabel("ข้อความถึงร้านค้า").fill(asked);
      const send=page.waitForResponse(r=>fromApi(r)&&r.url().endsWith("/v1/buyer/inquiries")&&r.request().method()==="POST");
      await dialog.getByRole("button",{name:"ส่งข้อความ",exact:true}).click();
      const result=await send;
      assert.equal(result.status(),201);
      const {thread}=await result.json();
      assert.equal(thread.productId,inquiry.productId);
      await page.getByRole("heading",{name:"ข้อความ",exact:true,level:1}).waitFor();
      await page.getByRole("button",{name:title,exact:true}).click();
      await page.getByText(asked,{exact:true}).waitFor();
      step="buyer reads seller reply from PostgreSQL";
      await inquiry.reply(thread.id,reply);
      await page.getByRole("button",{name:"รีเฟรชข้อความ",exact:true}).click();
      await page.getByText(reply,{exact:true}).waitFor();
      for(const width of [320,390,1440]){
        await page.setViewportSize({width,height:820});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      }
      assert.equal(await page.evaluate(text=>JSON.stringify(localStorage).includes(text),asked),false);
      console.log("PASS real browser buyer inquiry, authenticated seller reply, retrieval, widths 320/390/1440 and no message in localStorage");
    }
    assert.equal(allCalls.every(x=>x===web||x==="https://127.0.0.1:"+port||x==="https://localhost:"+port),true,"no external provider requests");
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
