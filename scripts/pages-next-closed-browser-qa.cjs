// Render the actual staging exports. No live servers, API responses or credentials.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { readFile, stat } = require("node:fs/promises");
const path = require("node:path");
const apps = {
  shop: ["storefront-web", [["/account","เว็บไซต์นี้ยังไม่เชื่อม API บัญชี"],["/checkout","ยังไม่เชื่อมต่อระบบตะกร้าบัญชี"]]],
  seller: ["seller-web", [["/","ยังไม่เชื่อมต่อระบบจัดการ"]]],
  center: ["admin-web", [["/","ยังไม่เชื่อมต่อระบบจัดการ"]]],
};
const mime = {".html":"text/html; charset=utf-8",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".png":"image/png",".ico":"image/x-icon",".txt":"text/plain",".woff2":"font/woff2"};
async function run() {
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
  try {
    const ctx=await browser.newContext({serviceWorkers:"block"});
    const unexpected=[];
    await ctx.route("**/*",async route => {
      const u=new URL(route.request().url());
      const site=u.hostname.split(".")[0];
      if (!Object.hasOwn(apps,site) || u.origin !== "https://"+site+".pages-qa.invalid" || !["GET","HEAD"].includes(route.request().method())) {
        unexpected.push(route.request().method()+" "+u.origin+u.pathname);
        return route.abort();
      }
      const out=path.resolve(__dirname,"../apps",apps[site][0],"out");
      const file=path.resolve(out,"."+decodeURIComponent(u.pathname));
      assert(file===out || file.startsWith(out+path.sep));
      for(const f of [file,path.join(file,"index.html"),file+".html"]){
        if (!f.startsWith(out+path.sep) || !(await stat(f).catch(()=>null))?.isFile()) continue;
        return route.fulfill({body:route.request().method()==="HEAD" ? "" : await readFile(f),contentType:mime[path.extname(f)] || "application/octet-stream"});
      }
      return route.fulfill({status:404});
    });
    const page=await ctx.newPage();
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    for(const [site,[,paths]] of Object.entries(apps)){
      for(const [url,message] of paths){
        for(const width of [320,768,1440]){
          await page.setViewportSize({width,height:760});
          const result=await page.goto("https://"+site+".pages-qa.invalid"+url);
          assert.equal(result.status(),200);
          await page.getByText(message,{exact:site!=="shop"||url!=="/account"}).waitFor();
          assert.equal(await page.locator("form,input[type=password],input[type=email]").count(),0,site+url+" exposed a form");
          assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),site+url+" horizontal overflow at "+width);
        }
        console.log(site+url+": closed at 320, 768 and 1440 CSS px");
      }
    }
    assert.deepEqual(unexpected,[],"closed screens attempted backend access");
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
