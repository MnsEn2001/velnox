// Browser-e2e: only the Pages HTML/assets are served from the local build.
// All catalog requests and R2 image loads must reach the actual staging Worker.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { readFile, stat } = require("node:fs/promises");
const path = require("node:path");
const app = path.resolve(__dirname, "../apps/storefront-web/out");
const shop = process.env.VELNOX_NEXT_SHOP_ORIGIN || "https://velnox-shop-next-staging.pages.dev";
const api = process.env.VELNOX_NEXT_CATALOG_URL;
const types = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".svg":"image/svg+xml", ".png":"image/png", ".ico":"image/x-icon", ".woff2":"font/woff2", ".txt":"text/plain", ".webmanifest":"application/manifest+json" };
const sizes = [[320,640],[390,844],[768,1024],[844,390],[1440,900]];
function fits(el) { return el.scrollWidth <= el.clientWidth + 1; }
async function run() {
  assert.match(shop, /^https:\/\/(velshop|velnox-shop-next-staging(-[a-z0-9]+)?)\.pages\.dev$/);
  assert.match(api || "", /^https:\/\/(velnox-api|velnox-catalog-next-staging)\.[a-z0-9-]+\.workers\.dev$/);
  const proxy = process.env.SHOP_QA_BROWSER_PROXY;
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_EXECUTABLE || undefined, ...(proxy ? {proxy:{server:proxy}} : {}) });
  try {
    const context = await browser.newContext({ serviceWorkers:"block" });
    if(process.env.VELNOX_QA_LIVE_PAGES!=="1")await context.route(shop + "/**", async route => {
      // Fulfill no external request, regardless of host or response status.
      const u = new URL(route.request().url());
      assert.equal(u.origin, shop);
      const name = path.resolve(app, "." + decodeURIComponent(u.pathname));
      assert(name === app || name.startsWith(app + path.sep));
      for (const candidate of [name, path.join(name, "index.html"), name + ".html"]) {
        if (!(await stat(candidate).catch(() => null))?.isFile()) continue;
        return route.fulfill({ body:await readFile(candidate), contentType:types[path.extname(candidate)] || "application/octet-stream" });
      }
      return route.fulfill({status:404});
    });
    await context.grantPermissions(["clipboard-read","clipboard-write"],{origin:shop});
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const writes = [];
    const pageErrors = [];
    page.on("pageerror", e => pageErrors.push(e.message));
    page.on("requestfailed", r => { if (r.url().startsWith(api + "/")) console.error("Catalog browser failure:", new URL(r.url()).pathname, r.failure()?.errorText); });
    page.on("response", r => { if (r.url().startsWith(api + "/") && !r.ok()) console.error("Catalog HTTP:", r.status(), new URL(r.url()).pathname); });
    page.on("request", r => {
      if (new URL(r.url()).origin === api && !["GET","OPTIONS"].includes(r.method())) writes.push(r.method());
    });
    const list = page.waitForResponse(r => r.url().startsWith(api + "/v1/catalog/products?limit=24") && r.ok());
    await page.goto(shop);
    const response = await list;
    assert.equal(response.headers()["access-control-allow-origin"], shop);
    const {items} = await response.json();
    assert.equal(items.length, 6);
    const sample = items.find(p => p.title.includes("Metro Carry"));
    assert.ok(sample && sample.available);
    assert.equal(new URL(sample.imageUrl).origin,api);
    const tile = page.locator(".grid .tile").filter({hasText:sample.title});
    const dialog = page.getByRole("dialog", {name:sample.title, exact:true});
    const search = page.getByRole("textbox", {name:"ค้นหาสินค้า"});
    for (const [index,[width,height]] of sizes.entries()) {
      await page.setViewportSize({width,height});
      await page.goto(shop);
      await tile.waitFor();
      await tile.scrollIntoViewIfNeeded();
      await page.waitForFunction(url => Array.from(document.querySelectorAll(".tile img")).some(img=>img.src===url&&img.complete&&img.naturalWidth>0), sample.imageUrl);
      assert(await page.locator("html").evaluate(fits), "page overflow at " + width);
      assert(await search.isVisible());
      assert(await page.getByRole("navigation",{name:"หมวดสินค้า"}).isVisible());
      assert(await page.getByRole("button",{name:/เปิดสินค้าแนะนำ/}).first().isVisible());
      if(process.env.VELNOX_QA_CAPTURE_DIR&&[390,1440].includes(width)) {
        await page.evaluate(()=>window.scrollTo(0,0));
        await page.screenshot({path:path.join(process.env.VELNOX_QA_CAPTURE_DIR,"velshop-"+width+".png"),animations:"disabled"});
      }
      const product = page.waitForResponse(r => r.url() === api + "/v1/catalog/products/" + sample.id && r.ok());
      await tile.click();
      const {variants} = await (await product).json();
      const choice = variants.find(v => v.available);
      assert.ok(choice);
      await dialog.getByRole("radio", {name:new RegExp(choice.sku)}).check();
      assert(await dialog.evaluate(fits), "dialog overflow at " + width);
      await page.keyboard.press("Escape");
      await dialog.waitFor({state:"hidden"});
      await tile.click();
      await dialog.getByRole("radio", {name:new RegExp(choice.sku)}).check();
      await dialog.getByRole("button", {name:"เพิ่มลงตะกร้า",exact:true}).click();
      await page.getByText(/^เพิ่มลงตะกร้าแล้ว:/).waitFor();
      await page.getByRole("navigation",{name:"เมนูหลัก"}).getByRole("link",{name:/^ตะกร้า/}).click();
      const price = new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB",maximumFractionDigits:2,minimumFractionDigits:0}).format(choice.priceSatang*(index+1)/100);
      await page.getByText("ยอดสินค้าโดยประมาณ " + price,{exact:true}).waitFor();
      assert(await page.locator("html").evaluate(fits), "cart overflow at " + width);
      assert.equal(await page.getByText("ทดลองเลือกขนส่ง").count(), 0);
      assert.equal(await page.getByRole("link",{name:"บัญชี",exact:true}).count(),0);
      const nav=page.getByRole("navigation",{name:"เมนูหลัก"});
      assert.equal(await nav.getByRole("link").count(),5);
      for(const [name, heading] of [["ตลาด","ตลาด"],["ข้อความ","ข้อความ"],["โปรไฟล์","โปรไฟล์"]]){
        await nav.getByRole("link",{name,exact:true}).click();
        await page.getByRole("heading",{name:heading,exact:true,level:1}).waitFor();
        assert.equal(await nav.getByRole("link",{name,exact:true}).getAttribute("aria-current"),"page");
        assert(await page.locator("html").evaluate(fits), name+" overflow at "+width);
      }
      if(process.env.VELNOX_QA_CAPTURE_DIR&&[390,1440].includes(width))
        await page.screenshot({path:path.join(process.env.VELNOX_QA_CAPTURE_DIR,"profile-"+width+".png"),animations:"disabled"});
      console.log(width+"×"+height+": live catalog, image, variant, keyboard close and local cart");
    }
    await page.setViewportSize({width:390,height:844});
    const direct = new URL(shop);
    direct.searchParams.set("product",sample.id);
    const detailPath = api + "/v1/catalog/products/" + sample.id;
    const directDetail = page.waitForResponse(r => r.url() === detailPath && r.ok());
    await page.goto(direct.href);
    await directDetail;
    await dialog.getByRole("button",{name:"คัดลอกลิงก์สินค้า"}).click();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),direct.href);
    await page.reload();
    await dialog.getByRole("button",{name:"คัดลอกลิงก์สินค้า"}).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"hidden"});
    assert.equal(new URL(page.url()).searchParams.has("product"),false);
    await tile.click();
    assert.equal(new URL(page.url()).searchParams.get("product"),sample.id);
    await page.goBack();
    await dialog.waitFor({state:"hidden"});
    await page.goForward();
    await dialog.getByRole("button",{name:"คัดลอกลิงก์สินค้า"}).waitFor();
    const miss="f1d9a001-a98c-414a-96b6-a59343ebf123";
    direct.searchParams.set("product",miss);
    const notFound = page.waitForResponse(r => r.url() === api + "/v1/catalog/products/" + miss && r.status()===404);
    await page.goto(direct.href);
    await notFound;
    await page.getByRole("dialog",{name:"ไม่พบสินค้านี้"}).waitFor();
    await page.getByRole("button",{name:"ปิดรายละเอียด"}).click();
    await tile.waitFor();
    await search.fill("nothing-velnox-check");
    await page.getByText("ไม่พบสินค้าที่ตรงตัวกรอง",{exact:true}).waitFor();
    await search.fill("Metro Carry");
    await tile.waitFor();
    const emptyCategory=page.waitForResponse(r=>r.url().startsWith(api+"/v1/catalog/products?")&&
      new URL(r.url()).searchParams.get("category")==="home"&&
      new URL(r.url()).searchParams.get("q")==="Metro Carry"&&r.ok());
    await page.getByRole("button",{name:"บ้านและไลฟ์สไตล์",exact:true}).click();
    assert.deepEqual((await (await emptyCategory).json()).items,[]);
    await page.getByRole("button",{name:"ล้างตัวกรอง",exact:true}).click();
    await tile.waitFor();
    const homeCategory=page.waitForResponse(r=>r.url().startsWith(api+"/v1/catalog/products?")&&
      new URL(r.url()).searchParams.get("category")==="home"&&
      !new URL(r.url()).searchParams.has("q")&&r.ok());
    await page.getByRole("button",{name:"บ้านและไลฟ์สไตล์",exact:true}).click();
    const homes=(await (await homeCategory).json()).items;
    assert(homes.length>=2&&homes.every(x=>x.category==="home"));
    await page.locator(".grid .tile").first().waitFor();
    assert.equal(await tile.count(),0);
    await page.getByLabel("จัดเรียงสินค้า").selectOption("high");
    const mostExpensive=[...homes].sort((a,b)=>b.priceSatang-a.priceSatang)[0];
    assert((await page.locator(".grid .tile").first().innerText()).includes(mostExpensive.title));
    await page.getByRole("button",{name:"ทั้งหมด",exact:true}).click();
    await tile.waitFor();
    const nav=page.getByRole("navigation",{name:"เมนูหลัก"});
    await nav.getByRole("link",{name:"ตลาด",exact:true}).click();
    await page.getByRole("button",{name:"ตัวกรอง",exact:true}).click();
    await page.getByRole("radio",{name:"ต่ำกว่า ฿200",exact:true}).check();
    assert.equal(await tile.count(),0,"market price band excludes expensive item");
    await page.getByRole("button",{name:"รีเซ็ตตัวกรองราคาและสต็อก"}).click();
    await tile.waitFor();
    await page.getByRole("button",{name:"รายการโปรด "+sample.title,exact:true}).click();
    await tile.click();
    await dialog.getByRole("button",{name:"บันทึกแล้ว",exact:true}).waitFor();
    await page.keyboard.press("Escape");
    await nav.getByRole("link",{name:"ข้อความ",exact:true}).click();
    await page.getByText(/บันทึกรายการโปรด · /).waitFor();
    await page.getByText("ยังไม่เปิดส่งข้อความระหว่างผู้ซื้อกับร้านค้าบนเว็บทดสอบ").waitFor();
    await nav.getByRole("link",{name:"โปรไฟล์",exact:true}).click();
    await page.getByRole("button",{name:/รายการโปรด/}).click();
    await page.reload();
    await page.getByRole("button",{name:new RegExp(sample.title+" เปิดดู")}).click();
    await dialog.getByRole("button",{name:"บันทึกแล้ว",exact:true}).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button",{name:"‹ โปรไฟล์"}).click();
    await page.getByRole("button",{name:/ตั้งค่า/}).click();
    await page.getByRole("checkbox",{name:/แสดงสินค้าแบบกะทัดรัด/}).check();
    await page.reload();
    await page.getByRole("heading",{name:"ตั้งค่า",exact:true}).waitFor();
    assert(await page.getByRole("checkbox",{name:/แสดงสินค้าแบบกะทัดรัด/}).isChecked());
    await nav.getByRole("link",{name:"หน้าแรก",exact:true}).click();
    await page.getByRole("heading",{name:"ช้อปในแบบของคุณ"}).waitFor();
    await page.getByRole("button",{name:"ประกาศ 2",exact:true}).click();
    await page.getByRole("heading",{name:"เปิดแค็ตตาล็อก VelShop"}).waitFor();
    await page.getByRole("button",{name:"ประกาศ 1",exact:true}).click();
    assert.equal(await page.locator(".velshop").getAttribute("data-compact"),"true");
    await page.goBack();
    await page.getByRole("button",{name:"ล้างข้อมูลในเบราว์เซอร์",exact:true}).click();
    await page.getByRole("button",{name:"ยกเลิก",exact:true}).click();
    assert(await page.getByRole("checkbox",{name:/แสดงสินค้าแบบกะทัดรัด/}).isChecked());
    await page.getByRole("button",{name:"ล้างข้อมูลในเบราว์เซอร์",exact:true}).click();
    await page.getByRole("button",{name:"ยืนยันล้างข้อมูล",exact:true}).click();
    await page.getByText("ล้างข้อมูลในเบราว์เซอร์นี้แล้ว").waitFor();
    await nav.getByRole("link",{name:"ตะกร้า",exact:true}).click();
    await page.getByText("ยังไม่มีสินค้าในตะกร้า").waitFor();
    assert.equal(new URL(page.url()).searchParams.get("tab"),"cart");
    await page.goto(shop+"/?tab=messages");
    await page.getByRole("button",{name:"เปิดตลาด"}).waitFor();
    assert.deepEqual(writes,[]);
    assert.deepEqual(pageErrors,[]);
    console.log("PASS: legacy announcement, favorites on card, market price filter, product links, browser history, live search/categories, closed account/checkout");
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
