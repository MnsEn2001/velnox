import {commerceOrigin} from "./checkout/client.mjs";
const ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const PATH="/v1/buyer/inquiries";
const errors={400:"ตรวจข้อความแล้วลองใหม่",401:"เซสชันหมดอายุ",403:"บัญชีนี้ยังไม่มีสิทธิ์ใช้ข้อความ",404:"ไม่พบสินค้า หรือไม่สามารถเปิดแชตนี้ได้",429:"ส่งข้อความถี่เกินไป ลองใหม่ภายหลัง"};
class InquiryError extends Error {
  constructor(status){super(errors[status]??"ยังไม่สามารถเชื่อมระบบข้อความ ลองอีกครั้ง");this.status=status;}
}
export function makeInquiryClient(origin,catalog,fetcher=fetch) {
  const base=commerceOrigin(origin,catalog);
  const resource=id=>{if(typeof id!=="string"||!ID.test(id))throw new InquiryError(400);return PATH+"/"+id;};
  async function call(token,path,{body,signal}={}) {
    if(!base)throw new InquiryError(503);
    if(typeof token!=="string"||!token)throw new InquiryError(401);
    const c=new AbortController();
    const timer=setTimeout(()=>c.abort(),10000);
    const abort=()=>c.abort();
    signal?.addEventListener("abort",abort,{once:true});
    if(signal?.aborted)abort();
    try {
      const r=await fetcher(base+path,{method:body?"POST":"GET",credentials:"omit",redirect:"error",cache:"no-store",signal:c.signal,
        headers:{Accept:"application/json",Authorization:"Bearer "+token,...(body?{"Content-Type":"application/json"}:{})},
        ...(body?{body:JSON.stringify(body)}:{})});
      if(!r.ok)throw new InquiryError(r.status);
      return await r.json();
    } catch(e){if(e instanceof InquiryError)throw e;throw new InquiryError(0);}
    finally{clearTimeout(timer);signal?.removeEventListener("abort",abort);}
  }
  return {
    list:(token,signal)=>call(token,PATH,{signal}),
    read:(token,id)=>call(token,resource(id)),
    start:(token,productId,text)=>call(token,PATH,{body:{productId,text}}),
    reply:(token,id,text)=>call(token,resource(id)+"/messages",{body:{text}}),
  };
}
