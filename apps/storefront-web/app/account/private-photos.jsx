"use client";

import {useMemo,useState} from "react";
import {makePrivatePhotosClient,photoFormats} from "./private-photos-client.mjs";

const slots=[["avatar","รูปโปรไฟล์",1],["cover","รูปปก",2]];

export default function PrivatePhotos({origin,catalog,token,working,action}){
  const api=useMemo(()=>makePrivatePhotosClient(origin,catalog),[origin,catalog]);
  const [files,setFiles]=useState({});
  const [existing,setExisting]=useState({});
  const [confirm,setConfirm]=useState(null);
  const report=(kind,present)=>setExisting(old=>({...old,[kind]:present}));
  return <section className="buyer-box buyer-photos" aria-labelledby="buyer-photo-heading">
    <h2 id="buyer-photo-heading">รูปโปรไฟล์และรูปปก (ทดสอบ)</h2>
    <p>ใช้รูปทดสอบเท่านั้น รูปเก็บเป็นส่วนตัวและยังไม่แสดงบนหน้าโปรไฟล์ การอัปโหลดใหม่จะทับไฟล์ในช่องเดิม</p>
    {slots.map(([kind,label,max])=><div className="buyer-photo" key={kind}>
      <h3>{label}</h3>
      <form aria-label={"อัปโหลด"+label} onSubmit={e=>{e.preventDefault();const form=e.currentTarget;
        const file=files[kind];void action(async()=>{
          await api.save(token,kind,file);
          form.reset();setFiles(old=>({...old,[kind]:null}));report(kind,true);setConfirm(null);
        },"จัดเก็บ"+label+"แบบส่วนตัวแล้ว");
      }}>
        <label>เลือกไฟล์{label}<input type="file" name={kind} accept={photoFormats.join(",")} required disabled={working}
          onChange={e=>{const f=e.currentTarget.files?.[0]??null;setFiles(old=>({...old,[kind]:f}));setConfirm(null);}}/></label>
        <small>PNG, JPEG หรือ WebP ไม่เกิน {max} MB</small>
        <button disabled={working||!files[kind]}>อัปโหลด{label}</button>
      </form>
      {Object.hasOwn(existing,kind)&&<p role="status">{existing[kind]?"มีไฟล์ที่เก็บแบบส่วนตัว":"ยังไม่มีไฟล์"}</p>}
      <div className="buyer-photo-actions">
        <button type="button" className="buyer-ghost" disabled={working} onClick={()=>void action(async()=>report(kind,await api.exists(token,kind)))}>ตรวจไฟล์{label}</button>
        {existing[kind]&&confirm!==kind&&<button type="button" className="buyer-ghost" disabled={working} onClick={()=>setConfirm(kind)}>ลบ{label}</button>}
        {confirm===kind&&<>
          <button type="button" disabled={working} onClick={()=>void action(async()=>{await api.remove(token,kind);report(kind,false);setConfirm(null);},"ลบ"+label+"แล้ว")}>ยืนยันลบ{label}</button>
          <button type="button" className="buyer-ghost" disabled={working} onClick={()=>setConfirm(null)}>ยกเลิก</button>
        </>}
      </div>
    </div>)}
  </section>;
}
