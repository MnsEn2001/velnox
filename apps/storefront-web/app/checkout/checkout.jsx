"use client";
import Link from "next/link";
import {useBuyerSession} from "../buyer-session.jsx";
import {useEffect,useMemo,useState} from "react";
import {commerceOrigin,initialVariant,makeCheckoutClient,shipmentSelections,confirmedShipmentOffers} from "./client.mjs";
import "./checkout.css";
const fmt = new Intl.NumberFormat("th-TH",{style:"currency",currency:"THB",minimumFractionDigits:0,maximumFractionDigits:2});
const money = satang => Number.isSafeInteger(satang) ? fmt.format(satang/100) : "ไม่พร้อมคำนวณ";
export default function Checkout({origin,catalog,stagingOrders=false}){
  const configured=commerceOrigin(origin,catalog);
  const useSavedAddresses=process.env.NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT==="1";
  const api=useMemo(()=>makeCheckoutClient(origin,catalog),[origin,catalog]);
  const {session,setSession}=useBuyerSession();
  const [challenge,setChallenge]=useState(null);
  const [cart,setCart]=useState(null),[candidate,setCandidate]=useState(null);
  const [addresses,setAddresses]=useState([]),[addressId,setAddressId]=useState("");
  const [quote,setQuote]=useState(null),[choices,setChoices]=useState({}),[receipt,setReceipt]=useState(null),[order,setOrder]=useState(null);
  const [working,setWorking]=useState(false),[error,setError]=useState("");
  useEffect(()=>setCandidate(initialVariant(location.search)),[]);
  useEffect(()=>{
    if(!configured||!session?.accessToken||cart)return;
    let active=true;
    api.cart(session.accessToken).then(value=>{if(active)setCart(value);}).catch(e=>{
      if(active){if(e.status===401)setSession(null);setError(e.message);}
    });
    return ()=>{active=false;};
  },[configured,session,api,cart,setSession]);
  useEffect(()=>{
    if(!configured||!useSavedAddresses||!session?.accessToken)return;
    let active=true;
    api.buyerAccount(session.accessToken).then(data=>{
      if(active)setAddresses(Array.isArray(data.addresses)?data.addresses:[]);
    }).catch(()=>{if(active)setAddresses([]);});
    return()=>{active=false;};
  },[configured,useSavedAddresses,session,api]);
  const clearQuote=()=>{setQuote(null);setChoices({});setReceipt(null);};
  const clear=()=>{setSession(null);setChallenge(null);setCart(null);setOrder(null);setAddresses([]);setAddressId("");clearQuote();};
  async function action(fn,{resetQuoteOnConflict=false}={}){
    if(working)return;
    setWorking(true);setError("");
    try{await fn();}
    catch(e){
      if(e?.status===401){clear();setError(challenge?"รหัสยืนยันไม่ถูกต้องหรือหมดอายุ กรุณาเข้าสู่ระบบใหม่":e.message);}
      else setError(e?.status===409&&resetQuoteOnConflict?"ใบเสนอราคาหมดอายุ หรือที่อยู่ ราคา หรือสต็อกเปลี่ยน กรุณาตรวจข้อมูลแล้วขอราคาใหม่":e?.message??"ยังทำรายการไม่ได้");
      if(e?.status===409&&resetQuoteOnConflict) {
        clearQuote();
        if(addressId&&session?.accessToken) {
          setAddressId("");
          try {
            const account=await api.buyerAccount(session.accessToken);
            setAddresses(Array.isArray(account.addresses)?account.addresses:[]);
          }catch{setAddresses([]);}
        }
      }
    }finally{setWorking(false);}
  }
  async function accept(result){
    if(result?.mfaRequired===true&&typeof result.challengeToken==="string"){setChallenge(result.challengeToken);return;}
    if(typeof result?.accessToken!=="string"||typeof result.refreshToken!=="string")throw new Error("ไม่พบเซสชันที่ใช้งานได้");
    const saved=await api.cart(result.accessToken);
    setSession(result);setCart(saved);setChallenge(null);
  }
  const canQuote=cart?.items?.length>0&&!cart.hasUnavailableItems&&Number.isSafeInteger(cart.subtotalSatang);
  const selections=quote?shipmentSelections(quote,choices):null;
  const storeName=(id)=>cart?.items?.find(x=>x.storeId===id)?.storeName??"ร้านค้า";
  async function confirmSelection(){
    setReceipt(null);
    if(!quote||!selections)return;
    const selected=await api.select(session.accessToken,quote.quoteId,selections);
    const confirmed=confirmedShipmentOffers(quote,selected,selections);
    if(!confirmed)throw new Error("ยืนยันยอดไม่ได้ กรุณาขอราคาจัดส่งใหม่");
    setReceipt({...selected,confirmed});
  }
  return <div className="checkout-shell">
    <header><Link href="/" aria-label="กลับหน้าหลัก VelShop"><img src="/velnox.svg" alt="Velnox"/></Link><span>สภาพแวดล้อมทดสอบ</span></header>
    <main>
      <div className="intro"><Link href="/">กลับหน้าร้าน</Link><h1>ตะกร้าและการจัดส่ง</h1><p>บันทึกตัวเลือกขนส่งและยอดจ่ายในสภาพแวดล้อมทดสอบ ไม่เก็บเงินจริงหรือส่งสินค้า</p></div>
      {error&&<p className="notice danger" role="alert">{error}</p>}
      {configured&&stagingOrders&&useSavedAddresses&&<p><Link href="/?tab=orders">ดูประวัติคำสั่งซื้อทดสอบ</Link></p>}
      {configured&&process.env.NEXT_PUBLIC_VELNOX_BUYER_ACCOUNT==="1"&&<p><Link href="/account">สมัครสมาชิกหรือจัดการบัญชี</Link></p>}
      {!configured ? <section className="card"><h2>ยังไม่เชื่อมต่อระบบตะกร้าบัญชี</h2><p>หน้านี้จะไม่รับข้อมูลเข้าสู่ระบบจนกว่าจะมี API จัดการคำสั่งซื้อผ่าน HTTPS แยกจาก API แค็ตตาล็อก</p></section> :
      !session ? <section className="card signin">
        <h2>{challenge?"ยืนยันตัวตน":"เข้าสู่ระบบผู้ซื้อ"}</h2>
        <form key={challenge?"mfa":"login"} onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);void action(async()=>accept(challenge?await api.mfa(challenge,String(data.get("code")).trim()):await api.login(String(data.get("email")).trim(),String(data.get("password")))));}}>
          {challenge?<label>รหัสยืนยัน<input name="code" autoComplete="one-time-code" required maxLength={64}/></label>:<>
            <label>อีเมล<input type="email" name="email" autoComplete="username" required maxLength={254}/></label>
            <label>รหัสผ่าน<input type="password" name="password" autoComplete="current-password" required maxLength={256}/></label>
          </>}
          <button disabled={working}>{working?"กำลังตรวจสอบ":"ดำเนินการต่อ"}</button>
        </form>
      </section> : <>
        <nav className="steps" aria-label="ขั้นตอน"><span aria-current={!quote?"step":undefined}>1 ตรวจตะกร้า</span><span aria-current={quote&&!receipt?"step":undefined}>2 เลือกขนส่ง</span><span aria-current={receipt?"step":undefined}>3 ตรวจยอด</span></nav>
        <div className="layout">
          <div className="primary">
            <section className="card">
              <div className="section-head"><h2>สินค้าในตะกร้าบัญชี</h2><button className="plain" disabled={working} onClick={()=>void action(async()=>{await api.logout(session.refreshToken);clear();})}>ออกจากระบบ</button></div>
              {candidate&&<div className="notice"><p>มีตัวเลือกสินค้าจากหน้าร้าน</p><button disabled={working} onClick={()=>void action(async()=>{
                const current=cart.items.find(x=>x.variantId===candidate);
                const updated=await api.put(session.accessToken,candidate,(current?.quantity??0)+1);
                setCart(updated);setCandidate(null);clearQuote();
              })}>เพิ่มเข้าตะกร้าบัญชี</button></div>}
              {cart?.items?.length===0&&<p>ยังไม่มีสินค้าในตะกร้าบัญชี</p>}
              {cart?.items?.map(item=><div className="line" key={item.variantId}>
                <div><strong>{item.title || "สินค้าไม่พร้อมขาย"}</strong><p>{item.sku&&"รุ่น "+item.sku+" · "}{item.status==="available"?money(item.unitPriceSatang):"กรุณาแก้ไขจำนวนหรือนำออก"}</p></div>
                <div className="qty">
                  <button aria-label={"ลดจำนวน "+(item.title??item.variantId)} disabled={working} onClick={()=>void action(async()=>{setCart(item.quantity===1?await api.remove(session.accessToken,item.variantId):await api.put(session.accessToken,item.variantId,item.quantity-1));clearQuote();})}>−</button>
                  <span>{item.quantity}</span>
                  <button aria-label={"เพิ่มจำนวน "+(item.title??item.variantId)} disabled={working||item.quantity>=99||item.status!=="available"} onClick={()=>void action(async()=>{setCart(await api.put(session.accessToken,item.variantId,item.quantity+1));clearQuote();})}>+</button>
                  {item.status!=="available"&&<button className="plain" disabled={working} onClick={()=>void action(async()=>{setCart(await api.remove(session.accessToken,item.variantId));clearQuote();})}>นำออก</button>}
                </div>
              </div>)}
            </section>
            <section className="card">
              <h2>ขอราคาจัดส่ง</h2><p>เลือกที่อยู่ที่บันทึกไว้ หรือกรอกรหัสไปรษณีย์เพื่อเทียบค่าจัดส่งทดสอบ</p>
              <form className="postal" onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);void action(async()=>{
                clearQuote();setQuote(addressId?await api.quoteFromAddress(session.accessToken,addressId):await api.quote(session.accessToken,String(data.get("postal")).trim()));
              },{resetQuoteOnConflict:true});}}>
                {addresses.length>0&&<label htmlFor="checkout-saved-address">ที่อยู่ที่บันทึกไว้
                  <select id="checkout-saved-address" value={addressId} disabled={working} onChange={e=>{setAddressId(e.target.value);clearQuote();}}>
                    <option value="">กรอกรหัสไปรษณีย์เอง</option>
                    {addresses.map(a=><option key={a.id} value={a.id}>{a.label} · {a.province} {a.postalCode}{a.isDefault?" (ที่อยู่หลัก)":""}</option>)}
                  </select>
                </label>}
                {!addressId&&<label>รหัสไปรษณีย์<input name="postal" inputMode="numeric" autoComplete="postal-code" placeholder="เช่น 10110" pattern="[0-9]{5}" maxLength={5} required disabled={working} onChange={clearQuote}/> </label>}
                <button disabled={!canQuote||working}>ขอราคาจัดส่ง</button>
              </form>
            </section>
            {quote&&<section className="card">
              <h2>ผู้ซื้อเลือกขนส่ง</h2>{quote.destination&&<p>รหัสไปรษณีย์ปลายทาง <strong>{quote.destination.postalCode}</strong></p>}<p>เลือกหนึ่งบริการต่อพัสดุ เมื่อเปลี่ยนตัวเลือกต้องยืนยันยอดอีกครั้ง</p>
              {quote.shipments.map((group,i)=><fieldset key={group.storeId}><legend>พัสดุ {i+1} · {storeName(group.storeId)}</legend>
                {group.offers.map(o=><label className="offer" key={o.offerId}><input type="radio" disabled={working} checked={choices[group.storeId]===o.offerId} onChange={()=>{setChoices(x=>({...x,[group.storeId]:o.offerId}));setReceipt(null);}} name={"carrier-"+group.storeId}/><span><strong>{o.carrierName}</strong><small>{o.serviceName}</small></span><b>{money(o.priceSatang)}</b></label>)}
              </fieldset>)}
              <button disabled={working||!selections} onClick={()=>void action(confirmSelection,{resetQuoteOnConflict:true})}>ยืนยันตัวเลือกและตรวจยอด</button>
            </section>}
          </div>
          <aside className="card amount">
            <h2>สรุปยอด</h2><p><span>ยอดสินค้า</span><b>{money(cart?.subtotalSatang)}</b></p>
            {receipt&&<>
            <ul className="confirmed-shipping" aria-label="ขนส่งที่ยืนยันแยกตามพัสดุ">{receipt.confirmed.map(({storeId,offer},i)=><li key={storeId}>
              <div><strong>พัสดุ {i+1} · {storeName(storeId)}</strong><span>{offer.carrierName} · {offer.serviceName}</span></div><b>{money(offer.priceSatang)}</b>
            </li>)}</ul>
            <p><span>ค่าจัดส่งรวม</span><b>{money(receipt.shippingSatang)}</b></p>
            {receipt.platformRoundingDiscountSatang>0&&<p><span>ส่วนลดปัดเศษจาก Velnox</span><b>−{money(receipt.platformRoundingDiscountSatang)}</b></p>}
            <div className="pay" role="status"><span>ยอดที่ยืนยันได้</span><strong>{money(receipt.payableSatang)}</strong></div>
            <p className="notice">บันทึกตัวเลือกแล้ว ยังไม่ได้ตัดเงิน</p>
            {stagingOrders&&!order&&<button disabled={working} onClick={()=>void action(async()=>{
              setOrder(await api.order(session.accessToken,receipt.quoteId));
            },{resetQuoteOnConflict:true})}>สร้างออเดอร์ทดสอบ (ไม่ตัดเงิน)</button>}
            </>}
            {!receipt&&<p className="notice">ยอดสุดท้ายจะแสดงหลังยืนยันขนส่งครบทุกพัสดุ</p>}
            {order&&<section className="order-status" aria-label="สถานะออเดอร์ทดสอบ">
              <h3>ออเดอร์ทดสอบ</h3>
              <p role="status">{order.status==="unpaid_staging"?"จองสต็อกชั่วคราว ยังไม่ชำระเงิน":order.status==="cancelled"?"ยกเลิกและคืนสต็อกแล้ว":order.status==="expired"?"หมดอายุและคืนสต็อกแล้ว":order.status==="paid_staging"?"ชำระใน Sandbox แล้ว":"ยังไม่ยืนยันสถานะ"}</p>
              <p>ยอดที่บันทึก <b>{money(order.payableSatang)}</b></p>
              <small>เลขอ้างอิง {order.orderId}</small>
              <div className="order-actions">
                <button className="plain" disabled={working} onClick={()=>void action(async()=>setOrder(await api.orderStatus(session.accessToken,order.orderId)))}>ตรวจสถานะ</button>
                {order.status==="unpaid_staging"&&<button className="plain" disabled={working} onClick={()=>void action(async()=>setOrder(await api.cancelOrder(session.accessToken,order.orderId)))}>ยกเลิกออเดอร์ทดสอบ</button>}
              </div>
            </section>}
          </aside>
        </div>
      </>}
    </main>
  </div>;
}
