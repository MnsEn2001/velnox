// Smoke the actual Velnox public Pages aliases, never inject HTML or credentials.
const assert=require("node:assert/strict");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const sites=[
  ["VelShop","https://velshop.pages.dev/","ช้อปในแบบของคุณ"],
  ["VelSeller","https://velseller.pages.dev/","ยังไม่เชื่อมต่อระบบจัดการ"],
  ["VelCenter","https://velcenter.pages.dev/","ภาพรวมการตรวจสินค้า"],
];
(async()=>{
  const proxy=process.env.SHOP_QA_BROWSER_PROXY;
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,...(proxy?{proxy:{server:proxy}}:{})});
  try{
    const context=await browser.newContext({locale:"th-TH",serviceWorkers:"block"});
    const page=await context.newPage();
    page.setDefaultTimeout(30000);
    for(const [name,url,label] of sites){
      const errors=[];
      const handler=e=>errors.push(e.message);
      page.on("pageerror",handler);
      for(const [width,height] of [[320,680],[390,844],[768,1024],[1440,900]]){
        await page.setViewportSize({width,height});
        const response=await page.goto(url,{waitUntil:"domcontentloaded"});
        assert.equal(response?.status(),200,name+" HTTPS status");
        await page.getByRole("heading",{name:label,exact:true}).waitFor();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,name+" overflow "+width);
        assert.equal(await page.locator('input[type="password"]').count(),0,name+" public credentials must stay closed");
        if(name==="VelShop"){
          await page.locator(".tile").first().waitFor();
          assert.equal(await page.getByRole("navigation",{name:"เมนูหลัก"}).getByRole("link").count(),5);
        }else if(name==="VelSeller"){
          await page.getByRole("heading",{name:"เริ่มขายบน Velnox",exact:true}).waitFor();
          assert.equal(await page.getByRole("navigation",{name:"เมนูผู้ขาย"}).count(),0);
        }else if(name==="VelCenter"){
          await page.getByRole("link",{name:"คิวเปิดร้าน",exact:true}).click();
          await page.getByRole("heading",{name:"ยังไม่เชื่อมต่อระบบจัดการ",exact:true}).waitFor();
          assert.equal(await page.locator('input[type="password"]').count(),0);
          assert(await page.getByRole("navigation",{name:"เมนู VelCenter"}).isVisible());
          await page.getByRole("link",{name:"คู่มือการตรวจ",exact:true}).click();
          await page.getByRole("heading",{name:"ก่อนเผยแพร่สินค้า",exact:true}).waitFor();
        }
      }
      page.off("pageerror",handler);
      assert.deepEqual(errors,[],name+" browser errors");
      console.log("PASS "+name+" public Pages, 320/390/768/1440, no public password form");
    }
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
