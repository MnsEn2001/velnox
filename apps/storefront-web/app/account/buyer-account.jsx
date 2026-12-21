"use client";
import Link from "next/link";
import {useEffect,useMemo,useRef,useState} from "react";
import {commerceOrigin,makeCheckoutClient} from "../checkout/client.mjs";
import {useBuyerSession} from "../buyer-session.jsx";
import "./buyer-account.css";
import PrivatePhotos from "./private-photos.jsx";

const STAGING_NOTICE_VERSION="staging-2026-12-21";
const avatars={initials:"อักษรแรก",leaf:"ใบไม้",sun:"ดวงอาทิตย์",wave:"คลื่น"};
const covers={ink:"กรมท่า",forest:"เขียวเข้ม",sand:"ทราย",sky:"ฟ้า"};
const paths={leaf:"M6 20c3-5 5-7 8-10M5 16C4 8 10 4 20 4c-1 10-6 15-13 14",sun:"M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0-5v2m0 14v2M3 12h2m14 0h2m-15-6 2 2m8 8 2 2m0-12-2 2m-8 8-2 2",wave:"M3 9c3 0 3-3 6-3s3 3 6 3 3-3 6-3M3 16c3 0 3-3 6-3s3 3 6 3 3-3 6-3"};
const fields=[["label","ชื่อที่อยู่",40],["recipient","ชื่อผู้รับ",80],["line","บ้านเลขที่ / ถนน / ตำบลหรือแขวง",180],["district","อำเภอ / เขต",80],["province","จังหวัด",80],["postalCode","รหัสไปรษณีย์",5]];
function string(data,key){return String(data.get(key)??"");}
function avatar(profile) {
  const path=paths[profile.avatarStyle];
  return path?<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d={path}/></svg>:
    Array.from(profile.displayName||profile.email||"V")[0];
}

