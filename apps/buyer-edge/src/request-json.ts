export async function requestJson(request:Request,maxBytes:number) {
  const length=request.headers.get("content-length");
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>maxBytes))return null;
  if(request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase()!=="application/json"||!request.body)return null;
  const reader=request.body.getReader(), decoder=new TextDecoder("utf-8",{fatal:true});
  let bytes=0, serialized="";
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>maxBytes)return null;
      serialized+=decoder.decode(value,{stream:true});
    }
    serialized+=decoder.decode();
    const json:unknown=JSON.parse(serialized);
    return json!==null&&typeof json==="object"&&!Array.isArray(json)?json as Record<string,unknown>:null;
  } catch {return null;}
  finally {void reader.cancel().catch(()=>undefined);}
}
