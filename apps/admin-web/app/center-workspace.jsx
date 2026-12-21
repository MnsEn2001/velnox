"use client";

import { useEffect, useState } from "react";
import Management from "@velnox/portal-ui/management";

const modules = [
  { id:"overview", label:"ภาพรวม", icon:"chart" },
  { id:"messages", label:"ข้อความ", icon:"messages", info:"การอ่านแชตในฐานะบริษัทต้องมีสิทธิ์เฉพาะและเหตุผลในการเปิดข้อความ ยังไม่เปิดการเข้าถึงแชตส่วนตัวจากหน้านี้" },
  { id:"orders", label:"คำสั่งซื้อ", icon:"bag", info:"ฝ่ายบริษัทต้องใช้บริการจัดการคำสั่งซื้อที่แยกสิทธิ์และปกปิดข้อมูลผู้ซื้อ ก่อนที่จะเปิดรายการหรือเปลี่ยนสถานะคำสั่งซื้อได้" },
  { id:"products", label:"คิวสินค้า", icon:"box" },
  { id:"stores", label:"คิวเปิดร้าน", icon:"store" },
  { id:"categories", label:"หมวดหมู่", icon:"tag", info:"หมวดหมู่ปัจจุบันแสดงที่ VelShop การเปลี่ยนหมวดหมู่จากหลังบ้านยังไม่ได้เปิดใช้งาน" },
  { id:"staff", label:"ทีมงาน", icon:"users", info:"การเพิ่มพนักงานและแก้ไขสิทธิ์ต้องใช้บริการจัดการบัญชีของบริษัท ยังไม่มีแบบฟอร์มแก้ไขสิทธิ์จากหน้านี้" },
  { id:"audit", label:"ประวัติการตรวจ", icon:"history", info:"ระบบตรวจร้านและสินค้าบันทึกการตัดสินฝั่งบริการแล้ว แต่หน้านี้ยังไม่มีสิทธิ์เรียกดูบันทึกทั้งหมด" },
  { id:"payments", label:"ตรวจสอบการชำระเงิน", icon:"warning", info:"ยังไม่เปิดรับเงินจริง และหน้าสาธารณะไม่ได้เรียกดูรายการชำระเงินหรือคืนเงิน" },
  { id:"tracking", label:"ติดตามพัสดุ", icon:"truck", info:"ต้องเชื่อมผู้ให้บริการขนส่งจริงก่อน จึงจะแสดงเลขติดตามหรือเหตุการณ์ของพัสดุได้" },
  { id:"marketing", label:"การตลาด", icon:"marketing", info:"ยังไม่ได้เชื่อมการจัดการแบนเนอร์จากหลังบ้าน จึงไม่สามารถเปลี่ยนภาพหรือประกาศที่หน้าร้านผ่านหน้านี้" },
  { id:"settings", label:"ตั้งค่าระบบ", icon:"settings", info:"ยังไม่เปิดให้แก้การตั้งค่าบริษัท ค่าธรรมเนียม ข้อจำกัดการอัปโหลด หรือกฎการอนุมัติจากหน้าสาธารณะ" },
  { id:"guide", label:"คู่มือการตรวจ", icon:"book" },
];

const paths = {
  chart:"M3 4v16h18M6 14l4-4 4 3 6-7", shield:"M12 22l6-4a6 6 0 0 0 3-5V6l-9-4-9 4v7a6 6 0 0 0 3 5zM9 12l2 2 4-4",
  messages:"M4 4h16v12h-9l-5 4v-4H4zM8 9h8M8 12h5",bag:"M4 7h16l1 13H3zM8 8V6a4 4 0 1 1 8 0v2",
  box:"m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",store:"M4 10v10h16V10M3 9l2-5h14l2 5v2H3zM9 20v-6h6v6",
  tag:"M3 4h9l9 9-8 8-10-10zM7.5 8h.01",users:"M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M20 21v-2a4 4 0 0 0-2-3.5M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM17 4a4 4 0 0 1 0 7",
  history:"M3 12a9 9 0 1 1 3 7M3 7v5h5M12 7v5l3 2", warning:"M12 3 2 21h20zM12 9v5m0 3h.01",
  truck:"M2 5h13v12H2zM15 10h4l3 4v3h-7M9 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM21 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z",
  marketing:"M3 10h5l11-5v14L8 14H3zM7 14l2 6h3l-2-5M22 10v4",
  settings:"M5 7h14M5 12h14M5 17h14M9 5v4m6 1v4m-4 1v4",
  book:"M3 4h6a3 3 0 0 1 3 3v13a4 4 0 0 0-4-4H3zM21 4h-6a3 3 0 0 0-3 3v13a4 4 0 0 1 4-4h5z",
  arrow:"M5 12h14m-5-5 5 5-5 5",
};

function Icon({ kind }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[kind]}/></svg>;
}