export default function BuyerAccount({origin,catalog,enabled,privatePhotosEnabled}) {
  const configured=enabled&&commerceOrigin(origin,catalog);
  const api=useMemo(()=>makeCheckoutClient(origin,catalog),[origin,catalog]);
  const {session,setSession}=useBuyerSession();
  const [data,setData]=useState(null),[mode,setMode]=useState("login"),[challenge,setChallenge]=useState(null);
  const [working,setWorking]=useState(false),[notice,setNotice]=useState(""),[error,setError]=useState("");
  const [edit,setEdit]=useState(null),[deleteId,setDeleteId]=useState(null);
  const lock=useRef(false);
  const profile=data?.profile;
  const addresses=data?.addresses??[];
  useEffect(()=>{
    if(!configured||!session?.accessToken)return;
    let active=true;
    api.buyerAccount(session.accessToken).then(x=>{if(active)setData(x);}).catch(e=>{
      if(!active)return;
      if(e.status===401)setSession(null);
      setError(e.message);
    });
    return()=>{active=false;};
  },[configured,session,api,setSession]);
  function clear(){setSession(null);setData(null);setChallenge(null);setEdit(null);setDeleteId(null);setMode("login");}
  async function action(fn,success="") {
    if(lock.current)return;
    lock.current=true;setWorking(true);setNotice("");setError("");
    try{await fn();if(success)setNotice(success);}
    catch(e){
      if(e.status===401&&(session||challenge))clear();
      setError(e.status===401&&!session?"อีเมล รหัสผ่าน หรือรหัสยืนยันไม่ถูกต้อง":e.status===409?"บันทึกไม่ได้ ตรวจจำนวนที่อยู่แล้วลองใหม่":e.status===503?"ระบบบัญชียังไม่พร้อม ลองใหม่ภายหลัง":e.message);
    }finally{lock.current=false;setWorking(false);}
  }
  async function accept(result){
    if(result?.mfaRequired===true){setChallenge(result.challengeToken);return;}
    if(typeof result?.accessToken!=="string"||typeof result?.refreshToken!=="string")throw new Error("ไม่พบเซสชัน");
    const account=await api.buyerAccount(result.accessToken);
    setData(account);setSession(result);setChallenge(null);
  }

  return <div className="buyer-shell">
    <header><Link href="/" aria-label="กลับหน้าร้าน VelShop"><img src="/velnox.svg" alt="Velnox"/></Link><Link href="/">กลับหน้าร้าน</Link></header>
    <main>
      {error&&<p role="alert" className="buyer-alert">{error}</p>}
      {notice&&<p role="status" className="buyer-ok">{notice}</p>}
      {!configured?<section className="buyer-box"><h1>บัญชีผู้ซื้อ</h1><p>เว็บไซต์นี้ยังไม่เชื่อม API บัญชีที่ได้รับอนุญาต จึงไม่เปิดรับอีเมล รหัสผ่าน หรือที่อยู่</p></section>:
      !session?<section className="buyer-box buyer-auth">
        <p className="buyer-tag">VELSHOP · บัญชีทดสอบ</p><h1>{challenge?"ยืนยันตัวตน":mode==="register"?"สมัครสมาชิก":"เข้าสู่ระบบผู้ซื้อ"}</h1>
        <p>ใช้ข้อมูลทดสอบเท่านั้น ไม่ใช้รหัสผ่านหรือที่อยู่จริง</p>
        <form key={challenge?"mfa":mode} onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);
          void action(async()=>{
            if(challenge)return accept(await api.mfa(challenge,string(f,"code").trim()));
            if(mode==="login")return accept(await api.login(string(f,"email").trim(),string(f,"password")));
            await api.register({email:string(f,"email").trim(),password:string(f,"password"),displayName:string(f,"displayName").trim(),
              consents:{termsVersion:STAGING_NOTICE_VERSION,privacyVersion:STAGING_NOTICE_VERSION}});
            setMode("login");setNotice("ส่งคำขอสมัครแล้ว หากบัญชีนี้พร้อมใช้ ให้เข้าสู่ระบบด้วยข้อมูลที่ตั้งไว้");
          });
        }}>
          {challenge?<label>รหัสยืนยัน<input name="code" required autoComplete="one-time-code" maxLength={64}/></label>:<>
            {mode==="register"&&<label>ชื่อที่แสดง<input name="displayName" required maxLength={80} autoComplete="nickname"/></label>}
            <label>อีเมล<input name="email" type="email" required maxLength={254} autoComplete="username"/></label>
            <label>รหัสผ่าน<input name="password" type="password" required minLength={mode==="register"?10:1} maxLength={128}
              autoComplete={mode==="register"?"new-password":"current-password"}/></label>
            {mode==="register"&&<label className="buyer-check"><input type="checkbox" required/>ฉันยอมรับว่าเป็นบัญชีทดสอบ ระบบจะบันทึกข้อมูลที่กรอกไว้เพื่อทดสอบเท่านั้น</label>}
          </>}
          <button disabled={working}>{working?"กำลังตรวจสอบ":challenge?"ยืนยันรหัส":mode==="register"?"สร้างบัญชีทดสอบ":"เข้าสู่ระบบ"}</button>
        </form>
        {!challenge&&<button type="button" disabled={working} className="buyer-ghost" onClick={()=>{setMode(mode==="login"?"register":"login");setError("");setNotice("");}}>{mode==="login"?"สมัครสมาชิก":"กลับไปเข้าสู่ระบบ"}</button>}
      </section>:
      !profile?<section className="buyer-box"><h1>บัญชีผู้ซื้อ</h1><p>กำลังโหลดบัญชี</p><button onClick={clear}>กลับไปเข้าสู่ระบบ</button></section>:
      <>
        <section className="buyer-cover" data-cover={profile.coverStyle}>
          <div className="buyer-avatar">{avatar(profile)}</div><div><p>บัญชีผู้ซื้อ</p><h1>{profile.displayName||"บัญชีของฉัน"}</h1></div>
          <button disabled={working} onClick={()=>void action(async()=>{try{await api.logout(session.refreshToken);}finally{clear();}})}>ออกจากระบบ</button>
        </section>
        <div className="buyer-columns">
          <section className="buyer-box"><h2>โปรไฟล์และการแสดงผล</h2><p className="buyer-email">{profile.email} · {profile.emailVerified?"ยืนยันอีเมลแล้ว":"ยังไม่ยืนยันอีเมล"}</p>
            <form key={[profile.displayName,profile.avatarStyle,profile.coverStyle].join("|")} onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void action(async()=>setData(await api.saveProfile(session.accessToken,{
              displayName:string(f,"displayName").trim(),avatarStyle:string(f,"avatarStyle"),coverStyle:string(f,"coverStyle"),
            })),"บันทึกโปรไฟล์แล้ว");}}>
              <label>ชื่อที่แสดง<input required name="displayName" maxLength={80} defaultValue={profile.displayName}/></label>
              <label>ไอคอนโปรไฟล์<select name="avatarStyle" defaultValue={profile.avatarStyle}>{Object.entries(avatars).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
              <label>พื้นหลังโปรไฟล์<select name="coverStyle" defaultValue={profile.coverStyle}>{Object.entries(covers).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
              <button disabled={working}>บันทึกโปรไฟล์</button>
            </form>
          </section>
          {privatePhotosEnabled&&<PrivatePhotos key={session.accessToken} origin={origin} catalog={catalog}
            token={session.accessToken} working={working} action={action}/>}
          <section className="buyer-box" aria-label="สมุดที่อยู่"><h2>สมุดที่อยู่</h2><p>เก็บได้ไม่เกิน 10 ที่อยู่สำหรับบัญชีนี้</p>
            {addresses.length===0&&<p>ยังไม่มีที่อยู่</p>}
            {addresses.map(x=><article className="buyer-address" key={x.id}>
              <strong>{x.label}</strong>{x.isDefault&&<small>ที่อยู่หลัก</small>}
              <p>{x.recipient} · {x.line} {x.district} {x.province} {x.postalCode}</p>
              <button className="buyer-ghost" disabled={working} onClick={()=>{setEdit(x);setDeleteId(null);}}>แก้ไข {x.label}</button>
              <button className="buyer-ghost" disabled={working} onClick={()=>setDeleteId(x.id)}>ลบ {x.label}</button>
              {deleteId===x.id&&<div><button disabled={working} onClick={()=>void action(async()=>{setData(await api.deleteAddress(session.accessToken,x.id));if(edit?.id===x.id)setEdit(null);setDeleteId(null);},"ลบที่อยู่แล้ว")}>ยืนยันลบที่อยู่</button><button className="buyer-ghost" onClick={()=>setDeleteId(null)}>ยกเลิกการลบ</button></div>}
            </article>)}
            {edit===null?<button disabled={working||addresses.length>=10} onClick={()=>setEdit({})}>เพิ่มที่อยู่</button>:<form aria-label="แบบฟอร์มที่อยู่" className="buyer-address-form" key={edit.id??"new"}
              onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);
                const body=Object.fromEntries(fields.map(([name])=>[name,string(f,name).trim()]));body.isDefault=f.has("isDefault");
                void action(async()=>{setData(await api.saveAddress(session.accessToken,body,edit.id??null));setEdit(null);},"บันทึกที่อยู่แล้ว");
              }}>
              {fields.map(([name,label,max])=><label key={name}>{label}<input name={name} defaultValue={edit[name]??""} required maxLength={max}
                {...(name==="postalCode"?{inputMode:"numeric",pattern:"[1-9][0-9]{4}"}:{})}/></label>)}
              <label className="buyer-check"><input type="checkbox" name="isDefault" defaultChecked={Boolean(edit.isDefault)||addresses.length===0} disabled={Boolean(edit.isDefault)}/>ใช้เป็นที่อยู่หลัก</label>
              <div><button disabled={working}>บันทึกที่อยู่</button><button type="button" className="buyer-ghost" disabled={working} onClick={()=>setEdit(null)}>ยกเลิก</button></div>
            </form>}
          </section>
        </div>
      </>}
    </main>
  </div>;
}
