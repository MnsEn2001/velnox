// UI integration against a running, local Workerd/PostgreSQL/R2 test instance.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFile,stat} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import path from "node:path";
const require=createRequire(import.meta.url);
const output=fileURLToPath(new URL("../apps/storefront-web/out",import.meta.url));
const types={".html":"text/html; charset=utf-8",".txt":"text/plain",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".png":"image/png",".ico":"image/x-icon"};

export async function testPrivatePhotosInBrowser({worker,webOrigin,workerOrigin,users,png}){
  assert.equal(webOrigin,"https://velnox-shop-staging.pages.dev");
  assert.equal(workerOrigin,"https://buyer-edge.test");
  assert.equal(users.length,2);
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
  try{
    const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:"block"});
    const errors=[];
    await context.route("**/*",async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin===webOrigin&&["GET","HEAD"].includes(req.method())){
        const candidate=path.resolve(output,"."+decodeURIComponent(u.pathname));
        assert(candidate===output||candidate.startsWith(output+path.sep));
        for(const f of [candidate,path.join(candidate,"index.html"),candidate+".html"]){
          if(!f.startsWith(output+path.sep)||!(await stat(f).catch(()=>null))?.isFile())continue;
          return route.fulfill({body:req.method()==="HEAD"?"":await readFile(f),contentType:types[path.extname(f)]||"application/octet-stream"});
        }
        return route.fulfill({status:404});
      }
      if(u.origin===workerOrigin){
        assert.match(u.pathname,/^\/v1\/(auth\/(login|logout)|buyer\/account(?:\/private-photos\/(avatar|cover))?)$/);
        const header=await req.allHeaders();
        const r=await worker.dispatchFetch(req.url(),{
          method:req.method(),headers:{
            origin:webOrigin,"cf-connecting-ip":"192.0.2.110",
            ...Object.fromEntries(["authorization","content-type","access-control-request-method","access-control-request-headers"].filter(k=>header[k]).map(k=>[k,header[k]])),
          },...(req.postDataBuffer()?{body:req.postDataBuffer()}:{}),
        });
        return route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:r.body?Buffer.from(await r.arrayBuffer()):""});
      }
      errors.push("unexpected origin "+u.origin);
      return route.abort();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror",e=>errors.push(e.name));
    await page.goto(webOrigin+"/account");
    const heading=page.getByRole("heading",{name:"รูปโปรไฟล์และรูปปก (ทดสอบ)",exact:true});
    assert.equal(await heading.count(),0);
    async function signIn(user){
      await page.getByLabel("อีเมล",{exact:true}).fill(user.email);
      await page.getByLabel("รหัสผ่าน",{exact:true}).fill(user.password);
      await page.getByRole("button",{name:"เข้าสู่ระบบ",exact:true}).click();
      await heading.waitFor();
    }
    const signOut=async()=>{
      await page.getByRole("button",{name:"ออกจากระบบ",exact:true}).click();
      await page.getByRole("heading",{name:"เข้าสู่ระบบผู้ซื้อ",exact:true}).waitFor();
      assert.equal(await heading.count(),0);
    };
    const click=async name=>page.getByRole("button",{name,exact:true}).click();
    await signIn(users[0]);
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:844});
      assert(await page.locator("html").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"account overflow at "+width);
    }
    for(const label of ["รูปโปรไฟล์","รูปปก"]){
      await page.getByLabel("เลือกไฟล์"+label,{exact:true}).setInputFiles({name:"qa.png",mimeType:"image/png",buffer:png});
      await click("อัปโหลด"+label);
      await page.getByText("จัดเก็บ"+label+"แบบส่วนตัวแล้ว",{exact:true}).waitFor();
    }
    assert.equal(await page.locator(".buyer-photos img").count(),0);
    await signOut();
    await signIn(users[1]);
    await click("ตรวจไฟล์รูปโปรไฟล์");
    await page.getByText("ยังไม่มีไฟล์",{exact:true}).waitFor();
    assert.equal(await page.getByRole("button",{name:"ลบรูปโปรไฟล์",exact:true}).count(),0);
    await signOut();
    await signIn(users[0]);
    await click("ตรวจไฟล์รูปโปรไฟล์");
    await page.getByText("มีไฟล์ที่เก็บแบบส่วนตัว",{exact:true}).waitFor();
    await click("ลบรูปโปรไฟล์");
    await click("ยืนยันลบรูปโปรไฟล์");
    await page.getByText("ลบรูปโปรไฟล์แล้ว",{exact:true}).waitFor();
    await click("ตรวจไฟล์รูปโปรไฟล์");
    await page.getByText("ยังไม่มีไฟล์",{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log("PASS browser -> local Workerd + PostgreSQL/R2: login, avatar and cover upload, logout, second-account isolation, owner delete, 4 viewports; no raw inline images");
  }finally{await browser.close();}
}
