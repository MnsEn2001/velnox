"use client";
import Link from "next/link";
import {useRouter} from "next/navigation";
import { useEffect, useRef, useState } from "react";
import "./shop.css";
import "./shop-legacy.css";
import "./shop-product.css";
import "./shop-cart.css";
import {CartDrawer,CartContents} from "./shop-cart.jsx";
import {productFromURL, productURL, shareProductURL} from "./product-link.mjs";
import ShopOrders from "./shop-orders.jsx";
import ShopInquiries from "./shop-inquiries.jsx";
import {EMPTY_WORKSPACE, readWorkspace, screenFromUrl, screenUrl, writeWorkspace} from "./shop-workspace.mjs";
import {commerceOrigin as safeCommerceOrigin} from "./checkout/client.mjs";
import {DEFAULT_CATALOG,catalogFromUrl,catalogUrl,mergeCatalogItems,parseCatalogPage} from "./catalog-state.mjs";

const categories = [["","ทั้งหมด","grid"],["fashion","แฟชั่น","shirt"],["tech","ไอที","headphones"],["home","บ้านและไลฟ์สไตล์","home"],["beauty","บิวตี้","bottle"]];
const icons={store:"M3 9l2-5h14l2 5v2a2 2 0 0 1-4 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2 2 0 0 1-4 0zm2 4v7h14v-7m-9 7v-5h4v5",trend:"m3 16 6-6 4 4 7-7m-5 0h5v5",cart:"M2 3h3l2.4 12h10.8l3-8H6M9 20h.01M17 20h.01",image:"M4 5h16v14H4zM7 15l3-3 3 3 2-2 2 2m-2-6h.01",heart:"M20.8 4.6a5 5 0 0 0-7.1 0L12 6.3l-1.7-1.7a5 5 0 0 0-7.1 7.1l1.7 1.7L12 21l7.1-7.6 1.7-1.7a5 5 0 0 0 0-7.1z",user:"M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2m11-13a4 4 0 1 1-8 0 4 4 0 0 1 8 0",message:"M4 4h16v12H9l-5 4V4zm4 5h8m-8 3h5",settings:"M4 7h16M4 17h16M9 4v6m6 4v6",grid:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",shirt:"m4 6 4-3 2 2h4l2-2 4 3-3 5-2-1v11H9V10l-2 1z",headphones:"M3 14v-2a9 9 0 0 1 18 0v2m-18 0h4v6H3zm14 0h4v6h-4z",home:"m3 10 9-7 9 7v10h-6v-6H9v6H3z",bottle:"M9 3h6m-5 0v5l-3 3v10h10V11l-3-3V3M7 15h10",search:"M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15zm5.5-2 5 5",bag:"M5 8h14l2 13H3L5 8zm4 2V6a3 3 0 0 1 6 0v4",arrow:"M5 12h14m-5-5 5 5-5 5",close:"m6 6 12 12M18 6 6 18",link:"M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2"};
function Icon({name}){return <svg className="line-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]}/></svg>;}
const MARK_PATHS = [
  "M219.21 195.5L222.39 201L235.09 179L151.38 34L33.97 34L111.63 168.5L114.8 174L127.5 152L72.08 56L138.67 56Z",
  "M224.5 240.33L188.22 177.5L185.05 172L172.35 194L224.5 284.33L356.33 56L422.92 56L367.5 152L380.2 174L383.37 168.5L461.03 34L343.62 34Z",
  "M212.95 344L236.05 344L322.65 194L309.95 172L306.78 177.5L224.5 320L148.77 188.84L171.77 149L131.36 79L105.95 79L109.13 84.5L146.37 149L123.37 188.84Z",
  "M259.82 338.5L256.65 344L282.05 344L371.63 188.84L348.63 149L385.87 84.5L389.05 79L363.64 79L323.23 149L346.23 188.84Z",
];

function BrandMark(){return <svg viewBox="0 0 495 378" className="legacy-mark" fill="currentColor" aria-hidden="true">{MARK_PATHS.map(d=><path key={d} d={d}/>)}</svg>;}
const bands=[["","ทุกช่วงราคา"],["under200","ต่ำกว่า ฿200"],["200-500","฿200 ถึงต่ำกว่า ฿500"],["500-1000","฿500 ถึงต่ำกว่า ฿1,000"],["1000plus","฿1,000 ขึ้นไป"]];
function inBand(price,band){
  switch(band){case "under200":return price<20000;case "200-500":return price>=20000&&price<50000;case "500-1000":return price>=50000&&price<100000;case "1000plus":return price>=100000;default:return true;}
}
const labels = { fashion: "แฟชั่น", tech: "ไอที", home: "บ้านและไลฟ์สไตล์", beauty: "บิวตี้" };
const money = (satang) => new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB",maximumFractionDigits:2,minimumFractionDigits:0}).format(satang/100);
function thumb(x) {
  if (/^https:\/\//i.test(x.imageUrl ?? "")) return x.imageUrl;
  return null;
}

async function fetchCatalog(apiOrigin,query,category,signal,cursor=null){
  const origin=new URL(apiOrigin);
  if(origin.protocol!=="https:"&&!(origin.protocol==="http:"&&["localhost","127.0.0.1"].includes(origin.hostname)))throw new Error("API origin");
  const url=new URL("/v1/catalog/products",origin);
  url.searchParams.set("limit","24");
  if(query.trim())url.searchParams.set("q",query.trim());
  if(category)url.searchParams.set("category",category);
  if(cursor)url.searchParams.set("cursor",cursor);
  const response=await fetch(url,{credentials:"omit",redirect:"error",cache:"no-store",signal});
  if(!response.ok)throw new Error("catalog unavailable");
  return parseCatalogPage(await response.json());
}

export default function Shop({ apiOrigin, staging = false, commerceOrigin = "" }) {
  const router=useRouter();
  const connectedCommerce=safeCommerceOrigin(commerceOrigin,apiOrigin);
  const showAccount=connectedCommerce&&process.env.NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT==="1";
  const showOrders=showAccount&&process.env.NEXT_PUBLIC_VELNOX_STAGING_ORDERS==="1";
  const showInquiries=showAccount&&process.env.NEXT_PUBLIC_VELNOX_BUYER_INQUIRIES==="1";
  const [catalog,setCatalog]=useState(DEFAULT_CATALOG);
  const {query,category,priceBand,stockOnly,priceSort}=catalog;
  const [result,setResult]=useState(null);
  const [ready,setReady]=useState(false);
  const [retry,setRetry]=useState(0);
  const [moreState,setMoreState]=useState(null);
  const moreControl=useRef(null);
  const modalPath=useRef(null);
  const [selected,setSelected] = useState(null);
  const [screen,setScreen] = useState("home");
  const openProduct = (item) => {
    const next=productURL(window.location.href,item.id);
    if(next!==window.location.href){
      window.history.pushState(null,"",next);
      modalPath.current=next;
    }
    setSelected(item);
  };
  const clearProduct = ({restoreEntry=true}={}) => {
    const localEntry=modalPath.current===window.location.href;
    modalPath.current=null;
    if(restoreEntry&&localEntry){
      window.history.back();
    }else window.history.replaceState(null,"",productURL(window.location.href,null));
    setSelected(null);
  };
  useEffect(() => {
    const restore = () => {
      const href=window.location.href;
      const saved=catalogFromUrl(href);
      setScreen(screenFromUrl(href));
      setCatalog(saved);
      if(saved.priceBand||saved.stockOnly)setFiltersOpen(true);
      setSelected(productFromURL(href));
      setReady(true);
    };
    restore();
    window.addEventListener("popstate",restore);
    return () => window.removeEventListener("popstate",restore);
  },[]);
  const [workspace,setWorkspace] = useState(null);
  const [storageAvailable,setStorageAvailable] = useState(true);
  const [cartOpen,setCartOpen]=useState(false);
  const [cartNotice,setCartNotice]=useState("");
  const [excluded,setExcluded]=useState(new Set());
  const [feedback,setFeedback] = useState("");
  const [resetOpen,setResetOpen] = useState(false);
  const {cart,saved,activity,compact}=workspace??EMPTY_WORKSPACE;
  useEffect(()=>{try{setWorkspace(readWorkspace(window.localStorage));}catch{setWorkspace(EMPTY_WORKSPACE);setStorageAvailable(false);}},[]);
  useEffect(()=>{if(workspace){try{setStorageAvailable(writeWorkspace(window.localStorage,workspace));}catch{setStorageAvailable(false);}}},[workspace]);
  const record=(old,kind,item)=>[{id:item.id,title:item.title,kind,at:Date.now()},...old.activity].slice(0,20);
  const [announcement,setAnnouncement]=useState(0);
  const [filtersOpen,setFiltersOpen]=useState(false);
  const term=query.trim();
  const requestKey=JSON.stringify([apiOrigin,term,category,retry]);
  const status=!apiOrigin?"missing":result?.key===requestKey?result.status:"loading";
  const products=status==="ready"?result.items:[];
  const more=moreState?.key===requestKey?moreState.status:null;
  useEffect(()=>{
    if(!ready||!apiOrigin)return;
    setMoreState(null);
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort("timeout"),8000);
    const delay=setTimeout(async()=>{
      try{
        const page=await fetchCatalog(apiOrigin,term,category,controller.signal);
        if(!controller.signal.aborted)setResult({...page,key:requestKey,status:"ready"});
      }catch{
        if(!controller.signal.aborted||controller.signal.reason==="timeout")setResult({key:requestKey,status:"error"});
      }finally{clearTimeout(timeout);}
    },250);
    return ()=>{
      clearTimeout(delay);clearTimeout(timeout);controller.abort();
      moreControl.current?.abort();
      moreControl.current=null;
    };
  },[ready,apiOrigin,term,category,requestKey]);
  async function loadMore(){
    const cursor=result?.key===requestKey?result.nextCursor:null;
    if(!cursor||moreControl.current)return;
    const controller=new AbortController();
    moreControl.current=controller;
    const timer=setTimeout(()=>controller.abort("timeout"),8000);
    setMoreState({key:requestKey,status:"loading"});
    try{
      const page=await fetchCatalog(apiOrigin,term,category,controller.signal,cursor);
      if(controller.signal.aborted)return;
      setResult(old=>old?.key!==requestKey?old:{...old,items:mergeCatalogItems(old.items,page.items),
        nextCursor:page.nextCursor===cursor?null:page.nextCursor});
      setMoreState(null);
    }catch{
      if(!controller.signal.aborted||controller.signal.reason==="timeout")setMoreState({key:requestKey,status:"error"});
    }finally{
      clearTimeout(timer);
      if(moreControl.current===controller)moreControl.current=null;
    }
  }
  let visible=products.filter(x=>(!category||x.category===category)&&(screen!=="market"||(inBand(x.priceSatang,priceBand)&&(!stockOnly||x.available===true))));
  if(priceSort!=="featured") {
    const direction=priceSort==="low" ? 1 : -1;
    visible=[...visible].sort((a,b)=>direction*(a.priceSatang-b.priceSatang));
  }
  const discovery=screen==="home"&&!query.trim()&&!category;
  const featured=discovery&&status==="ready"?products.filter(x=>x.available&&thumb(x)).slice(0,6):[];
  const move=(page,patch={},method="pushState",scroll=false)=>{
    const href=window.location.href;
    const next=catalogUrl(screenUrl(href,page),{...catalogFromUrl(href),...patch});
    if(next.href!==href)window.history[method](null,"",next.href);
    setCatalog(catalogFromUrl(next));setScreen(page);setSelected(null);setFeedback("");setResetOpen(false);
    if(scroll)window.scrollTo(0,0);
  };
  const applyCategory=category=>move(screen==="home"&&category?"market":screen,{category});
  const resetCatalog=()=>{move(screen,DEFAULT_CATALOG);setAnnouncement(0);};
  const lineKey=(x)=>x.variantId??x.id;
  const qty=cart.reduce((n,c)=>n+c.qty,0);
  const change=(p,n,{recordAdd=false}={})=>{
    const entry=cart.find(x=>lineKey(x)===lineKey(p));
    if(entry&&entry.qty+n<1)toggleLines([lineKey(p)],true);
    if(!entry&&n>0&&cart.length>=24){setFeedback("ตะกร้าในเบราว์เซอร์นี้เก็บได้สูงสุด 24 รายการ");return false;}
    setWorkspace(old=>{
      old=old??EMPTY_WORKSPACE;
      const prev=old.cart.find(x=>lineKey(x)===lineKey(p));
      const next=(prev?.qty??0)+n;
      const items=next<1?old.cart.filter(x=>lineKey(x)!==lineKey(p)):prev?old.cart.map(x=>lineKey(x)===lineKey(p)?{...x,qty:Math.min(next,99)}:x):[...old.cart,{id:p.id,title:p.title,variantId:p.variantId,sku:p.sku,priceSatang:p.priceSatang,qty:1,storeId:p.storeId,storeName:p.storeName,imageUrl:p.imageUrl}];
      return {...old,cart:items,activity:recordAdd?record(old,"cart",p):old.activity};
    });
    return true;
  };
  const toggleLines=(ids,include)=>setExcluded(old=>{
    const next=new Set(old);
    for(const id of ids)include?next.delete(id):next.add(id);
    return next;
  });
  const removeLine=(item)=>{
    setWorkspace(old=>({...old,cart:old.cart.filter(line=>lineKey(line)!==lineKey(item))}));
    toggleLines([lineKey(item)],true);
  };
  const go=page=>{
    setCartNotice("");
    move(page,page==="home"?DEFAULT_CATALOG:{},"pushState",page!==screen);
    if(page==="home")setAnnouncement(0);
  };
  const toggleSaved=(p)=>{
    if(!saved.some(x=>x.id===p.id)&&saved.length>=24){
      setFeedback("รายการโปรดเก็บได้สูงสุด 24 สินค้า");return;
    }
    setWorkspace(old=>{
      old=old??EMPTY_WORKSPACE;
      const exists=old.saved.some(x=>x.id===p.id);
      return {...old,saved:exists?old.saved.filter(x=>x.id!==p.id):[{id:p.id,title:p.title},...old.saved],
        activity:exists?old.activity:record(old,"saved",p)};
    });
    setFeedback("");
  };
  const tabs=[["home","หน้าแรก","home"],["market","ตลาด","store"],["messages","ข้อความ","message"],["cart","ตะกร้า","cart"],["profile","โปรไฟล์","user"]];
  const nav=<nav className="shop-nav" aria-label="เมนูหลัก">{tabs.map(([page,name,icon])=><a href={page==="home"?"/":"/?tab="+page} key={page} aria-current={screen===page||(page==="profile"&&["saved","settings","orders"].includes(screen))?"page":undefined} onClick={e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();go(page);}}><Icon name={icon}/><span>{name}</span>{page==="cart"&&qty>0&&<small aria-label={qty+" ชิ้น"}>{Math.min(qty,99)}{qty>99?"+":""}</small>}</a>)}</nav>;
  const openMarket=(e)=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();go("market");};
  const updateQuery=value=>{
    if(value===query)return;
    move(screen==="home"&&!value?"home":"market",{query:value},screen==="market"?"replaceState":"pushState");
  };
  const cartProps={items:cart,excluded,toggleLines,apiOrigin,connected:connectedCommerce,
    Icon,money,lineKey,change,removeLine,
    onBrowse:()=>{setCartOpen(false);go("market");},
    onViewCart:()=>{setCartOpen(false);go("cart");}};
  return <div className="velshop legacy-shop" data-compact={compact}>
    <header><div className="head">
      <button className="brand" type="button" onClick={()=>go("home")} aria-label="หน้าแรก VelShop"><BrandMark/><span>Velnox</span></button>
      {nav}
      <form className="search" role="search" onSubmit={e=>{e.preventDefault();go("market");}}><input aria-label="ค้นหาสินค้า" placeholder="ค้นหาสินค้า" enterKeyHint="search" maxLength={80} value={query} onChange={e=>updateQuery(e.target.value)}/>{query&&<button type="button" className="search-clear" aria-label="ล้างคำค้น" onClick={()=>updateQuery("")}><Icon name="close"/></button>}<button type="submit" aria-label="เปิดผลค้นหา"><Icon name="search"/></button></form>
      <div className="head-actions">{showAccount&&<Link className="account-nav" href="/account">บัญชี</Link>}<button type="button" className="cart" aria-label="เปิดตะกร้า" aria-haspopup="dialog" onClick={()=>setCartOpen(true)}><Icon name="cart"/>{qty>0&&<b>{qty>99?"99+":qty}</b>}</button></div>
    </div></header>
    <main>
      {cartNotice&&<p className="cart-added-notice" role="status">{cartNotice}</p>}
      {staging && <div className="preview">ฐานทดสอบ · ข้อมูลตัวอย่างจาก Neon ไม่มีการสั่งซื้อจริง</div>}
      {!storageAvailable&&<p className="preview" role="status">เบราว์เซอร์นี้ไม่อนุญาตให้บันทึก การเปลี่ยนแปลงจะหายเมื่อปิดหรือโหลดหน้าใหม่</p>}
      {["profile","saved","settings","messages","orders"].includes(screen)?<WorkspacePage {...{screen,go,showAccount,saved,activity,compact,resetOpen,setResetOpen,openProduct,toggleSaved}} onCompact={value=>setWorkspace(old=>({...old,compact:value}))} onReset={()=>{setWorkspace(EMPTY_WORKSPACE);setResetOpen(false);setFeedback("ล้างข้อมูลในเบราว์เซอร์นี้แล้ว");}} feedback={feedback} orders={showOrders?<ShopOrders origin={commerceOrigin} catalog={apiOrigin}/>:null} inquiries={showInquiries?<ShopInquiries origin={commerceOrigin} catalog={apiOrigin}/>:null}/>:screen==="categories"?<section className="legacy-category-directory" aria-labelledby="legacy-category-title">
        <div className="workspace-heading"><p className="eyebrow">VelShop / ตลาด</p><h1 id="legacy-category-title">หมวดหมู่สินค้า</h1><p>เลือกหมวดเพื่อเปิดดูสินค้าในตลาด</p></div>
        <div className="legacy-category-grid">{categories.map(([key,name,icon])=><a key={key} href={key?"/?tab=market&category="+key:"/?tab=market"} onClick={e=>{
          if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
          e.preventDefault();move("market",{...DEFAULT_CATALOG,category:key},"pushState",true);
        }}><span className="workspace-icon"><Icon name={icon}/></span><strong>{name}</strong><Icon name="arrow"/></a>)}</div>
      </section>:screen==="cart"?<section className="basket legacy-cart-page">
        <button className="back" onClick={()=>go("market")}>‹ กลับไปตลาด</button><h1>ตะกร้าของฉัน</h1>
        <CartContents {...cartProps} mode="page"/>
      </section>:<>
      {screen==="market"&&<div className="workspace-heading market-heading"><p className="eyebrow">VelShop / ตลาด</p><h1>ตลาด</h1><p>ค้นหาสินค้า สำรวจหมวด และเปรียบเทียบราคา</p></div>}
      {discovery&&<>
        <section className="legacy-announcement" aria-label="ประกาศ VelShop" aria-roledescription="carousel">
          <div aria-live="polite">
            <p className="eyebrow">ประกาศจาก VelShop</p>
            <h1>{announcement===0?"ช้อปในแบบของคุณ":"เปิดแค็ตตาล็อก VelShop"}</h1>
            <p>{announcement===0?"ยินดีต้อนรับสู่ VelShop เลือกดูสินค้าได้ตามหมวดที่คุณสนใจ":status==="ready"?"สำรวจ "+products.length+" รายการจากแค็ตตาล็อกทดสอบ":"ค้นหาและเลือกดูสินค้าตามหมวดหมู่"}</p>
            <a href="/?tab=market" onClick={openMarket}>ดูสินค้าทั้งหมด <Icon name="arrow"/></a>
          </div>
          <div className="legacy-dots">{[0,1].map(i=><button key={i} type="button" aria-label={"ประกาศ "+(i+1)} aria-pressed={announcement===i} onClick={()=>setAnnouncement(i)}/>)}</div>
        </section>
        <aside className="legacy-seller"><div><span className="seller-icon"><Icon name="store"/></span><span><strong>เปิดร้านกับ Velnox</strong><small>เว็บไซต์สำหรับผู้ขาย</small></span></div><a href="https://velseller.pages.dev/">ไปที่ VelSeller <Icon name="arrow"/></a></aside>
      </>}
      <div className="category-toolbar">
        <nav className="categories" aria-label="หมวดสินค้า">{categories.map(([key,name,icon])=><button type="button" key={key} aria-pressed={key===category} onClick={()=>applyCategory(key)}>{key&&<Icon name={icon}/>} {name}</button>)}<a className="legacy-categories-link" href="/?tab=categories" onClick={e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();go("categories");}}>ทุกหมวดหมู่ <Icon name="arrow"/></a></nav>
      </div>
      {featured.length>0&&<section className="legacy-featured" aria-label="สินค้าแนะนำ">
        <div className="featured-heading"><div><h2><Icon name="trend"/> สินค้าแนะนำ</h2><p>เลือกจากแค็ตตาล็อก VelShop</p></div><a href="/?tab=market" onClick={openMarket}>ดูทั้งหมด <Icon name="arrow"/></a></div>
        <div className="legacy-rail">{featured.map(item=><button type="button" key={item.id} aria-label={"เปิดสินค้าแนะนำ: "+item.title} onClick={()=>openProduct(item)}>
          <img src={thumb(item)} alt="" loading="lazy"/><span><strong>{item.title}</strong><small>{money(item.priceSatang)}</small></span>
        </button>)}</div>
      </section>}
      <div className={screen==="market"?"market-layout":undefined}>
      {screen==="market"&&<aside className="market-filters">
        <button type="button" className="filters-toggle" aria-expanded={filtersOpen} aria-controls="price-stock-panel" onClick={()=>setFiltersOpen(x=>!x)}><Icon name="settings"/> ตัวกรอง</button>
        <div id="price-stock-panel" data-open={filtersOpen}>
          <h2>ตัวกรองสินค้า</h2>
          <fieldset><legend>ช่วงราคา</legend>{bands.map(([key,label])=><label key={key}><input type="radio" name="price-band" value={key} checked={key===priceBand} onChange={()=>move(screen,{priceBand:key})}/>{label}</label>)}</fieldset>
          <label className="stock-only"><input type="checkbox" checked={stockOnly} onChange={e=>move(screen,{stockOnly:e.target.checked})}/> แสดงเฉพาะสินค้าที่มีสต็อก</label>
          <button className="filters-clear" type="button" onClick={()=>move(screen,{priceBand:"",stockOnly:false})}>รีเซ็ตตัวกรองราคาและสต็อก</button>
        </div>
      </aside>}
      <section id="catalog" aria-label="รายการสินค้า"><div className="sectionhead"><div><p className="eyebrow">{query.trim()?"ผลการค้นหา":"แค็ตตาล็อก"}</p><h2>{query.trim()?query.trim():labels[category]||"สินค้าทั้งหมด"}</h2>{status==="ready"&&<p className="section-meta">แสดง {visible.length} รายการ{result?.nextCursor?" จากสินค้าที่โหลด":""}</p>}</div>
        <select className="sort" aria-label="จัดเรียงสินค้า" value={priceSort} onChange={e=>move(screen,{priceSort:e.target.value})}>
          <option value="featured">แนะนำ</option><option value="low">ราคาต่ำไปสูง</option><option value="high">ราคาสูงไปต่ำ</option>
        </select>
      </div>
      {screen==="market"&&(query.trim()||category||priceBand||stockOnly)&&<div className="active-filters" aria-label="ตัวกรองที่ใช้อยู่">
        {query.trim()&&<button type="button" onClick={()=>updateQuery("")} aria-label="ล้างคำค้นจากตัวกรอง">คำค้น: {query.trim()} <Icon name="close"/></button>}
        {category&&<button type="button" onClick={()=>applyCategory("")} aria-label="ล้างหมวดหมู่">{labels[category]} <Icon name="close"/></button>}
        {priceBand&&<button type="button" onClick={()=>move(screen,{priceBand:""})} aria-label="ล้างช่วงราคา">{bands.find(([key])=>key===priceBand)?.[1]} <Icon name="close"/></button>}
        {stockOnly&&<button type="button" onClick={()=>move(screen,{stockOnly:false})} aria-label="ล้างตัวกรองสต็อก">มีสต็อก <Icon name="close"/></button>}
      </div>}
      {status==="loading" && <p role="status" className="empty">กำลังโหลดสินค้า…</p>}
      {(status==="error"||status==="missing") && <div className="empty" role="status"><p>{status==="error"?"ยังโหลดสินค้าไม่ได้":"ยังไม่ได้เชื่อม API แค็ตตาล็อก"}</p>{status==="error"&&<button onClick={()=>setRetry(x=>x+1)}>ลองใหม่</button>}</div>}
      {status==="ready"&&visible.length===0&&<div className="empty"><p role="status">ไม่พบสินค้าที่ตรงตัวกรอง{result?.nextCursor?" ในรายการที่โหลด":""}</p>{(query||category||priceBand||stockOnly)&&<button type="button" onClick={resetCatalog}>ล้างตัวกรอง</button>}</div>}
      {status==="ready"&&visible.length>0&&<div className="grid">{visible.map(x=><article className="legacy-product" key={x.id}>
        <button type="button" className="tile" onClick={()=>openProduct(x)}><div className="photo">{thumb(x)?<img src={thumb(x)} alt="" loading="lazy"/>:<Icon name="image"/>}</div><div className="info"><strong>{x.title}</strong><p>{money(x.priceSatang)}</p>{x.storeName&&<small>{x.storeName}</small>}<small className="item-availability" data-available={x.available===true}>{x.available?"มีสินค้า":"สินค้าหมด"}</small></div></button>
        <button type="button" className="tile-save" aria-label={"รายการโปรด "+x.title} aria-pressed={saved.some(item=>item.id===x.id)} onClick={()=>toggleSaved(x)}><Icon name="heart"/></button>
      </article>)}</div>}
      {screen==="market"&&status==="ready"&&result.nextCursor&&<div className="catalog-more">
        {more==="error"&&<p role="status">โหลดสินค้าเพิ่มไม่สำเร็จ รายการเดิมยังอยู่</p>}
        <button className="workspace-action" type="button" disabled={more==="loading"} onClick={loadMore}>{more==="loading"?"กำลังโหลด…":more==="error"?"ลองโหลดสินค้าเพิ่มอีกครั้ง":"โหลดสินค้าเพิ่ม"}</button>
      </div>}
      {feedback&&!selected&&<p role="status" className="section-meta">{feedback}</p>}
      </section></div></>}
    </main>
    <footer className="shop-footer"><strong>VelShop</strong>{!connectedCommerce&&<span>แค็ตตาล็อกสำหรับทดลองใช้งาน · ยังไม่เปิดสั่งซื้อหรือชำระเงิน</span>}{screen==="home"&&<a href="#catalog">ดูรายการสินค้า</a>}</footer>
    {cartOpen&&<CartDrawer {...cartProps} onClose={()=>setCartOpen(false)}/>}
    {selected&&<ProductDialog key={selected.id??"invalid"} item={selected} apiOrigin={apiOrigin} inquiry={showInquiries?product=><ShopInquiries origin={commerceOrigin} catalog={apiOrigin} product={product} onSent={()=>go("messages")}/>:null} onClose={()=>{clearProduct();setFeedback("");}} saved={saved.some(x=>x.id===selected.id)} onSave={toggleSaved} feedback={feedback} onAdd={(product)=>{if(connectedCommerce&&product.variantId){clearProduct({restoreEntry:false});router.push("/checkout?variant="+encodeURIComponent(product.variantId));return;}if(change(product,1,{recordAdd:true})){clearProduct();setCartNotice("เพิ่มลงตะกร้าแล้ว: "+product.title);}}} />}
  </div>;
}
function ProductDialog({item,apiOrigin,onClose,onAdd,saved,onSave,feedback,inquiry}) {
  const [detail,setDetail]=useState(null);
  const [ask,setAsk]=useState(false);
  const [brokenPhoto,setBrokenPhoto]=useState("");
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
  const photo=thumb(shown);
  const showPhoto=photo&&photo!==brokenPhoto&&state!=="unavailable";
  const price=chosen?.priceSatang??detail?.priceSatang;
  const displayPrice=state==="ready"&&Number.isSafeInteger(price)&&price>=0;
  return <dialog id="product-dialog" aria-labelledby="product-title" onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
    <div className="detail">
      <div className="product-top">
        <span>VelShop <span aria-hidden="true">/</span> รายละเอียดสินค้า</span>
        <button type="button" aria-label="ปิดรายละเอียด" className="close" onClick={onClose} autoFocus><Icon name="close"/></button>
      </div>
      <div className="product-scroll">
        <div className="product-overview">
          {state!=="unavailable"&&<div className="product-media">
            {showPhoto?<img src={photo} alt={shown.title?"ภาพสินค้า "+shown.title:""} onError={()=>setBrokenPhoto(photo)}/>:<div className="product-media-empty" aria-hidden="true"><Icon name="image"/></div>}
          </div>}
          <div className="product-main">
            {state!=="unavailable"&&shown.storeName&&<p className="product-store"><Icon name="store"/>{shown.storeName}</p>}
            <h2 id="product-title">{state==="unavailable"?"ไม่พบสินค้านี้":shown.title||"รายละเอียดสินค้า"}</h2>
            {state==="loading"&&<p className="product-status" role="status">กำลังตรวจราคาและสต็อกล่าสุด…</p>}
            {state==="unavailable"&&<p className="product-status" role="status">สินค้านี้อาจถูกนำออกหรือเปิดจากลิงก์ที่ไม่ถูกต้อง</p>}
            {state==="error"&&<div className="product-status" data-error="true"><p role="status">โหลดตัวเลือกสินค้าไม่ได้ โปรดตรวจการเชื่อมต่อแล้วลองใหม่</p><button type="button" className="retry" onClick={()=>{setState("loading");setAttempt(x=>x+1);}}>ลองใหม่</button></div>}
            {state==="ready"&&<>
              <div className="product-share">
                <button type="button" onClick={copyLink}><Icon name="link"/>คัดลอกลิงก์สินค้า</button>
                <button type="button" aria-pressed={saved} onClick={()=>onSave(detail)}><Icon name="heart"/> {saved?"บันทึกแล้ว":"บันทึกรายการโปรด"}</button>
                {shareStatus&&<span role="status">{shareStatus}</span>}
                {shareLink&&<input aria-label="ลิงก์สินค้า" value={shareLink} readOnly onFocus={e=>e.target.select()}/>}
              </div>
              {feedback&&<p role="status">{feedback}</p>}
              {detail.variants.length>0&&<fieldset className="variants"><legend>ตัวเลือกสินค้า</legend>
                {detail.variants.map(v=><label key={v.id}><input type="radio" name="variant" checked={variantId===v.id} disabled={v.available!==true} onChange={()=>setVariantId(v.id)}/><span>{v.sku}<small>{v.available===true?"มีสินค้า":"สินค้าหมด"}</small></span><strong>{money(v.priceSatang)}</strong></label>)}
              </fieldset>}
              {available&&<p className="product-availability"><span aria-hidden="true"/>มีสินค้าพร้อมสั่ง</p>}
            </>}
          </div>
        </div>
        {state==="ready"&&<div className="product-more">
          <h3>ข้อมูลสินค้า</h3>
          <p>{shown.description||"ยังไม่มีรายละเอียดสินค้า"}</p>
          {inquiry&&<div className="inquiry-product">
            <button type="button" className="workspace-action" aria-expanded={ask} aria-controls="product-inquiry" onClick={()=>setAsk(x=>!x)}><Icon name="message"/>สอบถามร้านค้า</button>
            <div id="product-inquiry" hidden={!ask}>{ask&&inquiry(detail)}</div>
          </div>}
        </div>}
      </div>
      {state!=="unavailable"&&<div className="product-buy">
        {displayPrice&&<div className="product-price"><small>{chosen?"ราคาตัวเลือกนี้":"ราคาสินค้า"}</small><p className="price">{money(price)}</p></div>}
        <button type="button" className="add" disabled={!purchasable} onClick={()=>{if(chosen&&detail)onAdd({...detail,variantId:chosen.id,sku:chosen.sku,priceSatang:chosen.priceSatang});}}>
          {purchasable&&<Icon name="cart"/>}{label}
        </button>
      </div>}
    </div>
  </dialog>;
}

