"use client";
import Link from "next/link";
import {useEffect,useMemo,useRef,useState} from "react";
import {useBuyerSession} from "./buyer-session.jsx";
import {makeInquiryClient} from "./shop-inquiries.mjs";

export default function ShopInquiries({origin,catalog,product,onSent}) {
  const {session,setSession}=useBuyerSession();
  const token=session?.accessToken;
  const api=useMemo(()=>makeInquiryClient(origin,catalog),[origin,catalog]);
  if(!token)return <div className="workspace-card"><p>เข้าสู่ระบบเพื่อส่งและอ่านข้อความกับร้านค้า</p><Link className="workspace-action" href="/account">เข้าสู่ระบบเพื่อใช้ข้อความ</Link></div>;
  return <Inbox key={token} api={api} token={token} invalidate={()=>setSession(null)} product={product} onSent={onSent}/>;
}

function Inbox({api,token,invalidate,product,onSent}) {
  const [threads,setThreads]=useState(null),[current,setCurrent]=useState(null);
  const [error,setError]=useState(""),[waiting,setWaiting]=useState(false);
  const [text,setText]=useState(""),[retry,setRetry]=useState(0);
  const busy=useRef(false);
  const active=useRef(true);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  useEffect(()=>{
    if(product)return;
    const c=new AbortController();
    api.list(token,c.signal).then(x=>{if(!c.signal.aborted)setThreads(x.items);}).catch(e=>{
      if(c.signal.aborted)return;
      if(e.status===401){invalidate();return;}
      setError(e.message);
    });
    return ()=>c.abort();
  },[api,token,product,retry]);
  async function action(operation) {
    if(busy.current)return;
    busy.current=true;setWaiting(true);setError("");
    try{await operation();}
    catch(e){if(active.current){if(e.status===401)invalidate();else setError(e.message);}}
    finally{busy.current=false;if(active.current)setWaiting(false);}
  }
  const load=id=>action(async()=>{const view=await api.read(token,id);if(active.current){setCurrent(view);setText("");}});
  const submit=e=>{
    e.preventDefault();
    const value=text.trim();
    if(!value)return;
    const id=current?.thread.id;
    void action(async()=>{
      const sent=product?await api.start(token,product.id,value):await api.reply(token,id,value);
      if(!active.current)return;
      setText("");
      if(product){onSent();return;}
      setCurrent(x=>x?.thread?.id===id?{thread:sent.thread,messages:[...x.messages,sent.message].slice(-100)}:x);
      setThreads(x=>[sent.thread,...(x??[]).filter(t=>t.id!==id)]);
    });
  };
  const form=<form className="inquiry-form" onSubmit={submit}>
    <label>ข้อความถึงร้านค้า<textarea required maxLength={1000} rows={3} value={text} onChange={e=>setText(e.target.value)}/></label>
    <p>อย่าใส่รหัสผ่าน ที่อยู่ หรือข้อมูลบัตรในข้อความ</p>
    <button type="submit" className="workspace-action inquiry-send" disabled={waiting||!text.trim()}>{waiting?"กำลังส่ง…":"ส่งข้อความ"}</button>
  </form>;
  return <div className="workspace-card inquiry-card" aria-busy={waiting}>
    {error&&<p role="alert">{error}</p>}
    {product?<><h3>สอบถามร้านค้าเกี่ยวกับ {product.title}</h3>{form}</>:
    current?<><div className="workspace-controls"><button type="button" disabled={waiting} className="workspace-action" onClick={()=>{setCurrent(null);setText("");setError("");setRetry(x=>x+1);}}>กลับกล่องข้อความ</button><button type="button" disabled={waiting} className="workspace-action" onClick={()=>{const id=current.thread.id;void action(async()=>{const view=await api.read(token,id);if(active.current)setCurrent(view);});}}>รีเฟรชข้อความ</button></div>
      <h2>{current.thread.productTitle}</h2>
      <ul className="inquiry-messages" aria-label="ประวัติข้อความ">{current.messages.map(message=><li key={message.id} data-sender={message.sender}><span>{message.sender==="buyer"?"คุณ":"ร้านค้า"} · <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString("th-TH")}</time></span><p>{message.text}</p></li>)}</ul>
      {form}
    </>:<><h2>แชตกับร้านค้า</h2>{threads===null&&!error&&<p role="status">กำลังโหลดกล่องข้อความ…</p>}
      {error&&<button type="button" className="workspace-action" onClick={()=>{setError("");setRetry(x=>x+1);}}>ลองโหลดใหม่</button>}
      {threads?.length===0&&<p>ยังไม่มีแชต เปิดรายละเอียดสินค้าเพื่อเริ่มสอบถามร้านค้า</p>}
      {threads?.length>0&&<ul className="workspace-list">{threads.map(item=><li key={item.id}><button type="button" disabled={waiting} className="workspace-action" onClick={()=>void load(item.id)}>{item.productTitle}</button></li>)}</ul>}</>}
  </div>;
}
