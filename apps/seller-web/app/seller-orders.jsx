"use client";

import { useEffect, useState } from "react";
import "./seller-orders.css";

const statusText={
  unpaid_staging:"รอชำระเงินทดสอบ",paid_staging:"ชำระเงินในระบบทดสอบแล้ว",cancelled:"ยกเลิกแล้ว",expired:"หมดเวลาชำระ",
};
const tabs=[["all","ทั้งหมด"],["unpaid_staging","รอชำระ"],["paid_staging","ชำระแล้ว"],["cancelled","ยกเลิกแล้ว"],["expired","หมดเวลา"]];
const money=new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB"});
const clock=new Intl.DateTimeFormat("th-TH",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Bangkok"});
const value=n=>money.format(n/100);
const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export default function SellerOrders({origin,accessToken,storeId}){
  const [items,setItems]=useState(null),[error,setError]=useState(null);
  const [retry,setRetry]=useState(0),[tab,setTab]=useState("all"),[selected,setSelected]=useState(null);
  useEffect(()=>{
    const abort=new AbortController();
    const timer=setTimeout(()=>abort.abort("timeout"),10000);
    fetch(origin+"/v1/seller/stores/"+encodeURIComponent(storeId)+"/staging-orders",{
      headers:{Accept:"application/json",Authorization:"Bearer "+accessToken},cache:"no-store",redirect:"error",
      credentials:"omit",referrerPolicy:"no-referrer",signal:abort.signal,
    }).then(async response=>{
      if(!response.ok)throw Object.assign(new Error("order request failed"),{status:response.status});
      const result=await response.json();
      if(!Array.isArray(result.items))throw new Error("invalid order list");
      if(!abort.signal.aborted)setItems(result.items.filter(item=>uuid.test(item.id)&&Object.hasOwn(statusText,item.status)&&Array.isArray(item.lines)));
    }).catch(err=>{
      if(abort.signal.aborted&&abort.signal.reason!=="timeout")return;
      const message=err.status===401?"เซสชันหมดอายุ กรุณาออกแล้วเข้าสู่ระบบใหม่":
        err.status===403?"บัญชีนี้ไม่มีสิทธิ์ดูคำสั่งซื้อของร้านนี้":
        err.status===503?"คำสั่งซื้อส่วนนี้เปิดเฉพาะในระบบทดสอบ":"โหลดรายการไม่สำเร็จ กรุณาลองใหม่";
      setError(message);
    }).finally(()=>clearTimeout(timer));
    return ()=>{clearTimeout(timer);abort.abort();};
  },[origin,accessToken,storeId,retry]);
  const visible=items?.filter(item=>tab==="all"||item.status===tab);
  const current=visible?.find(x=>x.id===selected);
  const reload=()=>{setItems(null);setError(null);setSelected(null);setRetry(x=>x+1);};
  return <section className="mg-card seller-order-space" aria-labelledby="seller-orders-title">
    <div className="seller-order-head">
      <div><p className="seller-order-kicker">พื้นที่ทดสอบ · อ่านอย่างเดียว</p><h2 id="seller-orders-title">คำสั่งซื้อของร้าน</h2></div>
      <button type="button" className="mg-secondary" onClick={reload} disabled={!items&&!error}>อัปเดตรายการ</button>
    </div>
    <p>แสดงล่าสุดไม่เกิน 25 รายการของร้านที่เลือก ยังไม่จองขนส่งหรือจัดส่งจริง</p>
    <nav className="seller-order-tabs" aria-label="กรองสถานะคำสั่งซื้อ">
      {tabs.map(([key,label])=><button type="button" className="mg-secondary" key={key} aria-pressed={key===tab} onClick={()=>{setSelected(null);setTab(key);}}>{label}</button>)}
    </nav>
    {error?<p className="mg-error" role="alert">{error}</p>:!visible?<p role="status">กำลังโหลดคำสั่งซื้อ…</p>:
      visible.length===0?<p role="status">ไม่พบคำสั่งซื้อในสถานะนี้</p>:<div className="mg-grid">
        <ul className="mg-list seller-order-list" aria-label="รายการคำสั่งซื้อของร้าน">{visible.map(item=><li key={item.id}>
          <button type="button" className="mg-item" aria-pressed={selected===item.id} onClick={()=>setSelected(item.id)}>
            <span><strong>#{item.id.slice(0,8).toUpperCase()}</strong><small>{clock.format(new Date(item.createdAt))}</small></span>
            <span><span className="mg-badge">{statusText[item.status]}</span><small>{value(item.totalSatang)}</small></span>
          </button>
        </li>)}</ul>
        {current&&<article className="seller-order-detail" aria-labelledby="seller-order-detail-title">
          <h3 id="seller-order-detail-title">รายละเอียดคำสั่งซื้อ</h3>
          <ul aria-label="สินค้าในคำสั่งซื้อ">{current.lines.map(line=><li key={line.variantId}>
            <div><strong>{line.title}</strong><small>{line.sku} · {line.quantity} ชิ้น</small></div>
            <span>{value(line.unitPriceSatang)} / ชิ้น</span>
          </li>)}</ul>
          <dl>
            <dt>ขนส่งที่ผู้ซื้อเลือก</dt><dd>{current.carrierName} · {current.serviceName}</dd>
            <dt>ค่าส่งพัสดุนี้</dt><dd>{value(current.shippingSatang)}</dd>
            {current.roundingDiscountSatang>0&&<><dt>ส่วนลดปัดเศษ</dt><dd>−{value(current.roundingDiscountSatang)}</dd></>}
            <dt><strong>ยอดรวมของร้านนี้</strong></dt><dd><strong>{value(current.totalSatang)}</strong></dd>
          </dl>
        </article>}
      </div>}
  </section>;
}
