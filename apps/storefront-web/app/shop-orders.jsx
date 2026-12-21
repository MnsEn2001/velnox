"use client";
import Link from "next/link";
import {useEffect,useMemo,useState} from "react";
import {useBuyerSession} from "./buyer-session.jsx";
import {makeCheckoutClient} from "./checkout/client.mjs";

const labels={unpaid_staging:"ยังไม่ชำระเงิน",cancelled:"ยกเลิกแล้ว",expired:"หมดเวลาจอง",paid_staging:"ชำระในระบบทดสอบ"};
const money=new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB",maximumFractionDigits:2,minimumFractionDigits:0});
const date=new Intl.DateTimeFormat("th-TH",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Bangkok"});
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export default function ShopOrders({origin,catalog}) {
  const {session,setSession}=useBuyerSession();
  if(!session?.accessToken)return <div className="workspace-card"><p>เข้าสู่ระบบเพื่อดูประวัติคำสั่งซื้อทดสอบของคุณ</p><Link className="workspace-action" href="/account">เข้าสู่ระบบเพื่อดูคำสั่งซื้อ</Link></div>;
  return <OrderList key={session.accessToken} token={session.accessToken} origin={origin} catalog={catalog} signOut={()=>setSession(null)}/>;
}
function OrderList({origin,catalog,token,signOut}){
  const [data,setData]=useState(null),[error,setError]=useState(""),[version,setVersion]=useState(0);
  const client=useMemo(()=>makeCheckoutClient(origin,catalog),[origin,catalog]);
  useEffect(()=>{
    let active=true;
    client.orders(token).then(x=>{
      if(!active)return;
      if(!Array.isArray(x?.items)||x.items.length>25||x.items.some(item=>
        !item||typeof item.orderId!=="string"||!uuid.test(item.orderId)||!Object.hasOwn(labels,item.status)
        ||!Number.isSafeInteger(item.payableSatang)||item.payableSatang<0||!Number.isFinite(Date.parse(item.createdAt))
      ))throw Error("bad staging history");
      setData(x.items);
    }).catch(e=>{
      if(!active)return;
      if(e.status===401){signOut();return;}
      setError("ยังโหลดประวัติคำสั่งซื้อไม่ได้ ลองใหม่อีกครั้ง");
    });
    return ()=>{active=false;};
  },[client,token,version]);
  function refresh(){setData(null);setError("");setVersion(x=>x+1);}
  return <div className="workspace-card"><h2>รายการล่าสุด</h2>
    <p>แสดงสูงสุด 25 คำสั่งซื้อทดสอบ ไม่มีการส่งสินค้าจริง</p>
    {error&&<p role="alert">{error}</p>}
    {!data&&!error&&<p role="status">กำลังโหลดคำสั่งซื้อ…</p>}
    <button type="button" className="workspace-action" disabled={!data&&!error} onClick={refresh}>รีเฟรชคำสั่งซื้อ</button>
    {data?.length===0&&<p role="status">ยังไม่มีคำสั่งซื้อทดสอบ</p>}
    {data?.length>0&&<ul className="workspace-list order-history" aria-label="รายการคำสั่งซื้อทดสอบ">{data.map(x=><li key={x.orderId}>
      <div><strong>{labels[x.status]}</strong><time dateTime={x.createdAt}>{date.format(new Date(x.createdAt))}</time><small>เลขที่คำสั่งซื้อ {x.orderId}</small></div>
      <b>{money.format(x.payableSatang/100)}</b>
    </li>)}</ul>}
  </div>;
}
