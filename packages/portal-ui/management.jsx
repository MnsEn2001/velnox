"use client";

import { useEffect, useRef, useState } from "react";
import "./management.css";
import CenterAudit from "./center-audit.jsx";

const money = new Intl.NumberFormat("th-TH", {style:"currency",currency:"THB"});
const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const categories = {fashion:"แฟชั่น",tech:"เทคโนโลยี",home:"บ้านและไลฟ์สไตล์",beauty:"บิวตี้"};
const statuses = {draft:"ฉบับร่าง",review:"รอตรวจสอบ",published:"เผยแพร่แล้ว",suspended:"ระงับ"};
const paths = {
  storeList: "/v1/seller/stores",
  products: store => "/v1/seller/stores/"+id(store)+"/products",
  queue: "/v1/admin/catalog/review",
  audit: "/v1/admin/audit/moderation",
  storeQueue: "/v1/admin/stores/review",
  decideStore: (store,action) => "/v1/admin/stores/"+id(store)+"/"+action,
  review: product => "/v1/admin/catalog/products/"+id(product)+"/review"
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
function messageFor(error) {
  if (error?.status === 401) return "ยืนยันตัวตนไม่สำเร็จหรือเซสชันหมดอายุ";
  if (error?.status === 403) return "บัญชีนี้ไม่มีสิทธิ์หรือยังไม่ได้ยืนยัน MFA";
  if (error?.status === 404) return "ไม่พบรายการนี้ หรือระบบจัดการยังไม่พร้อม";
  if (error?.status === 409) return "สถานะเปลี่ยนไปแล้ว กรุณาโหลดรายการใหม่";
  if (error?.status === 400) return "ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบแล้วลองใหม่";
  return "เชื่อมต่อระบบจัดการไม่ได้ กรุณาลองใหม่";
}
export default function Management({surface,managementOrigin,catalogOrigin,queueRequest}) {
  const isAdmin=surface==="admin";
  const origin=verifiedOrigin(managementOrigin,catalogOrigin);
  const [session,setSession]=useState(null), [challenge,setChallenge]=useState(null);
  const [busy,setBusy]=useState(false), [error,setError]=useState(""), [notice,setNotice]=useState("");
  const [section,setSection]=useState("products");
  const [pendingStores,setPendingStores]=useState(null), [storeCursor,setStoreCursor]=useState(null), [selectedStore,setSelectedStore]=useState(null);
  const [stores,setStores]=useState([]), [storeId,setStoreId]=useState("");
  const [items,setItems]=useState([]),[nextCursor,setNextCursor]=useState(null), [selected,setSelected]=useState(null);
  const [auditRows,setAuditRows]=useState(null),[auditCursor,setAuditCursor]=useState(null);
  const [auditFilters,setAuditFilters]=useState({}),[auditReadError,setAuditReadError]=useState(false);
  const processedQueueRequest=useRef(null);
  useEffect(()=>{
    if(!isAdmin||!session||busy||!queueRequest||processedQueueRequest.current===queueRequest)return;
    processedQueueRequest.current=queueRequest;
    showSection(queueRequest.section);
  },[isAdmin,session,busy,queueRequest]);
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
    setStores([]); setStoreId(""); setItems([]); setNextCursor(null); setSelected(null);
    setSection("products");setPendingStores(null);setStoreCursor(null);setSelectedStore(null);
    setAuditRows(null);setAuditCursor(null);setAuditFilters({});setAuditReadError(false);
    processedQueueRequest.current=null;
  }
  function usePage(result,append=false) {
    const rows=Array.isArray(result?.items)?result.items:[];
    if(append) setItems(previous=>[...previous,...rows]);
    else setItems(rows);
    setNextCursor(uuid.test(result?.nextCursor ?? "")?result.nextCursor:null);
  }
  async function run(fn,clearOn401=true) {
    if(busy) return;
    setBusy(true);setError("");setNotice("");
    try { await fn(); }
    catch(error) {
      if(clearOn401 && error?.status===401) {setSession(null);clearData();}
      setError(messageFor(error));
    } finally {setBusy(false);}
  }
  async function acceptTokens(tokens) {
    if (typeof tokens?.accessToken!=="string"||!tokens.accessToken||typeof tokens.refreshToken!=="string"||!tokens.refreshToken) throw new Error("missing token");
    setChallenge(null);clearData();setSession(tokens);
    if(isAdmin) {
      if(queueRequest?.section!=="audit")usePage(await api(paths.queue,{access:tokens.accessToken}));
    }
    else {
      const result=await api(paths.storeList,{access:tokens.accessToken});
      setStores(Array.isArray(result?.items)?result.items:[]);
    }
  }
  function login(event) {
    event.preventDefault();
    const form=event.currentTarget, values=new FormData(form);
    const email=String(values.get("email")),password=String(values.get("password"));
    form.reset();
    void run(async()=>{
      const answer=await api("/v1/auth/login",{method:"POST",body:{email,password}});
      if(answer?.mfaRequired===true && typeof answer.challengeToken==="string" && answer.challengeToken) setChallenge(answer.challengeToken);
      else if(isAdmin) {
        if(typeof answer?.refreshToken==="string") await api("/v1/auth/logout",{method:"POST",body:{refreshToken:answer.refreshToken}}).catch(()=>null);
        setError("VelCenter ต้องใช้บัญชีผู้ตรวจสอบที่เปิด MFA ก่อน");
      } else await acceptTokens(answer);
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
  function activateStore(next) {
    if (next===storeId) return;
    clearProducts();setStoreId(next);
    if (next) void run(async()=>usePage(await api(paths.products(next),{access:session.accessToken})));
  }
  function clearProducts(){setItems([]);setNextCursor(null);setSelected(null);}
  function reload(append=false) {
    const path=isAdmin?paths.queue:paths.products(storeId);
    void run(async()=>usePage(await api(path+(append&&nextCursor?"?cursor="+encodeURIComponent(nextCursor):""),{access:session.accessToken}),append));
  }
  function createDraft(event) {
    event.preventDefault();
    const form=event.currentTarget,f=new FormData(form),satang=priceSatang(String(f.get("price"))),stock=String(f.get("stock"));
    if(satang===null || !/^\d{1,7}$/.test(stock) || Number(stock)>1_000_000) {setError("ราคาเป็นบาทไม่เกิน 2 ตำแหน่ง และจำนวนต้องเป็นจำนวนเต็ม 0–1,000,000");return;}
    const sku=String(f.get("sku")).trim().toUpperCase();
    if(!/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(sku)) {setError("รหัสสินค้าต้องเริ่มด้วย A–Z หรือ 0–9 และใช้ได้เฉพาะตัวอักษรอังกฤษ ตัวเลข จุด ขีดกลาง หรือขีดล่าง");return;}
    const body={title:String(f.get("title")).trim(),description:String(f.get("description")).trim(),category:String(f.get("category")),variants:[{sku,priceSatang:satang,stock:Number(stock)}]};
    void run(async()=>{
      const newDraft=await api(paths.products(storeId),{method:"POST",access:session.accessToken,body});
      setItems(previous=>[newDraft,...previous.filter(x=>x.id!==newDraft.id)]);setSelected(null);
      form.reset();setNotice("บันทึกฉบับร่างแล้ว ยังไม่แสดงในหน้าร้าน");
    });
  }
  function open(row) {
    setSelected(null);
    const path=isAdmin?paths.review(row.id):paths.products(storeId)+"/"+id(row.id);
    void run(async()=>setSelected(await api(path,{access:session.accessToken})));
  }
  function submitDraft() {
    if(!selected || selected.status!=="draft")return;
    void run(async()=>{
      const changed=await api(paths.products(storeId)+"/"+id(selected.id)+"/submit",{method:"POST",access:session.accessToken});
      setItems(rows=>rows.map(row=>row.id===changed.id?changed:row));
      setSelected({...selected,...changed});setNotice("ส่งให้ VelCenter ตรวจแล้ว ยังไม่เผยแพร่");
    });
  }
  function decide(event) {
    event.preventDefault();
    if(!selected)return;
    const f=new FormData(event.currentTarget),reason=String(f.get("reason")).trim(),action=event.nativeEvent.submitter?.value;
    if(reason.length<8||!["approve","reject"].includes(action)){setError("โปรดระบุการตัดสินและเหตุผลอย่างน้อย 8 ตัวอักษร");return;}
    void run(async()=>{
      await api(paths.review(selected.id),{method:"POST",access:session.accessToken,body:{action,reason}});
      setItems(rows=>rows.filter(x=>x.id!==selected.id));setSelected(null);
      setNotice(action==="approve"?"อนุมัติและเผยแพร่สินค้าแล้ว":"ส่งสินค้ากลับเป็นฉบับร่างแล้ว");
    });
  }
  async function loadStoreQueue(append=false) {
    const result=await api(paths.storeQueue+(append&&storeCursor?"?cursor="+encodeURIComponent(storeCursor):""),{access:session.accessToken});
    const rows=Array.isArray(result?.items)?result.items.filter(row=>row?.status==="pending"&&uuid.test(row.id)&&uuid.test(row.reviewVersion)):[];
    setPendingStores(previous=>append?[...(previous||[]),...rows.filter(row=>!previous?.some(item=>item.id===row.id))]:rows);
    setStoreCursor(uuid.test(result?.nextCursor ?? "")?result.nextCursor:null);
    if(!append)setSelectedStore(null);
  }
  async function loadAudit(filters) {
    const append=filters===null;
    const selectedFilters=append?auditFilters:filters;
    if(append&&!auditCursor)return;
    if(!append){setAuditFilters(selectedFilters);setAuditRows(null);setAuditCursor(null);}
    setAuditReadError(false);
    const query=new URLSearchParams(Object.entries(selectedFilters).filter(([,value])=>value));
    if(append)query.set("cursor",auditCursor);
    try {
      const result=await api(paths.audit+(query.size?"?"+query.toString():""),{access:session.accessToken});
      if(!Array.isArray(result?.items))throw new Error("invalid audit response");
      setAuditRows(previous=>append?[...previous,...result.items.filter(row=>!previous.some(existing=>existing.id===row.id))]:result.items);
      setAuditCursor(uuid.test(result.nextCursor??"")?result.nextCursor:null);
    } catch(error) {
      setAuditRows(null);setAuditCursor(null);setAuditReadError(true);
      throw error;
    }
  }
  function showSection(next) {
    if(busy||!["stores","products","audit"].includes(next)||section===next)return;
    setSection(next);setError("");setNotice("");
    if(next==="stores")void run(async()=>loadStoreQueue());
    else if(next==="audit")void run(async()=>loadAudit({}));
    else {setSelected(null);reload();}
  }
  function decideStore(event) {
    event.preventDefault();
    if(!selectedStore||busy)return;
    const form=event.currentTarget, f=new FormData(form), reason=String(f.get("reason")).trim(), action=event.nativeEvent.submitter?.value;
    if(reason.length<8||reason.length>500||!["approve","reject"].includes(action)){setError("โปรดระบุการตัดสินและเหตุผล 8–500 ตัวอักษร");return;}
    void run(async()=>{
      await api(paths.decideStore(selectedStore.id,action),{method:"POST",access:session.accessToken,body:{reason,reviewVersion:selectedStore.reviewVersion}});
      setPendingStores(previous=>(previous||[]).filter(row=>row.id!==selectedStore.id));
      setSelectedStore(null);
      setNotice(action==="approve"?"อนุมัติร้านค้าแล้ว":"ไม่อนุมัติร้านค้าและบันทึกเหตุผลแล้ว");
    });
  }
  const brand=isAdmin?"VelCenter":"VelSeller";
  return <div className="mg-shell">
    <header className="mg-header"><div>
      <div className="mg-brand"><span className="mg-mark"><Icon kind={isAdmin?"shield":"box"}/></span><span><strong>{brand}</strong><small>Velnox Workplace</small></span></div>
      {session&&<button type="button" className="mg-secondary" onClick={logout} disabled={busy}><Icon kind="logout"/>ออกจากระบบ</button>}
    </div></header>
    <main>
      <div className="mg-heading"><span>VELNOX WORKPLACE</span><h1>{isAdmin?"ศูนย์ตรวจสอบร้านค้าและสินค้า":"จัดการหน้าร้าน"}</h1><p>{isAdmin?"ตรวจคำขอเปิดร้านและบันทึกเหตุผลก่อนเผยแพร่สินค้า":"จัดทำฉบับร่างและส่งให้ทีมตรวจสอบก่อนแสดงใน VelShop"}</p></div>
      {error&&<div role="alert" className="mg-error">{error}</div>}
      {notice&&<div role="status" className="mg-notice"><Icon kind="check"/>{notice}</div>}
      {!origin?<section className="mg-card mg-unconfigured"><Icon kind="lock"/><h2>ยังไม่เชื่อมต่อระบบจัดการ</h2><p>หน้านี้จะไม่รับข้อมูลเข้าสู่ระบบจนกว่าจะตั้งค่า API สำหรับระบบจัดการผ่าน HTTPS แยกจากหน้าร้าน</p></section>:
       !session?<section className="mg-card mg-login">
        <div className="mg-section-head"><Icon kind={challenge?"shield":"lock"}/><h2>{challenge?"ยืนยันตัวตนอีกขั้น":"เข้าสู่ระบบ"}</h2></div>
        {challenge?<form onSubmit={verify}>
          <label>รหัสจากแอปยืนยันตัวตน<input name="code" autoComplete="one-time-code" required minLength={6} maxLength={64}/></label>
          <button disabled={busy}>ยืนยันรหัส</button>
          <button type="button" className="mg-secondary" disabled={busy} onClick={()=>{setChallenge(null);setError("");}}>กลับไปเข้าสู่ระบบ</button>
        </form>:<form onSubmit={login}>
          <label>อีเมล<input name="email" type="email" autoComplete="username" required maxLength={254}/></label>
          <label>รหัสผ่าน<input name="password" type="password" autoComplete="current-password" required maxLength={128}/></label>
          {isAdmin&&<p>สำหรับบัญชีผู้ตรวจสอบที่เปิด MFA แล้วเท่านั้น</p>}
          <button disabled={busy}>เข้าสู่ระบบ</button>
        </form>}
      </section>:
      <>
      {!isAdmin&&<section className="mg-card">
        <div className="mg-section-head"><Icon kind="box"/><h2>ร้านค้าของคุณ</h2></div>
        <label>เลือกร้านค้า<select value={storeId} onChange={event=>activateStore(event.target.value)} disabled={busy}>
          <option value="">เลือกร้านค้า</option>{stores.filter(store=>uuid.test(store.id)).map(store=><option key={store.id} value={store.id}>{store.name}{store.status!=="approved"?" (ยังไม่อนุมัติ)":""}</option>)}
        </select></label>
        {!stores.length&&<p>ยังไม่มีร้านค้าในบัญชีนี้</p>}
      </section>}
      {isAdmin&&<nav className="mg-review-nav" aria-label="ประเภทงานตรวจสอบ">
        <button type="button" className="mg-secondary" aria-pressed={section==="products"} onClick={()=>showSection("products")} disabled={busy}>ตรวจสอบสินค้า</button>
        <button type="button" className="mg-secondary" aria-pressed={section==="stores"} onClick={()=>showSection("stores")} disabled={busy}>ตรวจสอบร้านค้า</button>
        <button type="button" className="mg-secondary" aria-pressed={section==="audit"} onClick={()=>showSection("audit")} disabled={busy}>ดูบันทึกการตรวจ</button>
      </nav>}
      {isAdmin&&section==="audit"&&<CenterAudit busy={busy} rows={auditRows} cursor={auditCursor} readError={auditReadError} load={filters=>run(async()=>loadAudit(filters))}/>}
      {isAdmin&&section==="stores"&&<div className="mg-grid">
        <section className="mg-card" aria-labelledby="store-review-queue">
          <div className="mg-section-head mg-distribute"><div><Icon kind="list"/><h2 id="store-review-queue">คิวคำขอเปิดร้าน</h2></div><button type="button" className="mg-secondary" onClick={()=>run(async()=>loadStoreQueue())} disabled={busy}>โหลดคิวร้านค้าใหม่</button></div>
          {pendingStores?.length===0&&<p>ไม่มีร้านที่รอตรวจสอบ</p>}
          <ul className="mg-list">{pendingStores?.map(row=><li key={row.id}>
            <button className="mg-item" type="button" onClick={()=>{setError("");setNotice("");setSelectedStore(row);}} disabled={busy} aria-pressed={selectedStore?.id===row.id}>
              <strong>{row.name}</strong><span className="mg-badge">รอตรวจสอบ</span>
            </button>
          </li>)}</ul>
          {storeCursor&&<button type="button" className="mg-secondary" disabled={busy} onClick={()=>run(async()=>loadStoreQueue(true))}>ดูร้านเพิ่มเติม</button>}
        </section>
        {selectedStore&&<section className="mg-card">
          <div className="mg-section-head"><Icon kind="shield"/><h2>{selectedStore.name}</h2></div>
          <p className="mg-store-description">{selectedStore.description||"ร้านค้ายังไม่ได้ระบุรายละเอียด"}</p>
          <form key={selectedStore.id} onSubmit={decideStore}>
            <p>ผู้ขายจะเห็นเหตุผลหากคำขอไม่ผ่านการอนุมัติ กรุณาไม่ใส่ข้อมูลส่วนบุคคล</p>
            <label>เหตุผลการตรวจร้านค้า<textarea name="reason" rows={3} required minLength={8} maxLength={500}/></label>
            <div className="mg-actions">
              <button type="submit" value="approve" disabled={busy}>อนุมัติร้านค้า</button>
              <button type="submit" value="reject" className="mg-secondary" disabled={busy}>ไม่อนุมัติร้านค้า</button>
            </div>
          </form>
        </section>}
      </div>}
      {((isAdmin&&section==="products")||(!isAdmin&&storeId))&&<div className="mg-grid">
        <section className="mg-card">
          <div className="mg-section-head mg-distribute"><div><Icon kind="list"/><h2>{isAdmin?"คิวรอตรวจสอบ":"รายการสินค้า"}</h2></div><button type="button" className="mg-secondary" onClick={()=>reload()} disabled={busy}>โหลดใหม่</button></div>
          {!items.length&&<p>{isAdmin?"ไม่พบสินค้าที่รอตรวจสอบ":"ยังไม่มีรายการสินค้า"}</p>}
          <ul className="mg-list">{items.filter(item=>uuid.test(item.id)).map(item=><li key={item.id}>
            <button className="mg-item" type="button" onClick={()=>open(item)} disabled={busy} aria-pressed={selected?.id===item.id}><span><strong>{item.title}</strong><small>{categories[item.category]||item.category}</small></span><span className="mg-badge">{statuses[item.status]||"ไม่ทราบสถานะ"}</span></button>
          </li>)}</ul>
          {nextCursor&&<button type="button" className="mg-secondary" disabled={busy} onClick={()=>reload(true)}>ดูเพิ่ม</button>}
        </section>
        {selected?<section className="mg-card">
          <div className="mg-section-head"><Icon kind={isAdmin?"shield":"box"}/><h2>{selected.title}</h2></div>
          <p>{selected.description||"ยังไม่มีรายละเอียด"}</p><dl className="mg-variants">{selected.variants?.map(v=><div key={v.id}><dt>{v.sku}</dt><dd>{money.format(v.priceSatang/100)} · คงเหลือ {v.stock}</dd></div>)}</dl>
          {isAdmin?<form onSubmit={decide}><label>เหตุผลการตรวจ<textarea name="reason" rows={3} required minLength={8} maxLength={500}/></label><div className="mg-actions"><button type="submit" value="approve" disabled={busy}>อนุมัติและเผยแพร่</button><button type="submit" value="reject" className="mg-secondary" disabled={busy}>ส่งกลับฉบับร่าง</button></div></form>:
            <div className="mg-actions">{selected.status==="draft"&&<button type="button" disabled={busy} onClick={submitDraft}>ส่งตรวจสอบ</button>}<button type="button" className="mg-secondary" disabled={busy} onClick={()=>setSelected(null)}>กลับไปสร้างฉบับร่าง</button></div>}
        </section>: !isAdmin&&stores.find(s=>s.id===storeId)?.status==="approved"?<section className="mg-card">
          <div className="mg-section-head"><Icon kind="plus"/><h2>สร้างฉบับร่าง</h2></div>
          <form onSubmit={createDraft} key={storeId}>
            <label>ชื่อสินค้า<input name="title" required maxLength={120}/></label>
            <label>รายละเอียด<textarea name="description" rows={3} maxLength={5000}/></label>
            <label>หมวดหมู่<select name="category" required defaultValue=""><option value="">เลือกหมวด</option>{Object.entries(categories).map(([key, label])=><option key={key} value={key}>{label}</option>)}</select></label>
            <label>รหัสสินค้า (SKU)<input name="sku" required maxLength={64}/></label>
            <div className="mg-fields"><label>ราคา (บาท)<input name="price" required inputMode="decimal" placeholder="199.00" maxLength={11}/></label><label>จำนวนคงเหลือ<input name="stock" inputMode="numeric" required maxLength={7}/></label></div>
            <button disabled={busy}>บันทึกฉบับร่าง</button>
          </form>
        </section>:null}
      </div>}
      </>}
      {busy&&<p role="status" className="mg-loading">กำลังดำเนินการ…</p>}
    </main>
  </div>;
}
