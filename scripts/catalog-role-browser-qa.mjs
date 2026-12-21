// Opt-in from catalog-role-http-smoke. Literally runs live local HTTP requests;
// no Playwright routes, no mocked HTTP server, no fixed credentials.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer as httpServer } from "node:http";
import { createServer as httpsServer } from "node:https";
import { extname, resolve, sep } from "node:path";
import { createRequire } from "node:module";
import { createHandler } from "../services/gateway/src/index.ts";

const require = createRequire(import.meta.url);
const formats={".js":"application/javascript",".html":"text/html; charset=utf-8",".css":"text/css",".ico":"image/x-icon",".txt":"text/plain; charset=utf-8",".png":"image/png",".svg":"image/svg+xml"};
async function listen(server,port=0) {
  server.listen(port,"127.0.0.1");
  await once(server,"listening");
  return server.address().port;
}
async function site(folder) {
  const root=resolve(folder);
  const s=httpServer(async(req,res)=>{
    try{
      const pathname=decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname);
      const file=resolve(root,"."+pathname+(pathname.endsWith("/")?"index.html":""));
      if(!file.startsWith(root+sep)) throw Error();
      const result=await readFile(file);
      res.writeHead(200,{"content-type":formats[extname(file)]||"application/octet-stream","cache-control":"no-store"});
      res.end(result);
    }catch{res.writeHead(404).end();}
  });
  return {server:s,origin:"http://127.0.0.1:"+await listen(s)};
}

