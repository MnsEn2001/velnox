"use client";
import Link from "next/link";
import {useRouter} from "next/navigation";
import { useEffect, useState } from "react";
import "./shop.css";
import {productFromURL, productURL, shareProductURL} from "./product-link.mjs";
import {commerceOrigin as safeCommerceOrigin} from "./checkout/client.mjs";

const categories = [["","ทั้งหมด","grid"],["fashion","แฟชั่น","shirt"],["tech","ไอที","headphones"],["home","บ้านและไลฟ์สไตล์","home"],["beauty","บิวตี้","bottle"]];
const icons={grid:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",shirt:"m4 6 4-3 2 2h4l2-2 4 3-3 5-2-1v11H9V10l-2 1z",headphones:"M3 14v-2a9 9 0 0 1 18 0v2m-18 0h4v6H3zm14 0h4v6h-4z",home:"m3 10 9-7 9 7v10h-6v-6H9v6H3z",bottle:"M9 3h6m-5 0v5l-3 3v10h10V11l-3-3V3M7 15h10",search:"M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15zm5.5-2 5 5",bag:"M5 8h14l2 13H3L5 8zm4 2V6a3 3 0 0 1 6 0v4",arrow:"M5 12h14m-5-5 5 5-5 5",close:"m6 6 12 12M18 6 6 18",link:"M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2"};
function Icon({name}){return <svg className="line-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]}/></svg>;}
const labels = { fashion: "แฟชั่น", tech: "ไอที", home: "บ้านและไลฟ์สไตล์", beauty: "บิวตี้" };
const money = (satang) => new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB",maximumFractionDigits:2,minimumFractionDigits:0}).format(satang/100);
function thumb(x) {
  if (/^https:\/\//i.test(x.imageUrl ?? "")) return x.imageUrl;
  return null;
}

export default function Shop({ apiOrigin, staging = false, commerceOrigin = "" }) {
  const router=useRouter();
  const connectedCommerce=safeCommerceOrigin(commerceOrigin,apiOrigin);
  const showAccount=connectedCommerce&&process.env.NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT==="1";
  const [products,setProducts] = useState([]);
  const [status,setStatus] = useState(apiOrigin?"loading":"missing");
  const [query,setQuery] = useState("");
  const [category,setCategory] = useState("");
  const [selected,setSelected] = useState(null);
  const openProduct = (item) => {
    window.history.pushState(null, "", productURL(window.location.href,item.id));
    setSelected(item);
  };
  const clearProduct = () => {
    window.history.replaceState(null, "", productURL(window.location.href,null));
    setSelected(null);
  };
  useEffect(() => {
    const restore = () => {
      const product = productFromURL(window.location.href);
      if (product) setScreen("home");
      setSelected(product);
    };
    restore();
    window.addEventListener("popstate",restore);
    return () => window.removeEventListener("popstate",restore);
  },[]);
  const [screen,setScreen] = useState("home");
  const [cart,setCart] = useState([]);
  const [retry,setRetry] = useState(0);
  const [priceSort,setPriceSort] = useState("featured");
  useEffect(() => {
    if (!apiOrigin) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort("timeout"),8000);
    const delay = setTimeout(async () => {
      try {
        const origin = new URL(apiOrigin);
        if (origin.protocol !== "https:" && !(origin.protocol === "http:" && ["localhost","127.0.0.1"].includes(origin.hostname))) throw new Error("API origin");
        const url = new URL("/v1/catalog/products",origin);
        url.searchParams.set("limit","24");
        if(query.trim()) url.searchParams.set("q",query.trim());
        if(category) url.searchParams.set("category",category);
        const res = await fetch(url,{credentials:"omit",cache:"no-store",signal:controller.signal});
        if(!res.ok) throw new Error("catalog unavailable");
        const body=await res.json();
        if(!Array.isArray(body.items)) throw new Error("catalog response");
        if(!controller.signal.aborted) { setProducts(body.items.filter(x => typeof x.id==="string" && typeof x.title==="string" && Number.isSafeInteger(x.priceSatang) && x.priceSatang>=0));setStatus("ready"); }
      } catch { if (!controller.signal.aborted || controller.signal.reason==="timeout") setStatus("error"); }
      finally { clearTimeout(timeout); }
    },250);
    return ()=>{ clearTimeout(delay); clearTimeout(timeout); controller.abort(); };
  },[apiOrigin,query,category,retry]);
  let visible=products.filter(x => !category || x.category===category);
  if(priceSort!=="featured") {
    const direction=priceSort==="low" ? 1 : -1;
    visible=[...visible].sort((a,b)=>direction*(a.priceSatang-b.priceSatang));
  }
  const featured=!category&&!query.trim()&&status==="ready"&&products.find(x=>x.available&&thumb(x));
  const applyCategory=(value)=>{
    if(value===category)return;
    if(apiOrigin)setStatus("loading");
    setCategory(value);
  };
  const resetCatalog=()=>{
    if((query||category)&&apiOrigin)setStatus("loading");
    setQuery("");setCategory("");setPriceSort("featured");
  };
  const lineKey=(x)=>x.variantId??x.id;
  const qty=cart.reduce((n,c)=>n+c.qty,0);
  const change=(p,n)=>setCart(old=>{const prev=old.find(x=> lineKey(x)===lineKey(p)); const next=(prev?.qty??0)+n; return next<1?old.filter(x=>lineKey(x)!==lineKey(p)):prev?old.map(x=>lineKey(x)===lineKey(p)?{...x,qty:Math.min(next,99)}:x):[...old,{...p,qty:1}];});
  const go=(page)=>{setScreen(page);clearProduct();window.scrollTo(0,0);};
  return <div className="velshop">
    <header><div className="head"><button className="brand" onClick={()=>{resetCatalog();go("home");}} aria-label="หน้าแรก VelShop"><img src="/velnox.svg" alt="Velnox"/></button><label className="search"><Icon name="search"/><input aria-label="ค้นหาสินค้า" placeholder="ค้นหาสินค้า" maxLength={80} value={query} onChange={e=>{setQuery(e.target.value);if(apiOrigin)setStatus("loading");setScreen("home");}}/></label><div className="head-actions">{showAccount&&<Link className="account-nav" href="/account">บัญชี</Link>}<button className="cart" onClick={()=>go("cart")}><Icon name="bag"/> ตะกร้า <b>{qty}</b></button></div></div></header>
    <main>
      {staging && <div className="preview">ฐานทดสอบ · ข้อมูลตัวอย่างจาก Neon ไม่มีการสั่งซื้อจริง</div>}
      {screen==="cart"?<section className="basket"><button className="back" onClick={()=>go("home")}>‹ กลับไปซื้อสินค้า</button><h1>ตะกร้าของฉัน</h1>{cart.length===0?<p>ยังไม่มีสินค้าในตะกร้า</p>:<><ul>{cart.map(x=><li key={lineKey(x)}><div><strong>{x.title}</strong>{x.sku&&<small className="basket-sku">รุ่น {x.sku}</small>}<p>{money(x.priceSatang)}</p></div><div className="quantity"><button aria-label={"ลดจำนวน "+x.title} onClick={()=>change(x,-1)}>−</button><span>{x.qty}</span><button aria-label={"เพิ่มจำนวน "+x.title} onClick={()=>change(x,1)}>+</button></div></li>)}</ul><p className="subtotal">ยอดสินค้า {money(cart.reduce((n,x)=>n+x.priceSatang*x.qty,0))}</p><p>ยังไม่เปิดสั่งซื้อ เมื่อเปิดแล้วคุณจะเลือกขนส่งได้เองก่อนชำระเงิน</p></>}</section>:<>
      {!query.trim()&&!category && <section className="hero" aria-labelledby="shop-title">
        <div className="hero-copy">
          <p className="eyebrow">VELSHOP MARKETPLACE</p>
          <h1 id="shop-title">ช้อปในแบบของคุณ</h1>
          <p>ของใช้ประจำวัน ไอที แฟชั่น และของแต่งบ้าน เลือกดูได้ในที่เดียว</p>
          <div className="hero-actions"><a href="#catalog">เลือกดูสินค้า <Icon name="arrow"/></a></div>
        </div>
        {featured && <button type="button" className="hero-featured" aria-label={"เปิดสินค้าแนะนำ: "+featured.title} onClick={()=>openProduct(featured)}>
          <img className="hero-featured-photo" src={thumb(featured)} alt="" fetchPriority="high"/>
          <span className="feature-caption"><small>แนะนำจากแค็ตตาล็อก</small><strong>{featured.title}</strong><span>{money(featured.priceSatang)} <Icon name="arrow"/></span></span>
        </button>}
      </section>}
      <div className="category-toolbar">
        <p className="eyebrow">สำรวจตามหมวด</p>
        <nav className="categories" aria-label="หมวดสินค้า">{categories.map(([key,name,icon])=><button type="button" key={key} aria-pressed={key===category} onClick={()=>applyCategory(key)}><Icon name={icon}/>{name}</button>)}</nav>
      </div>
      <section id="catalog" aria-label="รายการสินค้า"><div className="sectionhead"><div><p className="eyebrow">{query.trim()?"ผลการค้นหา":"แค็ตตาล็อก"}</p><h2>{query.trim()?query.trim():labels[category]||"เลือกดูสินค้า"}</h2>{status==="ready"&&<p className="section-meta">แสดง {visible.length} รายการ</p>}</div>
        <select className="sort" aria-label="จัดเรียงสินค้า" value={priceSort} onChange={e=>setPriceSort(e.target.value)}>
          <option value="featured">แนะนำ</option><option value="low">ราคาต่ำไปสูง</option><option value="high">ราคาสูงไปต่ำ</option>
        </select>
      </div>
      {status==="loading" && <p role="status" className="empty">กำลังโหลดสินค้า…</p>}
      {(status==="error"||status==="missing") && <div className="empty" role="status"><p>{status==="error"?"ยังโหลดสินค้าไม่ได้":"ยังไม่ได้เชื่อม API แค็ตตาล็อก"}</p>{status==="error"&&<button onClick={()=>{setStatus("loading");setRetry(x=>x+1);}}>ลองใหม่</button>}</div>}
      {status==="ready"&&visible.length===0&&<div className="empty"><p role="status">ไม่พบสินค้าในหมวดหรือคำค้นนี้</p>{(query||category)&&<button type="button" onClick={resetCatalog}>ล้างตัวกรอง</button>}</div>}
      {status==="ready"&&visible.length>0&&<div className="grid">{visible.map(x=><button key={x.id} type="button" className="tile" onClick={()=>openProduct(x)}><div className="photo">{thumb(x)?<img src={thumb(x)} alt="" loading="lazy"/>:<div aria-hidden="true">V</div>}</div><div className="info"><small>{labels[x.category] || x.category || "สินค้าทั่วไป"}</small><strong>{x.title}</strong>{x.storeName&&<small>{x.storeName}</small>}<p>{money(x.priceSatang)}</p><small className="item-availability" data-available={x.available===true}>{x.available?"มีสินค้า":"สินค้าหมด"}</small></div></button>)}</div>}
      </section></>}
    </main>
    <footer className="shop-footer"><strong>VelShop</strong>{!connectedCommerce&&<span>แค็ตตาล็อกสำหรับทดลองใช้งาน · ยังไม่เปิดสั่งซื้อหรือชำระเงิน</span>}{screen==="home"&&<a href="#catalog">ดูรายการสินค้า</a>}</footer>
    <nav className="bottom" aria-label="เมนูหลัก"><button aria-current={screen==="home"?"page":undefined} onClick={()=>go("home")}><Icon name="home"/><span>หน้าแรก</span></button><button onClick={()=>{go("home");setTimeout(()=>document.querySelector(".search input")?.focus(),0);}}><Icon name="search"/><span>ค้นหา</span></button><button aria-current={screen==="cart"?"page":undefined} onClick={()=>go("cart")}><Icon name="bag"/><span>ตะกร้า ({qty})</span></button></nav>
    {selected&&<ProductDialog key={selected.id??"invalid"} item={selected} apiOrigin={apiOrigin} onClose={clearProduct} onAdd={(product)=>{if(connectedCommerce&&product.variantId){clearProduct();router.push("/checkout?variant="+encodeURIComponent(product.variantId));return;}change(product,1);go("cart");}} />}
  </div>;
}
function ProductDialog({item,apiOrigin,onClose,onAdd}) {
  const [detail,setDetail]=useState(null);
  const [variantId,setVariantId]=useState("");
  const [state,setState]=useState("loading");
  const [attempt,setAttempt]=useState(0);
  const [shareStatus,setShareStatus]=useState("");
  const [shareLink,setShareLink]=useState("");
  async function copyLink() {
    const url=shareProductURL(window.location.href,item.id);
    try {
      await navigator.clipboard.writeText(url);
      setShareStatus("คัดลอกลิงก์แล้ว");
    } catch {
      setShareLink(url);
      setShareStatus("เลือกและคัดลอกลิงก์ด้านล่าง");
    }
  }
  useEffect(()=>{const d=document.getElementById("product-dialog");d.showModal();return ()=>d.close();},[]);
  useEffect(()=>{
    if(item.invalid){setState("unavailable");return;}
    const c=new AbortController();
    const timer=setTimeout(()=>c.abort("timeout"),7000);
    async function load() {
      try {
        const base=new URL(apiOrigin);
        if(base.protocol!=="https:" && !(base.protocol==="http:" && ["localhost","127.0.0.1"].includes(base.hostname))) throw new Error("invalid api");
        const r=await fetch(new URL("/v1/catalog/products/"+encodeURIComponent(item.id),base),{signal:c.signal,cache:"no-store",credentials:"omit",redirect:"error"});
        if(r.status===404) { if(!c.signal.aborted)setState("unavailable"); return; }
        if(!r.ok)throw new Error("catalog unavailable");
        const x=await r.json();
        if(x.id!==item.id||!Array.isArray(x.variants))throw new Error("invalid product");
        const variants=x.variants.filter(v=>typeof v?.id==="string"&&typeof v.sku==="string"&&Number.isSafeInteger(v.priceSatang)&&v.priceSatang>=0);
        if(c.signal.aborted)return;
        const available=variants.filter(v=>v.available===true);
        setDetail({...x,variants}); setVariantId(available.length===1?available[0].id:"");setState("ready");
      } catch { if(!c.signal.aborted||c.signal.reason==="timeout")setState("error"); }
      finally{clearTimeout(timer);}
    }
    void load();
    return ()=>{clearTimeout(timer);c.abort();};
  },[apiOrigin,item.id,item.invalid,attempt]);
  const shown=detail??item;
  const chosen=detail?.variants.find(v=>v.id===variantId&&v.available===true);
  const purchasable=state==="ready"&&Boolean(chosen);
  const available=detail?.variants.some(v=>v.available===true);
  const label=state==="loading"?"กำลังตรวจราคาและสต็อก":state==="unavailable"?"สินค้าไม่เปิดขาย":state==="error"?"ยังเพิ่มสินค้าไม่ได้":purchasable?"เพิ่มลงตะกร้า":available?"เลือกตัวเลือกก่อน":"สินค้าหมด";
  return <dialog id="product-dialog" aria-labelledby="product-title" onCancel={onClose} onClick={e=>{if(e.target===e.currentTarget)onClose();}}><div className="detail"><button aria-label="ปิดรายละเอียด" className="close" onClick={onClose} autoFocus><Icon name="close"/></button>{thumb(shown)&&<img src={thumb(shown)} alt=""/>}<section><p className="eyebrow">{shown.storeName}</p><h2 id="product-title">{state==="unavailable"?"ไม่พบสินค้านี้":shown.title||"รายละเอียดสินค้า"}</h2>
  {state==="unavailable"?<p role="status">สินค้านี้อาจถูกนำออกหรือเปิดจากลิงก์ที่ไม่ถูกต้อง</p>:state==="ready"&&<p>{shown.description||"ยังไม่มีรายละเอียดสินค้า"}</p>}
  {state==="ready"&&<div className="product-share"><button type="button" onClick={copyLink}><Icon name="link"/> คัดลอกลิงก์สินค้า</button><span role="status">{shareStatus}</span>{shareLink&&<input aria-label="ลิงก์สินค้า" value={shareLink} readOnly onFocus={e=>e.target.select()}/>}</div>}
  {state==="ready"&&detail?.variants.length>0&&<fieldset className="variants"><legend>ตัวเลือกสินค้า</legend>{detail.variants.map(v=><label key={v.id}><input type="radio" name="variant" checked={variantId===v.id} disabled={v.available!==true} onChange={()=>setVariantId(v.id)} /><span>{v.sku}<small>{v.available===true?"มีสินค้า":"สินค้าหมด"}</small></span><strong>{money(v.priceSatang)}</strong></label>)}</fieldset>}
  {state==="error"&&<p className="detail-error" role="status">โหลดตัวเลือกสินค้าไม่ได้ <button className="retry" onClick={()=>{setState("loading");setAttempt(x=>x+1);}}>ลองใหม่</button></p>}
  {state==="ready"&&<p className="price">{chosen?money(chosen.priceSatang):money(shown.priceSatang)}</p>}
  <button className="add" disabled={!purchasable} onClick={()=>{if(chosen&&detail) onAdd({...detail,variantId:chosen.id,sku:chosen.sku,priceSatang:chosen.priceSatang});}}>{label}</button></section></div></dialog>;
}
