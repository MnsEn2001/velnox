import {commerceOrigin} from "../checkout/client.mjs";

export const photoFormats = ["image/png", "image/jpeg", "image/webp"];
const limits = Object.freeze({avatar:1024*1024, cover:2*1024*1024});
const messages = {
  400:"ยังทำรายการรูปไม่ได้ กรุณาลองใหม่",
  401:"เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่",
  403:"บัญชีนี้ยังไม่มีสิทธิ์จัดการรูป",
  413:"ไฟล์รูปใหญ่กว่าที่กำหนด",
  415:"เปิดไฟล์นี้เป็น PNG, JPEG หรือ WebP ไม่ได้",
  429:"ทำรายการถี่เกินไป กรุณารอสักครู่แล้วลองใหม่",
  503:"พื้นที่เก็บรูปยังไม่พร้อม กรุณาลองใหม่ภายหลัง",
};
export class PrivatePhotoError extends Error {
  constructor(status){super(messages[status]??"ยังทำรายการรูปไม่ได้ กรุณาลองใหม่");this.status=status;}
}
export function validatePrivatePhoto(kind,file){
  if(!Object.hasOwn(limits,kind)||!file||typeof file.arrayBuffer!=="function"||!Number.isSafeInteger(file.size)||file.size<1)throw new PrivatePhotoError(400);
  if(!photoFormats.includes(file.type))throw new PrivatePhotoError(415);
  if(file.size>limits[kind])throw new PrivatePhotoError(413);
}

export function makePrivatePhotosClient(origin,catalog,fetcher=fetch){
  const endpoint=commerceOrigin(origin,catalog);
  async function request(kind,method,token,file){
    if(!endpoint)throw new PrivatePhotoError(503);
    if(!Object.hasOwn(limits,kind))throw new PrivatePhotoError(400);
    if(typeof token!=="string"||!token)throw new PrivatePhotoError(401);
    if(method==="PUT")validatePrivatePhoto(kind,file);
    const c=new AbortController();
    const timer=setTimeout(()=>c.abort(),10000);
    try{
      const r=await fetcher(endpoint+"/v1/buyer/account/private-photos/"+kind,{
        method,signal:c.signal,redirect:"error",cache:"no-store",credentials:"omit",
        headers:{Accept:method==="GET"?"application/octet-stream":"application/json",Authorization:"Bearer "+token,
          ...(method==="PUT"?{"Content-Type":file.type}:{})},
        ...(method==="PUT"?{body:file}:{}),
      });
      if(method==="GET"&&r.status===404){void r.body?.cancel().catch(()=>undefined);return false;}
      if(!r.ok){void r.body?.cancel().catch(()=>undefined);throw new PrivatePhotoError(r.status);}
      if(method==="PUT"){
        const result=await r.json();
        if(r.status!==200||result?.kind!==kind||result?.status!=="quarantined")throw new PrivatePhotoError(0);
        return true;
      }
      if(method==="DELETE"){
        if(r.status!==204)throw new PrivatePhotoError(0);
        return true;
      }
      // Query only existence. Never render or retain the raw quarantined bytes.
      void r.body?.cancel().catch(()=>undefined);
      if(r.status!==200||r.headers.get("content-type")!=="application/octet-stream")throw new PrivatePhotoError(0);
      return true;
    }catch(e){if(e instanceof PrivatePhotoError)throw e;throw new PrivatePhotoError(0);}
    finally{clearTimeout(timer);}
  }
  return {
    save:(token,kind,file)=>request(kind,"PUT",token,file),
    exists:(token,kind)=>request(kind,"GET",token),
    remove:(token,kind)=>request(kind,"DELETE",token),
  };
}
