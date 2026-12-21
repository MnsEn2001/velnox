import { useState } from "react";

const actions = {
  "admin.store_approved":"อนุมัติเปิดร้าน",
  "admin.store_rejected":"ไม่อนุมัติเปิดร้าน",
  "admin.store_suspended":"ระงับร้าน",
  "admin.store_reinstated":"คืนสิทธิ์ให้ร้าน",
  "admin.product_approved":"อนุมัติและเผยแพร่สินค้า",
  "admin.product_rejected":"ส่งสินค้ากลับฉบับร่าง",
};
const entities = {store:"ร้านค้า",product:"สินค้า"};
const dateFormat = new Intl.DateTimeFormat("th-TH",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Bangkok"});

export default function CenterAudit({busy,rows,cursor,load,readError}) {
  const [action,setAction]=useState(""),[entity,setEntity]=useState(""),[reference,setReference]=useState("");
  function submit(e) {
    e.preventDefault();
    load({action,entity,reference:reference.trim()});
  }
  return <section className="mg-card mg-audit" aria-labelledby="center-audit-title">
    <h2 id="center-audit-title">บันทึกการตรวจร้านและสินค้า</h2>
    <p>ประวัติการตัดสินจากระบบจริง ไม่แสดงข้อมูลส่วนตัวหรือเหตุผลภายใน</p>
    <form onSubmit={submit}>
      <div className="mg-audit-filters">
        <label>การดำเนินการ<select value={action} onChange={e=>setAction(e.target.value)} disabled={busy}>
          <option value="">ทั้งหมด</option>{Object.entries(actions).map(([key,label])=><option value={key} key={key}>{label}</option>)}
        </select></label>
        <label>ประเภท<select aria-label="ประเภท" value={entity} onChange={e=>setEntity(e.target.value)} disabled={busy}>
          <option value="">ทั้งหมด</option>{Object.entries(entities).map(([key,label])=><option value={key} key={key}>{label}</option>)}
        </select></label>
        <label>รหัสอ้างอิงร้านหรือสินค้า<input value={reference} onChange={e=>setReference(e.target.value)} maxLength={36}
          disabled={busy} pattern="[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}" title="รหัสอ้างอิง UUID 36 ตัวอักษร"/></label>
      </div>
      <div className="mg-actions">
        <button type="submit" disabled={busy}>ค้นหาประวัติ</button>
        <button type="button" className="mg-secondary" disabled={busy} onClick={()=>{setAction("");setEntity("");setReference("");load({});}}>ล้างตัวกรอง</button>
      </div>
    </form>
    {busy&&<p role="status">กำลังโหลดประวัติ</p>}
    {!busy&&readError&&<p>ยังแสดงประวัติไม่ได้ ให้ตรวจสิทธิ์หรือกดค้นหาอีกครั้ง</p>}
    {!busy&&!readError&&rows?.length===0&&<p>ไม่พบประวัติตามตัวกรองนี้</p>}
    {rows?.length>0&&<ul className="mg-audit-results" aria-label="เหตุการณ์การตรวจสอบ">
      {rows.map(row=><li key={row.id}>
        <time dateTime={row.createdAt}>{dateFormat.format(new Date(row.createdAt))}</time>
        <strong>{actions[row.action] || row.action}</strong>
        <details><summary>{entities[row.entity]||row.entity} · ดูรหัสอ้างอิง</summary><p>{row.reference||"ไม่มีรหัสอ้างอิง"}<br/>เหตุการณ์: {row.id}</p></details>
      </li>)}
    </ul>}
    {cursor&&!readError&&<button type="button" className="mg-secondary" disabled={busy} onClick={()=>load(null)}>ดูประวัติเพิ่ม</button>}
  </section>;
}