function WorkspacePage({screen,go,showAccount,saved,activity,compact,resetOpen,setResetOpen,openProduct,toggleSaved,onCompact,onReset,feedback,inquiries,orders}) {
  const labels={orders:["คำสั่งซื้อของฉัน","ประวัติจากบัญชีผู้ซื้อในระบบทดสอบ"],profile:["โปรไฟล์","จัดการสิ่งที่บันทึกและการตั้งค่าของคุณ"],messages:["ข้อความ","กล่องข้อความและกิจกรรมของคุณ"],saved:["รายการโปรด","สินค้าที่บันทึกไว้ในเบราว์เซอร์นี้"],settings:["ตั้งค่า","ปรับวิธีใช้งาน VelShop บนเบราว์เซอร์นี้"]};
  const [title,description]=labels[screen];
  const date=new Intl.DateTimeFormat("th-TH",{dateStyle:"short",timeStyle:"short"});
  return <section className="shop-workspace">
    {["saved","settings","orders"].includes(screen)&&<button type="button" className="back" onClick={()=>go("profile")}>‹ โปรไฟล์</button>}
    <div className="workspace-heading"><p className="eyebrow">พื้นที่ของคุณ</p><h1>{title}</h1><p>{description}</p></div>
    {screen==="profile"&&<>
      <div className="workspace-card identity"><span className="workspace-icon"><Icon name="user"/></span><div><h2>{showAccount?"บัญชี VelShop":"ผู้เยี่ยมชม"}</h2><p>{showAccount?"จัดการโปรไฟล์ รูปภาพ และที่อยู่ในหน้าบัญชี":"ยังไม่เปิดสมัครสมาชิกบนเว็บทดสอบ รายการโปรดและการตั้งค่าจะอยู่ในเบราว์เซอร์นี้เท่านั้น"}</p></div>{showAccount&&<Link className="workspace-action" href="/account">จัดการบัญชี</Link>}</div>
      <div className="workspace-shortcuts">
        {[...(orders?[["orders","bag","คำสั่งซื้อของฉัน","ดูประวัติคำสั่งซื้อทดสอบ"]]:[]),["saved","heart","รายการโปรด",saved.length+" รายการ"],["cart","bag","ตะกร้าของฉัน","ดูรายการและแก้จำนวน"],["messages","message","ข้อความ","ดูสถานะและกิจกรรม"],["settings","settings","ตั้งค่า","ปรับการแสดงผลและข้อมูลในเบราว์เซอร์"]].map(([p,i,t,d])=><button key={p} type="button" className="workspace-card workspace-row" onClick={()=>go(p)}><span className="workspace-icon"><Icon name={i}/></span><span><strong>{t}</strong><small>{d}</small></span><Icon name="arrow"/></button>)}
      </div>
    </>}
    {screen==="orders"&&(orders??<div className="workspace-card"><p>ยังไม่เปิดดูประวัติคำสั่งซื้อบนเว็บทดสอบนี้</p><button type="button" className="workspace-action" onClick={()=>go("market")}>กลับไปตลาด</button></div>)}
    {screen==="messages"&&<>
      {inquiries??<div className="workspace-card identity"><span className="workspace-icon"><Icon name="message"/></span><div><h2>แชตกับร้านค้า</h2><p>ยังไม่เปิดส่งข้อความระหว่างผู้ซื้อกับร้านค้าบนเว็บทดสอบ</p></div></div>}
      <div className="workspace-card"><h2>กิจกรรมในเบราว์เซอร์นี้</h2>{activity.length?<ul className="workspace-list">{activity.map((x,i)=><li key={x.id+":"+x.at+":"+i}><button type="button" className="workspace-row workspace-list-button" onClick={()=>openProduct(x)}><span className="workspace-icon"><Icon name={x.kind==="saved"?"heart":"bag"}/></span><span><strong>{x.title}</strong><small>{x.kind==="saved"?"บันทึกรายการโปรด":"เพิ่มลงตะกร้า"} · {date.format(x.at)}</small></span><Icon name="arrow"/></button></li>)}</ul>:<><p>เมื่อบันทึกสินค้า หรือเพิ่มสินค้าลงตะกร้า กิจกรรมจะแสดงที่นี่</p><button className="workspace-action" type="button" onClick={()=>go("market")}>เปิดตลาด</button></>}</div>
    </>}
    {screen==="saved"&&<div className="workspace-card"><h2>{saved.length} รายการ</h2>{saved.length?<ul className="workspace-list">{saved.map(x=><li className="save-row" key={x.id}><button className="workspace-row workspace-list-button" type="button" onClick={()=>openProduct(x)}><span className="workspace-icon"><Icon name="heart"/></span><span><strong>{x.title}</strong><small>เปิดดูราคาและสต็อกล่าสุด</small></span><Icon name="arrow"/></button><button className="workspace-action" type="button" aria-label={"นำ "+x.title+" ออกจากรายการโปรด"} onClick={()=>toggleSaved(x)}>นำออก</button></li>)}</ul>:<><p>เปิดรายละเอียดสินค้า แล้วกดบันทึกเพื่อเก็บไว้ดูทีหลัง</p><button className="workspace-action" type="button" onClick={()=>go("market")}>เลือกดูสินค้า</button></>}</div>}
    {screen==="settings"&&<>
      <div className="workspace-card"><h2>การแสดงผล</h2><label className="workspace-switch"><span><strong>แสดงสินค้าแบบกะทัดรัด</strong><small>ลดความสูงของรูปในการ์ดสินค้าเพื่อดูรายการได้มากขึ้น</small></span><input type="checkbox" checked={compact} onChange={e=>onCompact(e.target.checked)}/></label></div>
      <div className="workspace-card"><h2>ข้อมูลในเบราว์เซอร์</h2><p>ตะกร้า รายการโปรด กิจกรรม และการแสดงผลจะไม่ซิงก์ข้ามเครื่อง</p>{resetOpen?<div><p role="status">ต้องการล้างข้อมูล VelShop ทั้งหมดในเบราว์เซอร์นี้หรือไม่?</p><div className="workspace-controls"><button type="button" className="workspace-action danger" onClick={onReset}>ยืนยันล้างข้อมูล</button><button type="button" className="workspace-action" onClick={()=>setResetOpen(false)}>ยกเลิก</button></div></div>:<button type="button" className="workspace-action" onClick={()=>setResetOpen(true)}>ล้างข้อมูลในเบราว์เซอร์</button>}{feedback&&<p role="status">{feedback}</p>}</div>
    </>}
  </section>;
}
