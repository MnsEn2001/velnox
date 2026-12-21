// Synthetic browser contract checks. Never point this at a production origin.
const assert=require("node:assert/strict");
const path=require("node:path");
const http=require("node:http");
const fs=require("node:fs/promises");
const { chromium }=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const { sellerOut, adminOut, unconfiguredOut, chromiumModule }=process.env;
const fixtureOrigin="https://management.velnox.invalid";
const storeId="00000000-0000-4000-8000-000000000001",productId="00000000-0000-4000-8000-000000000002";
const draft={id:productId,storeId,title:"ตะกร้าฉบับร่าง",description:"คำอธิบายทดสอบ",category:"home",status:"draft",variants:[{id:"1",sku:"SKU-ONE",priceSatang:19925,stock:2}]};
async function serve(folder) {
  const server=http.createServer(async(req,res)=>{
    try {
      const requested=new URL(req.url,"http://127.0.0.1").pathname;
      const file=path.resolve(folder,"."+requested+(requested.endsWith("/")?"index.html":""));
      if (!file.startsWith(path.resolve(folder)+path.sep)) throw Error();
      const type={".js":"application/javascript",".css":"text/css",".html":"text/html; charset=utf-8",".ico":"image/x-icon"}[path.extname(file)]||"application/octet-stream";
      res.writeHead(200,{"content-type":type});res.end(await fs.readFile(file));
    }catch {res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  return {server,url:"http://127.0.0.1:"+server.address().port};
}
(async()=>{
  if(!sellerOut||!adminOut||!unconfiguredOut)throw Error("set sellerOut, adminOut and unconfiguredOut");
  const servers=await Promise.all([sellerOut,adminOut,unconfiguredOut].map(serve));
  const provider=chromiumModule?require(chromiumModule):null;
  const browser=await chromium.launch(provider?{
    executablePath:await provider.executablePath(),
    args:provider.args.filter(x=>!["--disable-web-security","--allow-running-insecure-content","--disable-site-isolation-trials"].includes(x)),
  }:{headless:true});
  try {
    const page=await browser.newPage({viewport:{width:390,height:820},locale:"th-TH"});
    await page.goto(servers[2].url);
    await page.getByRole("heading",{name:"ยังไม่เชื่อมต่อระบบจัดการ"}).waitFor();
    assert.equal(await page.locator("form").count(),0,"unconfigured must never present credentials form");
    let review=false,draftCreated=false,reviewed=false,loggedOut=false;
    await page.route(fixtureOrigin+"/**",async route=>{
      const req=route.request(),headers=req.headers(),url=new URL(req.url()),key=req.method()+" "+url.pathname;
      const cors={"access-control-allow-origin":headers.origin||"*","access-control-allow-headers":"Authorization, Content-Type","access-control-allow-methods":"GET, POST, OPTIONS"};
      const fulfill=(status,json)=>route.fulfill({status,headers:cors,json});
      if(req.method()==="OPTIONS"){await route.fulfill({status:204,headers:cors});return;}
      if(key==="POST /v1/auth/login"){
        const {email,password}= req.postDataJSON();
        assert.equal(password,"test-password-not-real");
        if(email==="moderator@example.invalid"){await fulfill(200,{mfaRequired:true,challengeToken:"local-fixture-challenge-value"});return;}
        await fulfill(200,{accessToken:"seller-fixture",refreshToken:"seller-refresh"});return;
      }
      if(key==="POST /v1/auth/mfa/verify"){
        assert.deepEqual(req.postDataJSON(),{challengeToken:"local-fixture-challenge-value",code:"246810"});
        await fulfill(200,{accessToken:"moderator-fixture",refreshToken:"moderator-refresh"});return;
      }
      if(key==="POST /v1/auth/logout"){assert.equal(req.postDataJSON().refreshToken,"seller-refresh");loggedOut=true;await fulfill(200,{ok:true});return;}
      if(url.pathname.startsWith("/v1/admin/")) assert.equal(headers.authorization,"Bearer moderator-fixture");
      if(url.pathname.startsWith("/v1/seller/")) assert.equal(headers.authorization,"Bearer seller-fixture");
      const prefix="/v1/seller/stores/"+storeId+"/products";
      switch(key){
        case "GET /v1/seller/stores":await fulfill(200,{items:[{id:storeId,name:"ร้านทดสอบ",status:"approved"}]});break;
        case "GET "+prefix:await fulfill(200,{items:draftCreated?[{...draft,status:review?"review":"draft"}]:[],nextCursor:null});break;
        case "POST "+prefix:
          assert.deepEqual(req.postDataJSON(),{title:draft.title,description:draft.description,category:"home",variants:[{sku:"SKU-ONE",priceSatang:19925,stock:2}]});
          draftCreated=true;await fulfill(201,draft);break;
        case "GET "+prefix+"/"+productId:await fulfill(200,draft);break;
        case "POST "+prefix+"/"+productId+"/submit":review=true;await fulfill(200,{...draft,status:"review"});break;
        case "GET /v1/admin/catalog/review":await fulfill(200,{items:review&&!reviewed?[{...draft,status:"review"}]:[],nextCursor:null});break;
        case "GET /v1/admin/catalog/products/"+productId+"/review":await fulfill(200,{...draft,status:"review"});break;
        case "POST /v1/admin/catalog/products/"+productId+"/review":
          assert.deepEqual(req.postDataJSON(),{action:"approve",reason:"ตรวจสอบตามข้อกำหนดแล้ว"});reviewed=true;await fulfill(200,{...draft,status:"published"});break;
        default:await fulfill(404,{});
      }
    });
    const login=async email=>{
      await page.getByLabel("อีเมล",{exact:true}).fill(email);
      await page.getByLabel("รหัสผ่าน",{exact:true}).fill("test-password-not-real");
      await page.getByRole("button",{name:"เข้าสู่ระบบ",exact:true}).click();
    };
    await page.goto(servers[0].url);
    await login("seller@example.invalid");
    await page.getByLabel("เลือกร้านค้า").selectOption(storeId);
    await page.getByLabel("ชื่อสินค้า").fill(draft.title);
    await page.getByLabel("รายละเอียด",{exact:true}).fill(draft.description);
    await page.getByLabel("หมวดหมู่").selectOption("home");
    await page.getByLabel("รหัสสินค้า (SKU)").fill("sku-one");
    await page.getByLabel("ราคา (บาท)").fill("199.25");
    await page.getByLabel("จำนวนคงเหลือ").fill("2");
    await page.getByRole("button",{name:"บันทึกฉบับร่าง"}).click();
    await page.getByText("บันทึกฉบับร่างแล้ว ยังไม่แสดงในหน้าร้าน").waitFor();
    await page.getByRole("button",{name:/ตะกร้าฉบับร่าง/}).click();
    await page.getByRole("button",{name:"ส่งตรวจสอบ"}).click();
    await page.getByText("ส่งให้ VelCenter ตรวจแล้ว ยังไม่เผยแพร่").waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,"seller layout overflows");
    assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
    const logoutResponse=page.waitForResponse(resp=>resp.url().endsWith("/v1/auth/logout"));
    await page.getByRole("button",{name:"ออกจากระบบ"}).click();
    await page.getByRole("heading",{name:"เข้าสู่ระบบ"}).waitFor();
    await logoutResponse;
    assert.equal(loggedOut,true);
    await page.goto(servers[1].url);
    await login("moderator@example.invalid");
    await page.getByLabel("รหัสจากแอปยืนยันตัวตน").fill("246810");
    await page.getByRole("button",{name:"ยืนยันรหัส"}).click();
    await page.getByRole("button",{name:/ตะกร้าฉบับร่าง/}).click();
    await page.getByLabel("เหตุผลการตรวจ").fill("ตรวจสอบตามข้อกำหนดแล้ว");
    await page.getByRole("button",{name:"อนุมัติและเผยแพร่"}).click();
    await page.getByText("อนุมัติและเผยแพร่สินค้าแล้ว").waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,"admin layout overflows");
    assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
    assert.equal(reviewed,true);
    await page.reload();
    await page.getByRole("heading",{name:"เข้าสู่ระบบ"}).waitFor();
    console.log("Verified unconfigured gate; seller login, draft and submit; moderator MFA, queue, detail and approval; no persistent token storage; both layouts at 390px.");
  } finally {await browser.close();servers.forEach(x=>x.server.close());}
})().catch(error=>{console.error(error);process.exit(1);});
