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
  assert.match(shop, /^https:\/\/velnox-shop-next-staging(-[a-z0-9]+)?\.pages\.dev$/);
  assert.match(api || "", /^https:\/\/velnox-catalog-next-staging\.[a-z0-9-]+\.workers\.dev$/);
  const proxy = process.env.SHOP_QA_BROWSER_PROXY;
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_EXECUTABLE || undefined, ...(proxy ? {proxy:{server:proxy}} : {}) });
  try {
    const context = await browser.newContext({ serviceWorkers:"block" });
    await context.route(shop + "/**", async route => {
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
    const tile = page.getByRole("button", {name:new RegExp(sample.title.split(" ")[0])});
    const dialog = page.getByRole("dialog", {name:sample.title, exact:true});
    const search = page.getByRole("textbox", {name:"ค้นหาสินค้า"});
    for (const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      await page.goto(shop);
      await tile.waitFor();
      await tile.scrollIntoViewIfNeeded();
      await page.waitForFunction(url => Array.from(document.querySelectorAll(".tile img")).some(img=>img.src===url&&img.complete&&img.naturalWidth>0), sample.imageUrl);
      assert(await page.locator("html").evaluate(fits), "page overflow at " + width);
      assert(await search.isVisible());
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
      const price = new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB",maximumFractionDigits:2,minimumFractionDigits:0}).format(choice.priceSatang/100);
      await page.getByText("ยอดสินค้า " + price,{exact:true}).waitFor();
      assert(await page.locator("html").evaluate(fits), "cart overflow at " + width);
      assert.equal(await page.getByText("ทดลองเลือกขนส่ง").count(), 0);
      assert.equal(await page.getByRole("link",{name:"บัญชี",exact:true}).count(),0);
      console.log(width+"×"+height+": live catalog, image, variant, keyboard close and local cart");
    }
    await search.fill("nothing-velnox-check");
    await page.getByText("ไม่พบสินค้าในหมวดหรือคำค้นนี้",{exact:true}).waitFor();
    await search.fill("Metro Carry");
    await tile.waitFor();
    assert.deepEqual(writes,[]);
    assert.deepEqual(pageErrors,[]);
    console.log("PASS: live search empty and recovery, CORS allowed, account/checkout disabled, no write requests");
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
