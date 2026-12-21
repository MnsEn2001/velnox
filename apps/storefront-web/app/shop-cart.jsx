"use client";
import Link from "next/link";
import {useEffect,useRef} from "react";

function groupByStore({items,lineKey}){
  const groups=new Map();
  for(const item of items){
    const key=item.storeId??"unknown";
    if(!groups.has(key))groups.set(key,{name:item.storeName||"ไม่ระบุร้าน",lines:[]});
    groups.get(key).lines.push({item,id:lineKey(item)});
  }
  return groups;
}

function Check({label,lines,excluded,toggleLines}){
  const ref=useRef(null);
  const selected=lines.filter(id=>!excluded.has(id)).length;
  useEffect(()=>{if(ref.current)ref.current.indeterminate=selected>0&&selected<lines.length;},[selected,lines.length]);
  return <label className="cart-check"><input type="checkbox" ref={ref} checked={selected===lines.length}
    onChange={e=>toggleLines(lines,e.target.checked)}/>{label}</label>;
}

function photoUrl(value,apiOrigin){
  if(!value||!apiOrigin)return null;
  try{
    const photo=new URL(value), api=new URL(apiOrigin);
    return photo.protocol==="https:"&&photo.origin===api.origin&&!photo.username&&!photo.password&&!photo.search&&!photo.hash?photo.href:null;
  }catch{return null;}
}

export function CartContents({items,excluded,toggleLines,apiOrigin,connected,Icon,money,lineKey,change,removeLine,onBrowse,onViewCart,mode}){
  const groups=groupByStore({items,lineKey});
  const selected=mode==="drawer"?items:items.filter(item=>!excluded.has(lineKey(item)));
  const total=selected.reduce((sum,item)=>sum+item.qty*item.priceSatang,0);
  return <div className="legacy-cart-layout">
    <div className="legacy-cart-lines">
      {items.length===0?<div className="cart-empty">
        <span className="workspace-icon"><Icon name="cart"/></span>
        <h2>ยังไม่มีสินค้าในตะกร้า</h2><p>เลือกสินค้าจากตลาดเพื่อเพิ่มลงตะกร้า</p>
        <button type="button" className="workspace-action" onClick={onBrowse}>เลือกดูสินค้า</button>
      </div>:<>
        {mode==="page"&&<Check label="เลือกสินค้าทั้งหมด" lines={items.map(lineKey)} {...{excluded,toggleLines}}/>}
        {[...groups].map(([key,{name,lines}])=><section className="legacy-cart-store" aria-label={name} key={key}>
          <h2><Icon name="store"/>{name}</h2>
          {mode==="page"&&<Check label={"เลือกทั้งร้าน "+name} lines={lines.map(x=>x.id)} {...{excluded,toggleLines}}/>}
          <ul>{lines.map(({id,item})=>{
            const photo=photoUrl(item.imageUrl,apiOrigin);
            const fullName=item.title+(item.sku?" รุ่น "+item.sku:"");
            return <li key={id} className="legacy-cart-line">
              {mode==="page"&&<label className="cart-check"><input type="checkbox" aria-label={"เลือก "+fullName}
                checked={!excluded.has(id)} onChange={e=>toggleLines([id],e.target.checked)}/></label>}
              <span className="cart-photo">{photo?<img src={photo} alt="" loading="lazy"/>:<Icon name="image"/>}</span>
              <div className="cart-info"><strong>{item.title}</strong>{item.sku&&<small>รุ่น {item.sku}</small>}
                <small>{money(item.priceSatang)} ต่อชิ้น</small>
                <div className="quantity">
                  <button type="button" aria-label={"ลดจำนวน "+fullName} onClick={()=>change(item,-1)}>−</button>
                  <span aria-label={"จำนวน "+item.qty}>{item.qty}</span>
                  <button type="button" disabled={item.qty>=99} aria-label={"เพิ่มจำนวน "+fullName} onClick={()=>change(item,1)}>+</button>
                </div>
              </div>
              <div className="cart-line-end"><strong>{money(item.priceSatang*item.qty)}</strong>
                <button type="button" aria-label={"นำ "+fullName+" ออกจากตะกร้า"} onClick={()=>removeLine(item)}>นำออก</button>
              </div>
            </li>;
          })}</ul>
        </section>)}
      </>}
    </div>
    <aside className="legacy-cart-summary">
      <h2>สรุปตะกร้า</h2>
      {items.length>0&&<><p role="status">ยอดสินค้าโดยประมาณ {money(total)}</p><small>เลือก {selected.reduce((sum,item)=>sum+item.qty,0)} ชิ้น · ไม่รวมค่าจัดส่ง</small></>}
      {mode==="drawer"&&items.length>0&&<button type="button" className="workspace-action cart-primary" onClick={onViewCart}>ดูตะกร้าเต็มหน้า <Icon name="arrow"/></button>}
      {connected?<><p>ตะกร้าในเบราว์เซอร์และตะกร้าบัญชีแยกกัน รายการที่เลือกในหน้านี้จะไม่ถูกส่งไปตะกร้าบัญชี</p>
        <Link className="workspace-action" href="/checkout">เปิดตะกร้าในบัญชี <Icon name="arrow"/></Link></>
        :<p>ยังไม่เปิดสั่งซื้อหรือชำระเงิน เมื่อเปิดแล้วผู้ซื้อจะเลือกขนส่งได้เอง</p>}
    </aside>
  </div>;
}

export function CartDrawer({onClose,Icon,...props}){
  const dialog=useRef(null);
  useEffect(()=>{
    const node=dialog.current;
    node.showModal();
    return()=>{if(node.open)node.close();};
  },[]);
  return <dialog ref={dialog} className="legacy-cart-drawer" aria-labelledby="cart-drawer-title"
    onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===e.currentTarget)onClose();}}>
    <div className="cart-drawer-inner">
      <div className="cart-drawer-heading"><h2 id="cart-drawer-title"><Icon name="cart"/> ตะกร้าของฉัน</h2>
        <button type="button" aria-label="ปิดตะกร้า" autoFocus onClick={onClose}><Icon name="close"/></button></div>
      <CartContents {...props} Icon={Icon} mode="drawer"/>
    </div>
  </dialog>;
}