export async function runRoleBrowser({ origin,token,seller,moderator,recoveryCode,assertPublic,inquiry,orderScenario }) {
  const port=Number(process.env.VELNOX_QA_HTTPS_PORT || "18449");
  const sellerDir=process.env.VELNOX_QA_SELLER_OUT || "apps/seller-web/out";
  const adminDir=process.env.VELNOX_QA_ADMIN_OUT || "apps/admin-web/out";
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error("invalid QA loopback HTTPS port");
  const key=await readFile(process.env.VELNOX_QA_HTTPS_KEY);
  const cert=await readFile(process.env.VELNOX_QA_HTTPS_CERT);
  const pw=require(process.env.PLAYWRIGHT_MODULE||"playwright");
  const packagedModule=process.env.VELNOX_QA_CHROMIUM_MODULE ? require(process.env.VELNOX_QA_CHROMIUM_MODULE) : null;
  const packaged=packagedModule?.default ?? packagedModule;
  const sites=[];
  let proxy, browser;
  try {
    sites.push(await site(sellerDir));
    sites.push(await site(adminDir));
    const [sellerSite,adminSite]=sites;
    const handler=createHandler({APP_ENV:inquiry||orderScenario?"staging":"development",ORIGIN_URL:origin,GATEWAY_SERVICE_TOKEN:token,ALLOWED_ORIGINS:sites.map(x=>x.origin).join(",")});
    proxy=httpsServer({key,cert},async(req,res)=>{
      try {
        const chunks=[];
        for await(const chunk of req) chunks.push(chunk);
        const body=chunks.length ? Buffer.concat(chunks) : undefined;
        const request=new Request("https://127.0.0.1:"+port+req.url,{method:req.method,headers:req.headers,body});
        const response=await handler(request);
        res.writeHead(response.status,Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
      } catch {res.writeHead(500).end();}
    });
    await listen(proxy,port);
    browser=await pw.chromium.launch(packaged?{
      executablePath:await packaged.executablePath(),
      args:[...packaged.args.filter(x=>!["--disable-web-security","--allow-running-insecure-content","--disable-site-isolation-trials"].includes(x)),"--no-proxy-server"],
    }:{headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-proxy-server"]});
    // This test certificate is temporary and loopback-only; public TLS is not tested.
    const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:820},locale:"th-TH"});
    const page=await context.newPage();
    const center=await context.newPage();
    const originalWidths=[320,390,768,1440];
    async function widths(surface, pageUnderTest=page) {
      for (const width of originalWidths) {
        await pageUnderTest.setViewportSize({width,height:820});
        assert.equal(await pageUnderTest.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,surface+" overflow at "+width);
        assert.equal(await pageUnderTest.locator("main").isVisible(),true,surface+" contents visible at "+width);
      }
      await pageUnderTest.setViewportSize({width:390,height:820});
    }
    let phase="seller store draft";
    try {
      async function login(c, target=page) {
        await target.getByLabel("อีเมล",{exact:true}).fill(c.email);
        await target.getByLabel("รหัสผ่าน",{exact:true}).fill(c.password);
        await target.getByRole("button",{name:"เข้าสู่ระบบ",exact:true}).click();
      }
      async function noTokenStorage(target=page) {
        assert.deepEqual(await target.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
      }
      await page.goto(sellerSite.origin);
      await login(seller.credentials);
      const storeName="ร้านทดสอบ "+randomUUID();
      const storeNameEdited=storeName+" ปรับปรุง";
      const decision="กรุณาเพิ่มรายละเอียดสินค้าของร้าน";
      await page.getByLabel("ชื่อร้านค้า",{exact:true}).fill(storeName);
      await page.getByLabel("คำอธิบายร้านค้า",{exact:true}).fill("ร้านทดสอบสำหรับการตรวจสอบใน staging");
      await page.getByRole("button",{name:"สร้างฉบับร่างร้านค้า",exact:true}).click();
      await page.getByText("สร้างฉบับร่างร้านค้าแล้ว",{exact:true}).waitFor();
      const storeId=await page.getByLabel("เลือกร้านค้า").inputValue();
      assert.match(storeId,/^[a-f\d-]{36}$/i);
      assert.equal(await page.getByLabel("ชื่อสินค้า").count(),0);
      await widths("Seller onboarding");
      await page.getByRole("button",{name:"ส่งคำขอเปิดร้าน",exact:true}).click();
      await page.getByText("ส่งคำขอเปิดร้านให้ VelCenter ตรวจสอบแล้ว",{exact:true}).waitFor();
      assert.equal(await page.getByLabel("ชื่อสินค้า").count(),0);
      phase="Center MFA and store rejection";
      await center.goto(adminSite.origin);
      await login(moderator.credentials,center);
      await center.getByLabel("รหัสจากแอปยืนยันตัวตน").fill(recoveryCode);
      await center.getByRole("button",{name:"ยืนยันรหัส"}).click();
      await center.getByRole("link",{name:"คิวเปิดร้าน",exact:true}).click();
      await center.getByRole("button",{name:new RegExp(storeName)}).click();
      await widths("Center store review",center);
      await center.getByLabel("เหตุผลการตรวจร้านค้า").fill(decision);
      await center.getByRole("button",{name:"ไม่อนุมัติร้านค้า",exact:true}).click();
      await center.getByText("ไม่อนุมัติร้านค้าและบันทึกเหตุผลแล้ว",{exact:true}).waitFor();
      phase="seller correction and resubmission";
      await page.getByRole("button",{name:"อัปเดตสถานะร้าน",exact:true}).click();
      await page.getByText(decision,{exact:false}).waitFor();
      await page.getByRole("button",{name:"แก้ไขข้อมูลร้านค้า",exact:true}).click();
      await page.getByLabel("ชื่อร้านค้า",{exact:true}).fill(storeNameEdited);
      await page.getByRole("button",{name:"บันทึกข้อมูลร้านค้า",exact:true}).click();
      await page.getByText("บันทึกข้อมูลร้านค้าแล้ว",{exact:true}).waitFor();
      assert.equal(await page.getByLabel("เลือกร้านค้า").inputValue(),storeId);
      await page.getByRole("button",{name:"ส่งตรวจสอบร้านอีกครั้ง",exact:true}).click();
      await page.getByText("ส่งคำขอเปิดร้านให้ VelCenter ตรวจสอบแล้ว",{exact:true}).waitFor();
      phase="Center store approval";
      await center.getByRole("button",{name:"โหลดคิวร้านค้าใหม่",exact:true}).click();
      await center.getByRole("button",{name:new RegExp(storeNameEdited)}).click();
      await center.getByLabel("เหตุผลการตรวจร้านค้า").fill("ตรวจสอบข้อมูลร้านที่แก้ไขแล้ว");
      await center.getByRole("button",{name:"อนุมัติร้านค้า",exact:true}).click();
      await center.getByText("อนุมัติร้านค้าแล้ว",{exact:true}).waitFor();
      await noTokenStorage(center);
      await page.getByRole("button",{name:"อัปเดตสถานะร้าน",exact:true}).click();
      await page.getByText("อนุมัติแล้ว",{exact:true}).waitFor();
      assert.equal(await page.getByLabel("เลือกร้านค้า").inputValue(),storeId);
      console.log("PASS Seller creates a store, Center with MFA rejects, Seller corrects and resubmits, Center approves");
      phase="new store product draft";
      const title="เบราว์เซอร์ทดสอบ "+randomUUID();
      await page.getByLabel("ชื่อสินค้า").fill(title);
      await page.getByLabel("รายละเอียด",{exact:true}).fill("ตรวจสอบผ่านหน้าร้านผู้ขายและ VelCenter จริง");
      await page.getByLabel("หมวดหมู่").selectOption("home");
      await page.getByLabel("รหัสสินค้า (SKU)").fill("QA-BROWSER");
      await page.getByLabel("ราคา (บาท)").fill("243.50");
      await page.getByLabel("จำนวนคงเหลือ").fill("3");
      await page.getByRole("button",{name:"เพิ่มตัวเลือกสินค้า",exact:true}).click();
      const secondVariant=page.getByRole("group",{name:"ตัวเลือกสินค้า 2",exact:true});
      await secondVariant.getByLabel("รหัสสินค้า (SKU)").fill("QA-BROWSER-2");
      await secondVariant.getByLabel("ราคา (บาท)").fill("279");
      await secondVariant.getByLabel("จำนวนคงเหลือ").fill("1");
      await page.getByRole("button",{name:"บันทึกฉบับร่าง"}).click();
      await page.getByText("บันทึกฉบับร่างแล้ว ยังไม่แสดงในหน้าร้าน").waitFor();
      await page.getByRole("button",{name:new RegExp(title)}).click();
      phase="edit saved product draft";
      await page.getByRole("button",{name:"แก้ไขข้อมูลสินค้า",exact:true}).click();
      await page.locator("textarea[name=description]").fill("ข้อความฉบับร่างหลังปรับปรุง");
      await page.getByRole("button",{name:"บันทึกข้อมูลสินค้า",exact:true}).click();
      await page.getByText("ข้อความฉบับร่างหลังปรับปรุง",{exact:true}).waitFor();
      phase="edit second draft SKU";
      await page.getByRole("button",{name:"แก้ไขราคาและสต็อก QA-BROWSER-2",exact:true}).click();
      const variantEditor=page.getByRole("form",{name:"ราคาและสต็อก QA-BROWSER-2",exact:true});
      await variantEditor.getByLabel("ราคา (บาท)").fill("249.25");
      await variantEditor.getByLabel("จำนวนคงเหลือ").fill("4");
      await variantEditor.getByRole("button",{name:"บันทึกราคาและสต็อก",exact:true}).click();
      await page.getByText("฿249.25 · คงเหลือ 4",{exact:true}).waitFor();
      await widths("Seller");
      await page.getByRole("button",{name:"ส่งตรวจสอบ"}).click();
      await page.getByText("ส่งให้ VelCenter ตรวจแล้ว ยังไม่เผยแพร่").waitFor();
      await noTokenStorage();
      await assertPublic(title,false);
      phase="Center product approval";
      await center.getByRole("link",{name:"คิวสินค้า",exact:true}).click();
      await center.getByRole("button",{name:new RegExp(title)}).click();
      await widths("Company",center);
      await center.getByLabel("เหตุผลการตรวจ").fill("ทดสอบผู้ตรวจสินค้าผ่านเบราว์เซอร์และ API จริง");
      await center.getByRole("button",{name:"อนุมัติและเผยแพร่"}).click();
      await center.getByText("อนุมัติและเผยแพร่สินค้าแล้ว").waitFor();
      await noTokenStorage(center);
      await assertPublic(title,true);
      phase="Center audit";
      const showAudit=()=>center.getByRole("link",{name:"ประวัติการตรวจ",exact:true}).click();
      await showAudit();
      await center.getByRole("heading",{name:"บันทึกการตรวจร้านและสินค้า",exact:true}).waitFor();
      const audit=center.getByRole("list",{name:"เหตุการณ์การตรวจสอบ"});
      await audit.getByText("อนุมัติและเผยแพร่สินค้า",{exact:true}).first().waitFor();
      await center.getByLabel("ประเภท",{exact:true}).selectOption("store");
      await center.getByRole("button",{name:"ค้นหาประวัติ",exact:true}).click();
      await audit.getByText("อนุมัติเปิดร้าน",{exact:true}).first().waitFor();
      assert.equal(await audit.getByText("อนุมัติและเผยแพร่สินค้า",{exact:true}).count(),0);
      await widths("Company audit",center);
      await center.getByRole("link",{name:"คิวสินค้า",exact:true}).click();
      await showAudit();
      await audit.getByText("อนุมัติและเผยแพร่สินค้า",{exact:true}).first().waitFor();
      console.log("PASS Center audit reads actual moderation events, filters to stores and reopens without stale filters");
      await center.reload();
      await center.getByRole("heading",{name:"เข้าสู่ระบบ"}).waitFor();
      phase="real seller inquiry";
      if(inquiry){
        const ask="สอบถามสินค้าที่เพิ่งเผยแพร่", reply="ร้านค้ายืนยันว่ามีสินค้า";
        const threadId=await inquiry.start(title,ask);
        await page.goto(sellerSite.origin);
        await login(seller.credentials);
        await page.getByLabel("เลือกร้านค้า").selectOption(storeId);
        await page.getByRole("button",{name:"ข้อความลูกค้า",exact:true}).click();
        await page.getByRole("heading",{name:"กล่องข้อความ",exact:true}).waitFor();
        await page.getByRole("button",{name:new RegExp(title)}).click();
        await page.getByText(ask,{exact:true}).waitFor();
        await page.getByLabel("ข้อความตอบกลับ").fill(reply);
        await page.getByRole("button",{name:"ส่งข้อความ",exact:true}).click();
        await page.getByText("ส่งข้อความแล้ว",{exact:true}).waitFor();
        await page.getByText(reply,{exact:true}).waitFor();
        await noTokenStorage();
        await widths("Seller inbox");
        await inquiry.assertReply(threadId,reply);
        console.log("PASS VelSeller browser replies to a real private inquiry and VelShop buyer API sees persisted reply");
      }
      if(orderScenario){
        phase="seller order dashboard / test order creation";
        const fixture=await orderScenario.create(title,storeId);
        const orderLookup=page.getByRole("button",{name:new RegExp(fixture.id.slice(0,8),"i")});
        await page.getByRole("button",{name:"คำสั่งซื้อ",exact:true}).click();
        await page.getByRole("heading",{name:"คำสั่งซื้อของร้าน",exact:true}).waitFor();
        await orderLookup.click();
        await page.getByText(title,{exact:true}).waitFor();
        await page.getByText("QA Express Carrier · Express",{exact:true}).waitFor();
        assert.equal(await page.getByRole("button",{name:/ยืนยันจัดส่ง|บันทึกชำระเงิน/}).count(),0);
        await widths("Seller orders");
        await noTokenStorage();
        phase="seller orders filtered by store and status";
        await page.getByLabel("เลือกร้านค้า").selectOption(orderScenario.otherOwnedStoreId);
        await page.getByText("ไม่พบคำสั่งซื้อในสถานะนี้",{exact:true}).waitFor();
        assert.equal(await orderLookup.count(),0);
        await page.getByLabel("เลือกร้านค้า").selectOption(storeId);
        await orderLookup.waitFor();
        await fixture.cancel();
        await page.getByRole("button",{name:"อัปเดตรายการ",exact:true}).click();
        await page.getByRole("navigation",{name:"กรองสถานะคำสั่งซื้อ"}).getByRole("button",{name:"ยกเลิกแล้ว",exact:true}).click();
        await orderLookup.waitFor();
        assert.match(await orderLookup.innerText(),/ยกเลิกแล้ว/);
        console.log("PASS real VelSeller opens its test parcel, sees buyer-selected carrier, separates stores and reflects buyer cancellation");
      }
      console.log("PASS real Seller browser create/submit and Company browser MFA/review/approve on HTTPS, 320/390/768/1440px, no stored tokens; public API visibility matched");
    } catch {
      // Playwright errors can include filled input values. Never print traces or their raw errors.
      throw new Error("role browser failed at "+phase);
    } finally {await context.close();}
  } finally {
    await browser?.close();
    proxy?.close();
    sites.forEach(x=>x.server.close());
  }
}
