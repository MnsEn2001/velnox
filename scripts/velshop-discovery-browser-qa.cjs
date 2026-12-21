// Verify browser history, filtering and pagination against an isolated synthetic catalog.
const assert=require("node:assert/strict");
const {spawn}=require("node:child_process");
const {once}=require("node:events");
const {readFile}=require("node:fs/promises");
const {createServer}=require("node:http");
const {extname,resolve,sep}=require("node:path");
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||"playwright");
const packagedModule=process.env.VELNOX_QA_CHROMIUM_MODULE?require(process.env.VELNOX_QA_CHROMIUM_MODULE):null;
const packaged=packagedModule?.default??packagedModule;
const out=resolve("apps/storefront-web/out");
const types={".html":"text/html; charset=utf-8",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".txt":"text/plain"};
const id=n=>"d0000000-0000-4000-8000-"+String(n).padStart(12,"0");
const products=Array.from({length:26},(_,i)=>({
  id:id(i+1),title:"ชา QA "+String(i+1).padStart(2,"0"),priceSatang:9900+i*100,category:"home",storeName:"ร้านทดสอบ",available:true,
}));
let secondHits=0;
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,"http://127.0.0.1");
    if(url.pathname==="/v1/catalog/products"){
      const q=url.searchParams.get("q")??"", category=url.searchParams.get("category"), cursor=url.searchParams.get("cursor");
      if((q&&!products[0].title.includes(q))||(category&&category!=="home"))return json(res,200,{items:[],nextCursor:null});
      if(cursor===id(24)){
        if(++secondHits===1)return json(res,503,{error:"synthetic retry fixture"});
        return json(res,200,{items:products.slice(23),nextCursor:null});
      }
      return json(res,200,{items:products.slice(0,24),nextCursor:id(24)});
    }
    const match=url.pathname.match(/^\/v1\/catalog\/products\/([0-9a-f-]+)$/);
    if(match){
      const product=products.find(x=>x.id===match[1]);
      if(!product)return json(res,404,{error:"not found"});
      return json(res,200,{...product,description:"รายละเอียดสำหรับทดสอบ",variants:[
        {id:id(100),sku:"QA สินค้ามีสต็อก",priceSatang:product.priceSatang,available:true},
        {id:id(101),sku:"QA สินค้าหมด",priceSatang:product.priceSatang,available:false},
      ]});
    }
    const target=resolve(out,"."+url.pathname+(url.pathname.endsWith("/")?"index.html":""));
    if(!target.startsWith(out+sep))return res.writeHead(404).end();
    const body=await readFile(target);
    return res.writeHead(200,{"content-type":types[extname(target)]||"application/octet-stream","cache-control":"no-store"}).end(body);
  }catch{return res.writeHead(404).end();}
});
function json(res,status,data){return res.writeHead(status,{"content-type":"application/json","cache-control":"no-store"}).end(JSON.stringify(data));}
async function main(){
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const origin="http://127.0.0.1:"+server.address().port;
  const build=spawn("pnpm",["--filter","@velnox/storefront-web","build"],{stdio:"inherit",env:{
    ...process.env,NEXT_TELEMETRY_DISABLED:"1",NEXT_PUBLIC_VELNOX_API_ORIGIN:origin,NEXT_PUBLIC_VELNOX_COMMERCE_API_ORIGIN:"",
    NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT:"0",NEXT_PUBLIC_VELNOX_STAGING_ORDERS:"0",NEXT_PUBLIC_VELNOX_BUYER_INQUIRIES:"0",
  }});
  const [code]=await once(build,"exit");
  assert.equal(code,0);
  const browser=await chromium.launch(packaged?{
    executablePath:await packaged.executablePath(),
    args:[...packaged.args.filter(x=>!["--disable-web-security","--allow-running-insecure-content","--disable-site-isolation-trials"].includes(x)),"--no-proxy-server"],
  }:{headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,args:["--no-proxy-server"]});
  try{
    const page=await browser.newPage({viewport:{width:390,height:820},locale:"th-TH"});
    const faults=[];
    page.on("pageerror",error=>faults.push(error.message));
    const q=new URLSearchParams({tab:"market",q:"ชา",category:"home",price:"under200",stock:"1",sort:"low"});
    await page.goto(origin+"/?"+q,{waitUntil:"domcontentloaded"});
    const tiles=page.locator(".tile");
    await tiles.nth(23).waitFor();
    assert.equal(await tiles.count(),24);
    assert.equal(await page.getByRole("textbox",{name:"ค้นหาสินค้า",exact:true}).inputValue(),"ชา");
    assert.equal(await page.getByRole("combobox",{name:"จัดเรียงสินค้า",exact:true}).inputValue(),"low");
    await page.getByRole("button",{name:"โหลดสินค้าเพิ่ม",exact:true}).click();
    const retry=page.getByRole("button",{name:"ลองโหลดสินค้าเพิ่มอีกครั้ง",exact:true});
    await retry.waitFor();
    assert.equal(await tiles.count(),24);
    await retry.click();
    await tiles.nth(25).waitFor();
    assert.equal(await tiles.count(),26);
    assert.equal(secondHits,2);
    await tiles.nth(25).click();
    await page.getByRole("heading",{name:"ชา QA 26",exact:true}).waitFor();
    const dialog=page.getByRole("dialog");
    await dialog.getByRole("button",{name:"เพิ่มลงตะกร้า",exact:true}).waitFor();
    assert.equal(await dialog.getByRole("radio",{name:/QA สินค้าหมด/}).isDisabled(),true);
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:820});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,"page width "+width);
      assert.equal(await dialog.evaluate(el=>el.scrollWidth>el.clientWidth+2),false,"dialog width "+width);
    }
    await page.goBack();
    await dialog.waitFor({state:"detached"});
    assert.equal(await tiles.count(),26);
    assert.equal(new URL(page.url()).searchParams.get("q"),"ชา");
    assert.equal(new URL(page.url()).searchParams.get("stock"),"1");
    await tiles.first().click();
    await dialog.getByRole("button",{name:"ปิดรายละเอียด",exact:true}).click();
    await page.waitForURL(u=>!u.searchParams.has("product"));
    await page.getByRole("button",{name:"ล้างตัวกรองสต็อก",exact:true}).click();
    await page.waitForURL(u=>!u.searchParams.has("stock"));
    await page.goBack();
    await page.waitForURL(u=>u.searchParams.get("stock")==="1");
    assert.equal(new URL(page.url()).searchParams.get("price"),"under200");
    await page.reload();
    await tiles.first().waitFor();
    assert.equal(await page.getByRole("textbox",{name:"ค้นหาสินค้า",exact:true}).inputValue(),"ชา");
    assert.equal(await page.getByRole("button",{name:"ล้างช่วงราคา",exact:true}).isVisible(),true);
    assert.deepEqual(faults,[]);
    console.log("PASS VelShop preserves search, filters, and loaded products through details/back; pagination retry and dedupe; 320/390/768/1440");
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
