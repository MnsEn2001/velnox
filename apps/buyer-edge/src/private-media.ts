const PROFILE_PHOTOS=new Map<string,"avatar"|"cover">([
  ["/v1/buyer/account/private-photos/avatar","avatar"],
  ["/v1/buyer/account/private-photos/cover","cover"],
]);
export const privatePhoto=(path:string)=>PROFILE_PHOTOS.get(path);
type ImageType="image/png"|"image/jpeg"|"image/webp";
type PrivatePhotoKind=NonNullable<ReturnType<typeof privatePhoto>>;
export interface BuyerMediaEnv {
  BUYER_EDGE_PRIVATE_MEDIA?: string;
  EDGE_MEDIA_DATABASE_URL?: string;
  BUYER_PRIVATE_PHOTOS?: {
    get(key:string):Promise<{body:ReadableStream;size:number}|null>;
    put(key:string,bytes:ArrayBuffer):Promise<unknown>;
    delete(key:string):Promise<void>;
  };
  BUYER_PHOTO_RATE_LIMITER?: {limit(input:{key:string}):Promise<{success:boolean}>};
}

function photoType(raw:string|null):ImageType|null {
  return raw==="image/png"||raw==="image/jpeg"||raw==="image/webp"?raw:null;
}
function matches(bytes:Uint8Array,type:ImageType):boolean {
  const starts=(prefix:number[],offset=0)=>prefix.every((b,i)=>bytes[offset+i]===b);
  if(type==="image/png")return bytes.length>=33&&starts([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82]);
  if(type==="image/jpeg")return bytes.length>=6&&starts([255,216,255])&&starts([255,217],bytes.length-2);
  return bytes.length>=20&&starts([82,73,70,70])&&starts([87,69,66,80],8)&&
    new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(4,true)===bytes.length-8;
}
async function photoBytes(request:Request,max:number):Promise<{status:400|413|415}|{bytes:ArrayBuffer}> {
  const type=photoType(request.headers.get("content-type"));
  if(type===null||request.headers.has("content-encoding"))return {status:415};
  const length=request.headers.get("content-length");
  if(length!==null&&!/^\d{1,10}$/.test(length))return {status:400};
  if(length!==null&&Number(length)>max)return {status:413};
  if(!request.body)return {status:400};
  const reader=request.body.getReader(),buffer=new Uint8Array(length===null?max:Number(length));
  let count=0, expired=false;
  const timeout=setTimeout(()=>{expired=true;void reader.cancel().catch(()=>undefined);},5000);
  try {
    while(true){
      const part=await reader.read();
      if(part.done)break;
      if(count+part.value.byteLength>max)return {status:413};
      if(count+part.value.byteLength>buffer.byteLength)return {status:400};
      buffer.set(part.value,count);
      count+=part.value.byteLength;
    }
  }catch{return {status:400};}
  finally{clearTimeout(timeout);void reader.cancel().catch(()=>undefined);}
  if(expired||count===0||(length!==null&&Number(length)!==count))return {status:400};
  const bytes=count===buffer.byteLength?buffer:buffer.slice(0,count);
  return matches(bytes,type)?{bytes:bytes.buffer}:{status:415};
}
export async function handlePrivatePhoto(
  request:Request,env:BuyerMediaEnv,owner:string,kind:PrivatePhotoKind,
  permitted:()=>Promise<boolean>,headers:Record<string,string>,
) {
  const bucket=env.BUYER_PRIVATE_PHOTOS, limiter=env.BUYER_PHOTO_RATE_LIMITER;
  const fail=(status:number,code:string,extra:Record<string,string>={})=>Response.json({code},{status,headers:{...headers,...extra}});
  if(!bucket||!limiter)return fail(503,"DEPENDENCY_UNAVAILABLE");
  const key="buyer-quarantine/v1/"+owner.toLowerCase()+"/"+kind;
  const max=kind==="avatar"?1024*1024:2*1024*1024;
  if((await limiter.limit({key:owner.toLowerCase()+":"+(request.method==="GET"?"read":"write")})).success!==true)
    return fail(429,"RATE_LIMITED",{"retry-after":"60"});
  if(!await permitted())return fail(401,"UNAUTHENTICATED");
  if(request.method==="PUT"){
    const input=await photoBytes(request,max);
    if("status" in input)return fail(input.status,input.status===413?"PAYLOAD_TOO_LARGE":input.status===415?"UNSUPPORTED_MEDIA_TYPE":"VALIDATION_FAILED");
    if(!await permitted())return fail(401,"UNAUTHENTICATED");
    await bucket.put(key,input.bytes);
    return Response.json({kind,status:"quarantined"},{status:200,headers});
  }
  if(request.method==="DELETE"){
    if(request.body!==null)return fail(400,"VALIDATION_FAILED");
    await bucket.delete(key);
    return new Response(null,{status:204,headers});
  }
  const object=await bucket.get(key);
  if(!object)return fail(404,"NOT_FOUND");
  // A session revoked while R2 was reading must not receive the photo stream.
  let stillPermitted=false;
  try { stillPermitted=await permitted(); }
  catch {
    void object.body.cancel().catch(()=>undefined);
    return fail(503,"DEPENDENCY_UNAVAILABLE");
  }
  if(!stillPermitted){
    void object.body.cancel().catch(()=>undefined);
    return fail(401,"UNAUTHENTICATED");
  }
  if(!Number.isSafeInteger(object.size)||object.size<=0||object.size>max) {
    void object.body.cancel().catch(()=>undefined);
    return fail(503,"DEPENDENCY_UNAVAILABLE");
  }
  return new Response(object.body,{status:200,headers:{...headers,"content-type":"application/octet-stream",
    "content-disposition":'attachment; filename="velnox-photo.bin"',"content-security-policy":"default-src 'none'; sandbox"}});
}
