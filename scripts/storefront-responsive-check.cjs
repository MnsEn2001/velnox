// UI test uses responses captured from the staging API. Live CORS, database
// permissions, and checkout boundaries are separately verified against HTTPS.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const chromiumLib = process.env.CHROMIUM_PACKAGE ? require(process.env.CHROMIUM_PACKAGE) : null;
const limit = (element) => element.scrollWidth <= element.clientWidth + 1;
async function run() {
  const from = (name) => JSON.parse(readFileSync(process.env.CATALOG_SNAPSHOTS + "/" + name, "utf8"));
  const list = from("list.json"), detail = from("detail.json"), none = from("empty.json");
  assert(list.items.some(x => x.id === detail.id));
  assert(detail.variants.some(x => x.available));
  assert.equal(none.items.length, 0);
  const args = chromiumLib ? chromiumLib.args.filter(x => !["--disable-web-security","--allow-running-insecure-content","--disable-site-isolation-trials"].includes(x)) : [];
  const browser = await chromium.launch({ ...(chromiumLib ? {executablePath:await chromiumLib.executablePath()} : {}),args:[...args,"--no-proxy-server"] });
  try {
    const context=await browser.newContext({viewport:{width:320,height:640}}), p=await context.newPage();
    const webOrigin = process.env.SHOP_LOCAL_ORIGIN || "http://127.0.0.1:18889";
    p.setDefaultTimeout(8000);
    const actual={list, detail, none};
    let injectFailure=false;
    await p.route("**/v1/catalog/products**",route => {
      const u=new URL(route.request().url());
      const body=injectFailure?{error:"catalog_unavailable"}:u.pathname.endsWith("/products")?(u.searchParams.has("q")?actual.none:actual.list):actual.detail;
      return route.fulfill({status:injectFailure?503:200,headers:{"access-control-allow-origin":webOrigin,"content-type":"application/json"},json:body});
    });
    const sizes=[[320,640],[360,800],[390,844],[430,932],[768,1024],[844,390],[1024,768],[1440,900]];
    for (const [width,height] of sizes) {
      await p.setViewportSize({width,height});
      await p.goto(webOrigin);
      await p.getByRole("button",{name:/Metro Carry/}).waitFor();
      assert(await p.locator("html").evaluate(limit),"page overflow "+width);
      const control=p.getByRole("textbox",{name:"ค้นหาสินค้า"});
      assert(await control.isVisible(),"search hidden "+width);
      await p.getByRole("button",{name:/Metro Carry/}).click();
      const dialog=p.getByRole("dialog");
      await dialog.getByRole("radio").first().waitFor();
      assert(await dialog.evaluate(limit),"dialog overflow "+width);
      if (process.env.SHOP_SCREENSHOTS && [320,390,1440].includes(width)) {
        await p.screenshot({path:process.env.SHOP_SCREENSHOTS+"/VelShop-detail-"+width+".png"});
      }
      await p.keyboard.press("Escape");
      assert.equal(await dialog.isVisible(),false);
      await p.getByRole("button",{name:/Metro Carry/}).click();
      await dialog.getByRole("button",{name:"เพิ่มลงตะกร้า"}).click();
      await p.getByText(/ยอดสินค้า ฿459/).waitFor();
      assert(await p.locator("html").evaluate(limit),"cart overflow "+width);
      assert.equal(await p.getByText("ทดลองเลือกขนส่ง").count(),0);
      console.log(width+"×"+height+": search visible, detail dialog, key close, real captured variant/cart price, no overflow");
    }
    await p.getByRole("textbox",{name:"ค้นหาสินค้า"}).fill("nothing-velnox-check");
    await p.getByText("ไม่พบสินค้าในหมวดหรือคำค้นนี้",{exact:true}).waitFor();
    injectFailure=true;
    await p.reload();
    await p.getByText("ยังโหลดสินค้าไม่ได้",{exact:true}).waitFor();
    assert.equal(await p.getByRole("button",{name:/Metro Carry/}).count(),0);
    injectFailure=false;
    await p.getByRole("button",{name:"ลองใหม่",exact:true}).click();
    await p.getByRole("button",{name:/Metro Carry/}).waitFor();
    console.log("Empty/error/retry verified; no demonstration products on failure");
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1});
