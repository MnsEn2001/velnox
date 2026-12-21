"use client";

import { useRef, useState } from "react";
import "./seller-workspace.css";
import SellerOrders from "./seller-orders.jsx";

const money = new Intl.NumberFormat("th-TH", {style:"currency",currency:"THB"});
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const categories = {fashion:"แฟชั่น",tech:"เทคโนโลยี",home:"บ้านและไลฟ์สไตล์",beauty:"บิวตี้"};
const statuses = {draft:"ฉบับร่าง",review:"รอตรวจสอบ",published:"เผยแพร่แล้ว",suspended:"ระงับ"};
const storeStatuses = {draft:"ฉบับร่าง",pending:"รอตรวจสอบ",approved:"อนุมัติแล้ว",rejected:"ไม่อนุมัติ",suspended:"ระงับ",closed:"ปิดร้าน"};
const paths = {
  storeList: "/v1/seller/stores",
  store: store => "/v1/seller/stores/"+id(store),
  products: store => "/v1/seller/stores/"+id(store)+"/products",
};
function id(value) {
  if (typeof value !== "string" || !uuid.test(value)) throw new Error("invalid id");
  return value;
}
function verifiedOrigin(management, catalog) {
  try {
    const url = new URL(management);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
    if (catalog && new URL(catalog).origin === url.origin) return null;
    return url.origin;
  } catch {return null;}
}
function Icon({kind}) {
  const shapes={
    brand:<path d="m12 2 10 5.5v9L12 22 2 16.5v-9zM2 7.5 12 13l10-5.5M12 13v9M7 4.8l10 5.5v8.8M17 4.8 7 10.3v8.8"/>,
    store:<><path d="M3 10l2-6h14l2 6M4 12v8h16v-8M9 20v-6h6v6"/><path d="M3 10a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0"/></>,
    bag:<><path d="M4 8h16l1 13H3z"/><path d="M8 10V6a4 4 0 0 1 8 0v4"/></>,
    person:<><circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></>,
    search:<><circle cx="10" cy="10" r="5"/><path d="m14 14 5 5"/></>,
    chat:<path d="M4 5h16v11H9l-5 4zM8 9h8M8 12h6"/>,
    box:<><path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="m3 7 9 4 9-4M12 11v10"/></>,
    shield:<><path d="m12 22 6-4a6 6 0 0 0 3-5V6l-9-4-9 4v7a6 6 0 0 0 3 5z"/><path d="m9 12 2 2 4-4"/></>,
    logout:<><path d="M11 5H5v14h6m3-4 3-3-3-3m3 3H9"/></>,
    plus:<path d="M12 5v14M5 12h14"/>,
    check:<path d="m5 12 4 4 10-10"/>,
    list:<><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/></>,
    lock:<><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 1 1 8 0v4"/></>,
  };
  return <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{shapes[kind]}</svg>;
}
function priceSatang(input) {
  if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(input)) return null;
  const [baht, change=""]=input.split(".");
  const value=Number(baht)*100+Number(change.padEnd(2,"0"));
  return Number.isSafeInteger(value) && value>0 ? value : null;
}
const skuPattern=/^[A-Z0-9][A-Z0-9._-]{0,63}$/;
function readPriceAndStock(price, stock) {
  const priceSatangValue=priceSatang(String(price));
  const stockText=String(stock);
  if(priceSatangValue===null || !/^\d{1,7}$/.test(stockText) || Number(stockText)>1_000_000) return null;
  return {priceSatang:priceSatangValue,stock:Number(stockText)};
}
function priceInput(value) {
  return Number.isSafeInteger(value) && value>0 ? Math.floor(value/100)+"."+String(value%100).padStart(2,"0") : "";
}
const priceError="ราคาเป็นบาทไม่เกิน 2 ตำแหน่ง และจำนวนต้องเป็นจำนวนเต็ม 0–1,000,000";
function CatalogFields({product}) {
  return <>
    <label>ชื่อสินค้า<input name="title" required maxLength={120} defaultValue={product?.title??""}/></label>
    <label>รายละเอียด<textarea name="description" rows={3} maxLength={5000} defaultValue={product?.description??""}/></label>
    <label>หมวดหมู่<select name="category" required defaultValue={product?.category??""}>
      <option value="">เลือกหมวด</option>
      {product?.category&&!Object.hasOwn(categories,product.category)&&<option value={product.category}>{product.category}</option>}
      {Object.entries(categories).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select></label>
  </>;
}
function VariantFields({variant}) {
  return <div className="mg-fields">
    <label>ราคา (บาท)<input name="price" required inputMode="decimal" placeholder="199.00" maxLength={11} defaultValue={priceInput(variant?.priceSatang)}/></label>
    <label>จำนวนคงเหลือ<input name="stock" inputMode="numeric" required maxLength={7} defaultValue={variant?.stock??""}/></label>
  </div>;
}
function productFields(f) {
  return {title:String(f.get("title")).trim(),description:String(f.get("description")).trim(),category:String(f.get("category"))};
}
function messageFor(error) {
  if (error?.status === 401) return "ยืนยันตัวตนไม่สำเร็จหรือเซสชันหมดอายุ";
  if (error?.status === 403) return "บัญชีนี้ไม่มีสิทธิ์หรือยังไม่ได้ยืนยัน MFA";
  if (error?.status === 404) return "ไม่พบรายการนี้ หรือระบบจัดการยังไม่พร้อม";
  if (error?.status === 409) return "สถานะเปลี่ยนไปแล้ว กรุณาโหลดรายการใหม่";
  if (error?.status === 400) return "ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบแล้วลองใหม่";
  return "เชื่อมต่อระบบจัดการไม่ได้ กรุณาลองใหม่";
}
export default function SellerWorkspace({enabled,inquiriesEnabled,ordersEnabled=false,managementOrigin,catalogOrigin}) {
  const origin=enabled?verifiedOrigin(managementOrigin,catalogOrigin):null;
  const [view,setView]=useState("shop"), [inbox,setInbox]=useState(null), [thread,setThread]=useState(null);
  const lock=useRef(false);
  const inboxPath=()=>"/v1/seller/stores/"+id(storeId)+"/inquiries";
  const stamp=new Intl.DateTimeFormat("th-TH",{dateStyle:"short",timeStyle:"short",timeZone:"Asia/Bangkok"});
  function navigate(next) {
    if(lock.current)return;
    setView(next);setThread(null);setError("");setNotice("");
    if(next==="inquiries"&&session&&storeId&&activeStore?.canSell) reloadInbox();
    if(next==="shop"&&session&&storeId) refreshStores();
  }
  function reloadInbox() {
    setInbox(null);setThread(null);
    void run(async()=>setInbox((await api(inboxPath(),{access:session.accessToken})).items));
  }
  function readThread(row) {
    setThread(null);
    void run(async()=>setThread(await api(inboxPath()+"/"+id(row.id),{access:session.accessToken})));
  }
  function reply(event) {
    event.preventDefault();
    const form=event.currentTarget,text=String(new FormData(form).get("text")).trim();
    if(!text){setError("พิมพ์ข้อความก่อนส่ง");return;}
    void run(async()=>{
      const result=await api(inboxPath()+"/"+id(thread.thread.id)+"/messages",{method:"POST",access:session.accessToken,body:{text}});
      setInbox(rows=>[result.thread,...rows.filter(x=>x.id!==result.thread.id)]);
      setThread(previous=>({thread:result.thread,messages:[...previous.messages,result.message].slice(-100)}));
      form.reset();setNotice("ส่งข้อความแล้ว");
    });
  }
  const [session,setSession]=useState(null), [challenge,setChallenge]=useState(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState(""), [notice,setNotice]=useState("");
  const [stores,setStores]=useState([]), [storeId,setStoreId]=useState("");
  const [items,setItems]=useState([]),[nextCursor,setNextCursor]=useState(null), [selected,setSelected]=useState(null);
  const [storeRole,setStoreRole]=useState(null),[editingStore,setEditingStore]=useState(false);
  const [editingProduct,setEditingProduct]=useState(false),[editingVariant,setEditingVariant]=useState(null);
  const [draftVariantRows,setDraftVariantRows]=useState([1]);
  const nextVariantRow=useRef(2);
  const [productQuery,setProductQuery]=useState(""),[productStatus,setProductStatus]=useState("all");
  const activeStore=stores.find(store=>store.id===storeId);
  async function api(path, options={}) {
    if(!origin) throw new Error("management unavailable");
    const {method="GET",body,access}=options;
    const headers={Accept:"application/json"};
    if(body!==undefined) headers["Content-Type"]="application/json";
    if(access) headers.Authorization="Bearer "+access;
    const response=await fetch(origin+path,{
      method,headers,body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",redirect:"error",
      credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(12000),
    });
    if(!response.ok) throw Object.assign(new Error("management request failed"),{status:response.status});
    return response.json();
  }
  function clearData() {
    setStores([]); setStoreId(""); setStoreRole(null); setEditingStore(false); setItems([]); setNextCursor(null); setSelected(null); setInbox(null); setThread(null); setView("shop"); setEditingProduct(false); setEditingVariant(null); setDraftVariantRows([1]); setProductQuery(""); setProductStatus("all");
  }
  function usePage(result,append=false) {
    const rows=Array.isArray(result?.items)?result.items:[];
    if(append) setItems(previous=>[...previous,...rows]);
    else setItems(rows);
    setNextCursor(uuid.test(result?.nextCursor ?? "")?result.nextCursor:null);
  }
  async function run(fn,clearOn401=true) {
    if(lock.current) return;
    lock.current=true;setBusy(true);setError("");setNotice("");
    try { await fn(); }
    catch(error) {
      if(clearOn401 && error?.status===401) {setSession(null);clearData();}
      setError(messageFor(error));
    } finally {lock.current=false;setBusy(false);}
  }
  async function acceptTokens(tokens) {
    if (typeof tokens?.accessToken!=="string"||!tokens.accessToken||typeof tokens.refreshToken!=="string"||!tokens.refreshToken) throw new Error("missing token");
    setChallenge(null);clearData();setSession(tokens);
    const result=await api(paths.storeList,{access:tokens.accessToken});
    setStores(Array.isArray(result?.items)?result.items:[]);
  }
  function login(event) {
    event.preventDefault();
    const form=event.currentTarget, values=new FormData(form);
    const email=String(values.get("email")),password=String(values.get("password"));
    form.reset();
    void run(async()=>{
      const answer=await api("/v1/auth/login",{method:"POST",body:{email,password}});
      if(answer?.mfaRequired===true && typeof answer.challengeToken==="string" && answer.challengeToken) setChallenge(answer.challengeToken);
      else await acceptTokens(answer);
    });
  }
  function verify(event) {
    event.preventDefault();
    const form=event.currentTarget, values=new FormData(form), code=String(values.get("code")).trim();
    form.reset();
    void run(async()=>{
      await acceptTokens(await api("/v1/auth/mfa/verify",{method:"POST",body:{challengeToken:challenge,code}}));
    },false);
  }
  function logout() {
    void run(async()=>{
      const refreshToken=session?.refreshToken;
      setSession(null);setChallenge(null);clearData();
      if(refreshToken) await api("/v1/auth/logout",{method:"POST",body:{refreshToken}});
    },false);
  }
  function rememberStore(store) {
    setStores(rows=>rows.some(row=>row.id===store.id) ? rows.map(row=>row.id===store.id?store:row) : [store,...rows]);
  }
  async function loadStore(next, pendingView=view) {
    const result=await api(paths.store(next),{access:session.accessToken});
    rememberStore(result.store);setStoreRole(result.role);
    if(pendingView==="inquiries"&&inquiriesEnabled&&result.store.canSell)
      setInbox((await api(paths.store(next)+"/inquiries",{access:session.accessToken})).items);
    if(pendingView==="shop"&&result.store.canSell)
      usePage(await api(paths.products(next),{access:session.accessToken}));
  }
  function activateStore(next) {
    if (next===storeId || lock.current) return;
    clearProducts();setInbox(null);setThread(null);setStoreRole(null);setEditingStore(false);setStoreId(next);
    if(next) void run(()=>loadStore(next));
  }
  function refreshStores() {
    void run(async()=>{
      const result=await api(paths.storeList,{access:session.accessToken});
      const rows=Array.isArray(result?.items)?result.items:[];
      setStores(rows);
      if(!storeId||!rows.some(row=>row.id===storeId)){
        setStoreId("");setStoreRole(null);clearProducts();return;
      }
      setEditingStore(false);
      clearProducts();
      await loadStore(storeId,"shop");
    });
  }
  function saveStore(event, editing=false) {
    event.preventDefault();
    const form=event.currentTarget,values=new FormData(form);
    const name=String(values.get("name")).trim(),description=String(values.get("description")).trim();
    if(!name){setError("กรุณากรอกชื่อร้านค้า");return;}
    void run(async()=>{
      const changed=await api(editing?paths.store(storeId):paths.storeList,{
        method:editing?"PATCH":"POST",access:session.accessToken,body:{name,description},
      });
      rememberStore(changed);setStoreId(changed.id);setStoreRole("seller_owner");
      setEditingStore(false);clearProducts();form.reset();
      setNotice(editing?"บันทึกข้อมูลร้านค้าแล้ว":"สร้างฉบับร่างร้านค้าแล้ว");
    });
  }
  function submitStore(){
    if(storeRole!=="seller_owner"||!["draft","rejected"].includes(activeStore?.status))return;
    void run(async()=>{
      const changed=await api(paths.store(storeId)+"/submit",{method:"POST",access:session.accessToken});
      rememberStore(changed);setEditingStore(false);setNotice("ส่งคำขอเปิดร้านให้ VelCenter ตรวจสอบแล้ว");
    });
  }
  function clearProducts(){setItems([]);setNextCursor(null);setSelected(null);setEditingProduct(false);setEditingVariant(null);setDraftVariantRows([1]);setProductQuery("");setProductStatus("all");}
  function reload(append=false) {
    const path=paths.products(storeId);
    void run(async()=>usePage(await api(path+(append&&nextCursor?"?cursor="+encodeURIComponent(nextCursor):""),{access:session.accessToken}),append));
  }
  function createDraft(event) {
    event.preventDefault();
    const form=event.currentTarget,f=new FormData(form),prices=f.getAll("price"),stocks=f.getAll("stock");
    const skus=f.getAll("sku").map(value=>String(value).trim().toUpperCase());
    if(skus.length<1||skus.length>20||skus.some(sku=>!skuPattern.test(sku))) {
      setError("รหัสสินค้าต้องเริ่มด้วย A–Z หรือ 0–9 และใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข จุด ขีดกลาง หรือขีดล่าง");return;
    }
    if(new Set(skus).size!==skus.length){setError("รหัสสินค้าของแต่ละตัวเลือกต้องไม่ซ้ำกัน");return;}
    const amounts=skus.map((_,i)=>readPriceAndStock(prices[i],stocks[i]));
    if(amounts.some(value=>value===null)){setError(priceError);return;}
    const body={...productFields(f),variants:skus.map((sku,i)=>({sku,...amounts[i]}))};
    if(!body.title){setError("กรุณากรอกชื่อสินค้า");return;}
    void run(async()=>{
      const newDraft=await api(paths.products(storeId),{method:"POST",access:session.accessToken,body});
      setItems(previous=>[newDraft,...previous.filter(x=>x.id!==newDraft.id)]);setSelected(null);
      form.reset();setDraftVariantRows([1]);setNotice("บันทึกฉบับร่างแล้ว ยังไม่แสดงในหน้าร้าน");
    });
  }
  function saveProduct(event) {
    event.preventDefault();
    if(!selected||selected.status!=="draft")return;
    const productId=selected.id,body=productFields(new FormData(event.currentTarget));
    if(!body.title){setError("กรุณากรอกชื่อสินค้า");return;}
    void run(async()=>{
      const saved=await api(paths.products(storeId)+"/"+id(productId),{method:"PATCH",access:session.accessToken,body});
      setItems(previous=>previous.map(x=>x.id===productId?saved:x));
      setSelected(saved);setEditingProduct(false);setNotice("บันทึกข้อมูลสินค้าแล้ว");
    });
  }
  function saveVariant(event, variant) {
    event.preventDefault();
    if(!selected||selected.status!=="draft"||variant.reserved!==0)return;
    const values=new FormData(event.currentTarget),body=readPriceAndStock(values.get("price"),values.get("stock"));
    if(!body){setError(priceError);return;}
    void run(async()=>{
      const saved=await api(paths.products(storeId)+"/"+id(selected.id)+"/variants/"+id(variant.id),{method:"PATCH",access:session.accessToken,body});
      setSelected(previous=>({...previous,variants:previous.variants.map(x=>x.id===saved.id?saved:x)}));
      setEditingVariant(null);setNotice("บันทึกราคาและสต็อกแล้ว");
    });
  }
  function open(row) {
    setSelected(null);setEditingProduct(false);setEditingVariant(null);
    const path=paths.products(storeId)+"/"+id(row.id);
    void run(async()=>setSelected(await api(path,{access:session.accessToken})));
  }
  function submitDraft() {
    if(!selected || selected.status!=="draft" || editingProduct || editingVariant)return;
    void run(async()=>{
      const changed=await api(paths.products(storeId)+"/"+id(selected.id)+"/submit",{method:"POST",access:session.accessToken});
      setItems(rows=>rows.map(row=>row.id===changed.id?changed:row));
      setSelected({...selected,...changed});setNotice("ส่งให้ VelCenter ตรวจแล้ว ยังไม่เผยแพร่");
    });
  }
  const tabs=[["shop","ร้านและสินค้า","store"],...(ordersEnabled?[["orders","คำสั่งซื้อ","bag"]]:[]),
    ...(inquiriesEnabled?[["inquiries","ข้อความลูกค้า","chat"]]:[]),["account","บัญชี","person"]];
  const query=productQuery.trim().toLocaleLowerCase("th");
  const visibleProducts=items.filter(item=>uuid.test(item.id)&&(productStatus==="all"||item.status===productStatus)&&
    (!query||item.title?.toLocaleLowerCase("th").includes(query)));
  const headings={
    shop:["จัดการหน้าร้าน","จัดการข้อมูลร้านและตรวจสถานะสินค้าก่อนเผยแพร่ใน VelShop"],
    orders:["คำสั่งซื้อ","ดูรายการคำสั่งซื้อที่อยู่ในความรับผิดชอบของร้านที่เลือก"],
    inquiries:["ข้อความลูกค้า","อ่านและตอบคำถามเกี่ยวกับสินค้าของร้านจากผู้ซื้อ"],
    account:["บัญชีร้านค้า","จัดการการเข้าใช้งานและเซสชันในเบราว์เซอร์นี้"],
  };
  return <div className="mg-shell">
    <header className="mg-header"><div>
      <div className="mg-brand"><span className="mg-mark"><Icon kind="brand"/></span><strong>VelSeller</strong></div>
      {session&&<nav className="seller-tabs" aria-label="เมนูผู้ขาย">
        {tabs.map(([key,label,icon])=><button key={key} type="button" data-view={key} aria-label={label} aria-current={view===key?"page":undefined} onClick={()=>navigate(key)} disabled={busy}><Icon kind={icon}/><span>{label}</span></button>)}
      </nav>}
      {session&&<button type="button" className="mg-secondary seller-header-logout" aria-label="ออกจากระบบ" onClick={logout} disabled={busy}><Icon kind="logout"/><span>ออกจากระบบ</span></button>}
    </div></header>
    <main>
      <div className="mg-heading seller-heading"><span>VELSELLER · ศูนย์ผู้ขาย</span><h1>{headings[view][0]}</h1><p>{headings[view][1]}</p></div>
      {error&&<div role="alert" className="mg-error">{error}</div>}
      {notice&&<div role="status" className="mg-notice"><Icon kind="check"/>{notice}</div>}
      {!origin?<div className="seller-access">
        <section className="mg-card mg-unconfigured"><span className="seller-icon-box"><Icon kind="lock"/></span><h2>ยังไม่เชื่อมต่อระบบจัดการ</h2><p>หน้านี้จะไม่รับข้อมูลเข้าสู่ระบบจนกว่าจะตั้งค่า API สำหรับระบบจัดการผ่าน HTTPS แยกจากหน้าร้าน</p></section>
        <section className="mg-card seller-start"><h2>เริ่มขายบน Velnox</h2><ol>
          <li><span>1</span><div><strong>เตรียมข้อมูลร้าน</strong><p>ตั้งชื่อและคำอธิบายร้าน จากนั้นส่งคำขอเปิดร้าน</p></div></li>
          <li><span>2</span><div><strong>รอ VelCenter ตรวจสอบ</strong><p>หากต้องแก้ไข จะเห็นเหตุผลในหน้าจัดการร้าน</p></div></li>
          <li><span>3</span><div><strong>ส่งสินค้าตรวจเพื่อเผยแพร่</strong><p>สร้างฉบับร่างสินค้าได้เมื่อร้านได้รับอนุมัติ</p></div></li>
        </ol></section>
      </div>:
       !session?<section className="mg-card mg-login">
        <div className="mg-section-head"><Icon kind={challenge?"shield":"lock"}/><h2>{challenge?"ยืนยันตัวตนอีกขั้น":"เข้าสู่ระบบ"}</h2></div>
        {challenge?<form onSubmit={verify}>
          <label>รหัสจากแอปยืนยันตัวตน<input name="code" autoComplete="one-time-code" required minLength={6} maxLength={64}/></label>
          <button disabled={busy}>ยืนยันรหัส</button>
          <button type="button" className="mg-secondary" disabled={busy} onClick={()=>{setChallenge(null);setError("");}}>กลับไปเข้าสู่ระบบ</button>
        </form>:<form onSubmit={login}>
          <label>อีเมล<input name="email" type="email" autoComplete="username" required maxLength={254}/></label>
          <label>รหัสผ่าน<input name="password" type="password" autoComplete="current-password" required maxLength={128}/></label>
          <button disabled={busy}>เข้าสู่ระบบ</button>
        </form>}
      </section>:
      <>
      {view==="account"?<section className="mg-card"><h2>บัญชีร้านค้า</h2><p>ร้านค้าที่บัญชีนี้มีสิทธิ์จัดการจะแสดงในตัวเลือกร้านค้า ไม่เก็บเซสชันในเบราว์เซอร์หลังรีเฟรชหน้า</p><button type="button" onClick={logout} disabled={busy}>ออกจากระบบ</button></section>:<section className="mg-card">
        <div className="mg-section-head mg-distribute"><div><Icon kind="box"/><h2>ร้านค้าของคุณ</h2></div>{view==="shop"&&<button type="button" className="mg-secondary" onClick={refreshStores} disabled={busy}>อัปเดตสถานะร้าน</button>}</div>
        <label>เลือกร้านค้า<select value={storeId} onChange={event=>activateStore(event.target.value)} disabled={busy}>
          <option value="">เลือกร้านค้า</option>{stores.filter(store=>uuid.test(store.id)).map(store=><option key={store.id} value={store.id}>{store.name} · {storeStatuses[store.status]||"ไม่ทราบสถานะ"}</option>)}
        </select></label>
        {!stores.length&&<p>ยังไม่มีร้านค้าในบัญชีนี้</p>}
      </section>}
      {view==="shop"&&!storeId&&<section className="mg-card seller-store-form">
        <div className="mg-section-head"><Icon kind="plus"/><h2>เปิดร้านค้าใหม่</h2></div>
        <p>บันทึกข้อมูลเป็นฉบับร่างก่อน แล้วส่งให้ทีม Velnox ตรวจสอบ</p>
        <form onSubmit={saveStore}>
          <label>ชื่อร้านค้า<input name="name" required maxLength={120}/></label>
          <label>คำอธิบายร้านค้า<textarea name="description" rows={3} maxLength={2000}/></label>
          <button disabled={busy}>สร้างฉบับร่างร้านค้า</button>
        </form>
      </section>}
      {view==="shop"&&activeStore&&<section className="mg-card seller-store-form seller-identity">
        <div className="seller-store-cover" aria-hidden="true"/>
        <div className="seller-identity-sheet">
        <div className="seller-identity-title"><span className="seller-icon-box"><Icon kind="store"/></span><div><strong>{activeStore.name}</strong>{activeStore.description&&<p>{activeStore.description}</p>}</div></div>
        <div className="mg-section-head"><Icon kind="shield"/><h2>สถานะร้านค้า</h2><span className="mg-badge" data-status={activeStore.status}>{storeStatuses[activeStore.status]||"ไม่ทราบสถานะ"}</span></div>
        {activeStore.status==="pending"&&<p>ทีม Velnox กำลังตรวจคำขอ ร้านจะลงสินค้าได้หลังจากอนุมัติ</p>}
        {activeStore.status==="rejected"&&activeStore.decisionReason&&<p className="seller-store-reason">เหตุผลที่ไม่อนุมัติ: {activeStore.decisionReason}</p>}
        {storeRole==="seller_owner"&&["draft","rejected"].includes(activeStore.status)&&
          (editingStore?<form onSubmit={event=>saveStore(event,true)} key={storeId}>
            <label>ชื่อร้านค้า<input name="name" required maxLength={120} defaultValue={activeStore.name}/></label>
            <label>คำอธิบายร้านค้า<textarea name="description" rows={3} maxLength={2000} defaultValue={activeStore.description??""}/></label>
            <div className="mg-actions"><button disabled={busy}>บันทึกข้อมูลร้านค้า</button><button className="mg-secondary" type="button" onClick={()=>setEditingStore(false)} disabled={busy}>ยกเลิก</button></div>
          </form>:<div className="mg-actions">
            <button type="button" onClick={submitStore} disabled={busy}>{activeStore.status==="rejected"?"ส่งตรวจสอบร้านอีกครั้ง":"ส่งคำขอเปิดร้าน"}</button>
            <button type="button" className="mg-secondary" onClick={()=>setEditingStore(true)} disabled={busy}>แก้ไขข้อมูลร้านค้า</button>
          </div>)}
        </div>
      </section>}
      {view==="orders" && storeId && ordersEnabled && <SellerOrders key={storeId} origin={origin} storeId={storeId} accessToken={session.accessToken}/>}
      {["orders","inquiries"].includes(view)&&!storeId&&<section className="mg-card seller-empty"><p>เลือกร้านค้าด้านบนเพื่อดูข้อมูลเฉพาะร้านนั้น</p></section>}
      {view==="inquiries"&&activeStore&&!activeStore.canSell&&<section className="mg-card seller-empty"><p>กล่องข้อความจะเปิดให้ร้านค้าเมื่อได้รับอนุมัติ</p></section>}
      {activeStore?.canSell&&view==="inquiries"&&inquiriesEnabled&&<div className="mg-grid">
        <section className="mg-card">
          <div className="mg-section-head mg-distribute"><div><Icon kind="chat"/><h2>กล่องข้อความ</h2></div><button type="button" className="mg-secondary" disabled={busy} onClick={reloadInbox}>โหลดข้อความใหม่</button></div>
          {inbox?.length===0&&<p>ยังไม่มีคำถามเกี่ยวกับสินค้าของร้านนี้</p>}
          {inbox?.length>0&&<ul className="mg-list">{inbox.map(row=><li key={row.id}><button type="button" className="mg-item" aria-pressed={thread?.thread.id===row.id} onClick={()=>readThread(row)} disabled={busy}><span><strong>{row.productTitle}</strong><small>{stamp.format(new Date(row.updatedAt))}</small></span></button></li>)}</ul>}
        </section>
        {thread&&<section className="mg-card"><h2>{thread.thread.productTitle}</h2>
          <ol className="seller-messages">{thread.messages.map(m=><li key={m.id} data-sender={m.sender}><strong>{m.sender==="seller"?"ร้านค้า":"ลูกค้า"}</strong><p>{m.text}</p></li>)}</ol>
          <form onSubmit={reply} key={thread.thread.id}><label>ข้อความตอบกลับ<textarea name="text" rows={3} required maxLength={1000}/></label><button disabled={busy}>ส่งข้อความ</button></form>
        </section>}
      </div>}
      {view==="shop"&&activeStore?.canSell&&<div className="mg-grid">
        <section className="mg-card">
          <div className="mg-section-head mg-distribute"><div><Icon kind="list"/><h2>รายการสินค้า</h2></div><button type="button" className="mg-secondary" onClick={()=>reload()} disabled={busy}>โหลดใหม่</button></div>
          {items.length>0&&<div className="seller-filter">
            <label><span>ค้นหาในรายการที่โหลดแล้ว</span><span className="seller-search"><Icon kind="search"/><input type="search" value={productQuery} onChange={event=>setProductQuery(event.target.value)} placeholder="ค้นหาชื่อสินค้า" maxLength={120}/></span></label>
            <div className="seller-status-filter" role="group" aria-label="ตัวกรองสถานะสินค้า">{[["all","ทั้งหมด"],...Object.entries(statuses)].map(([value,label])=>
              <button key={value} type="button" className="mg-secondary" aria-pressed={productStatus===value} onClick={()=>setProductStatus(value)}>{label}</button>)}</div>
          </div>}
          {!visibleProducts.length&&<div className="seller-empty"><span className="seller-icon-box"><Icon kind="box"/></span><p>{items.length?"ไม่พบสินค้าที่ตรงกับตัวกรองในรายการที่โหลด":"ยังไม่มีรายการสินค้า"}</p></div>}
          <ul className="mg-list seller-product-list">{visibleProducts.map(item=><li key={item.id}>
            <button className="mg-item" type="button" onClick={()=>open(item)} disabled={busy} aria-pressed={selected?.id===item.id}><span><strong>{item.title}</strong><small>{categories[item.category]||item.category}</small></span><span className="mg-badge" data-status={item.status}>{statuses[item.status]||"ไม่ทราบสถานะ"}</span></button>
          </li>)}</ul>
          {nextCursor&&<button type="button" className="mg-secondary" disabled={busy} onClick={()=>reload(true)}>ดูเพิ่ม</button>}
        </section>
        {selected?<section className="mg-card">
          <div className="mg-section-head"><Icon kind="box"/><h2>{selected.title}</h2></div>
          {editingProduct?<form onSubmit={saveProduct} key={selected.id}>
            <CatalogFields product={selected}/>
            <div className="mg-actions"><button disabled={busy}>บันทึกข้อมูลสินค้า</button><button className="mg-secondary" type="button" onClick={()=>setEditingProduct(false)} disabled={busy}>ยกเลิก</button></div>
          </form>:<>
            <p className="seller-product-description">{selected.description||"ยังไม่มีรายละเอียด"}</p>
            {selected.status==="draft"&&<button type="button" className="mg-secondary seller-edit-product" onClick={()=>setEditingProduct(true)} disabled={busy||Boolean(editingVariant)}>แก้ไขข้อมูลสินค้า</button>}
          </>}
          <h3 className="seller-variant-heading">รหัสสินค้า ราคา และจำนวน</h3>
          <ul className="seller-variant-list">{selected.variants?.map(v=><li key={v.id}>
            <div className="seller-variant-summary">
              <span><strong>{v.sku}</strong><small>{money.format(v.priceSatang/100)} · คงเหลือ {v.stock}{v.reserved>0?" · จองแล้ว "+v.reserved:""}</small></span>
              {selected.status==="draft"&&v.reserved===0&&editingVariant!==v.id&&<button type="button" className="mg-secondary" aria-label={"แก้ไขราคาและสต็อก "+v.sku} onClick={()=>setEditingVariant(v.id)} disabled={busy||editingProduct||Boolean(editingVariant)}>แก้ไข</button>}
            </div>
            {editingVariant===v.id&&<form onSubmit={event=>saveVariant(event,v)} aria-label={"ราคาและสต็อก "+v.sku}>
              <VariantFields variant={v}/>
              <div className="mg-actions"><button disabled={busy}>บันทึกราคาและสต็อก</button><button type="button" className="mg-secondary" onClick={()=>setEditingVariant(null)} disabled={busy}>ยกเลิก</button></div>
            </form>}
          </li>)}</ul>
          {selected.status!=="draft"&&<p>แก้ไขได้เฉพาะฉบับร่าง สินค้าที่กำลังตรวจสอบหรือเผยแพร่จะไม่ถูกแก้ไขจากหน้านี้</p>}
          <div className="mg-actions">{selected.status==="draft"&&<button type="button" disabled={busy||editingProduct||Boolean(editingVariant)} onClick={submitDraft}>ส่งตรวจสอบ</button>}<button type="button" className="mg-secondary" disabled={busy} onClick={()=>{setSelected(null);setEditingProduct(false);setEditingVariant(null);}}>กลับไปสร้างฉบับร่าง</button></div>
        </section>: stores.find(s=>s.id===storeId)?.status==="approved"?<section className="mg-card">
          <div className="mg-section-head"><Icon kind="plus"/><h2>สร้างฉบับร่าง</h2></div>
          <form onSubmit={createDraft} key={storeId}>
            <CatalogFields/>
            <div className="seller-variant-create">
            {draftVariantRows.map((row,index)=><fieldset key={row}>
              <legend>ตัวเลือกสินค้า {index+1}</legend>
              <label>รหัสสินค้า (SKU)<input name="sku" required maxLength={64}/></label>
              <VariantFields/>
              {draftVariantRows.length>1&&<button type="button" className="mg-secondary" onClick={()=>setDraftVariantRows(rows=>rows.filter(key=>key!==row))} disabled={busy}>เอาตัวเลือก {index+1} ออก</button>}
            </fieldset>)}
            </div>
            <button type="button" className="mg-secondary" onClick={()=>{const row=nextVariantRow.current++;setDraftVariantRows(rows=>[...rows,row]);}} disabled={busy||draftVariantRows.length>=20}>เพิ่มตัวเลือกสินค้า</button>
            <button disabled={busy}>บันทึกฉบับร่าง</button>
          </form>
        </section>:null}
      </div>}
      </>}
      {busy&&<p role="status" className="mg-loading">กำลังดำเนินการ…</p>}
    </main>
  </div>;
}