function readLocation() {
  const value=window.location.hash.slice(1);
  return modules.some(entry=>entry.id===value)?value:"overview";
}

export default function CenterWorkspace({managementOrigin,catalogOrigin}) {
  const [active,setActive]=useState("overview");
  const [queueRequest,setQueueRequest]=useState(null);
  useEffect(()=>{
    const sync=()=>{
      const id=readLocation();
      setActive(id);
      if(id==="products"||id==="stores")setQueueRequest({section:id});
    };
    sync();
    window.addEventListener("hashchange",sync);
    return ()=>window.removeEventListener("hashchange",sync);
  },[]);
  function choose(id) {
    setActive(id);
    if(window.location.hash==="#"+id&&(id==="products"||id==="stores"))setQueueRequest({section:id});
  }
  const blocked=modules.find(entry=>entry.id===active)?.info;
  const workbench=active==="overview"||active==="products"||active==="stores";
  return <div className="vc-shell">
    <a className="vc-skip" href="#vc-main">ข้ามไปยังพื้นที่ทำงาน</a>
    <header className="vc-header">
      <div>
        <a href="#overview" className="vc-brand" onClick={()=>choose("overview")} aria-label="VelCenter ภาพรวม"><img src="/velnox.svg" width="112" height="33" alt="Velnox"/><span>VelCenter</span></a>
        <span className="vc-header-note"><Icon kind="shield"/>หลังบ้านบริษัท</span>
      </div>
    </header>
    <div className="vc-content">
      <div className="vc-intro" id="vc-main" tabIndex={-1}>
        <p className="vc-kicker"><Icon kind="shield"/> VelCenter · ศูนย์กลางบริษัท</p>
        <h2>ภาพรวมการตรวจสินค้า</h2>
        <p>ตรวจคำขอเปิดร้าน ตรวจข้อมูลสินค้า ราคา และสต็อกก่อนเผยแพร่ไปยัง VelShop</p>
      </div>
      <div className="vc-workspace">
        <nav aria-label="เมนู VelCenter" className="vc-nav">
          <p>พื้นที่ทำงาน</p>
          {modules.map(entry=><a href={"#"+entry.id} onClick={()=>choose(entry.id)} key={entry.id} aria-current={active===entry.id?"page":undefined}><Icon kind={entry.icon}/><span>{entry.label}</span></a>)}
        </nav>
        <div className="vc-panels">
          {active==="overview"&&<section className="vc-overview" aria-label="งานที่เปิดให้ตรวจสอบ">
            <a href="#products" onClick={()=>choose("products")}><Icon kind="box"/><span><strong>ตรวจสินค้า</strong><small>อนุมัติหรือส่งกลับฉบับร่าง</small></span><Icon kind="arrow"/></a>
            <a href="#stores" onClick={()=>choose("stores")}><Icon kind="store"/><span><strong>ตรวจคำขอเปิดร้าน</strong><small>ใช้สิทธิ์ผู้ดูแลและการยืนยัน MFA</small></span><Icon kind="arrow"/></a>
          </section>}
          <section className="vc-workbench" hidden={!workbench} aria-label="พื้นที่ตรวจสอบร้านค้าและสินค้า">
            <Management surface="admin" managementOrigin={managementOrigin} catalogOrigin={catalogOrigin} queueRequest={queueRequest}/>
          </section>
          {blocked&&<section className="vc-module" aria-label="สถานะการเชื่อมต่อ">
            <p className="vc-kicker">ยังไม่เปิดใช้งาน</p><h2>{modules.find(entry=>entry.id===active).label}</h2><p>{blocked}</p>
            <a href="#overview" onClick={()=>choose("overview")}>กลับไปภาพรวม <Icon kind="arrow"/></a>
          </section>}
          {active==="guide"&&<section className="vc-guide" aria-labelledby="guide-title">
            <p className="vc-kicker">คู่มือการตรวจ</p><h2 id="guide-title">ก่อนเผยแพร่สินค้า</h2>
            <p>ตรวจคำขอเปิดร้านแยกจากการอนุมัติสินค้า ผู้ตรวจร้านต้องยืนยัน MFA และบันทึกเหตุผลทุกครั้ง</p>
            <ol>
              <li><strong>เปิดสินค้าจากคิว</strong><span>ตรวจชื่อ หมวดหมู่ รายละเอียด ราคา และจำนวนคงเหลือ</span></li>
              <li><strong>บันทึกเหตุผล</strong><span>ระบุสิ่งที่ตรวจแล้ว หรือสิ่งที่ผู้ขายต้องแก้ไข</span></li>
              <li><strong>อนุมัติหรือส่งกลับ</strong><span>สินค้าออกสู่หน้าร้านเมื่ออนุมัติเท่านั้น รายการที่ส่งกลับจะเป็นฉบับร่าง</span></li>
            </ol>
          </section>}
        </div>
      </div>
    </div>
  </div>;
}
