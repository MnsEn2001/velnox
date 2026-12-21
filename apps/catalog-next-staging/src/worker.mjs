import { handler,query } from "../../catalog-edge/src/worker.mjs";

const images=new Map([
  ["00000000-0000-4000-8000-000000005101","bag.png"],
  ["00000000-0000-4000-8000-000000005102","audio.png"],
  ["00000000-0000-4000-8000-000000005103","mug.png"],
  ["00000000-0000-4000-8000-000000005104","lamp.png"],
  ["00000000-0000-4000-8000-000000005105","shoes.png"],
  ["00000000-0000-4000-8000-000000005106","care.png"],
]);
const knownImages=new Set(images.values());
const prefix="/demo/";
export function createHandler(readRows=query,{role="velnox_catalog_next_ro",objectPrefix="catalog/demo/",syntheticOnly=false,service}={}) {
  return async function fetch(request,env) {
    const origin=request.headers.get("origin");
    const allowed=origin!==null&&origin===env.CATALOG_ORIGINS;
    const headers={"cache-control":"no-store","x-content-type-options":"nosniff","x-robots-tag":"noindex, nofollow","vary":"Origin",
      ...(allowed?{"access-control-allow-origin":origin}:{})};
    const json=(status,body)=>Response.json(body,{status,headers});
    const url=new URL(request.url);
    if(env.APP_ENV!=="staging"||url.origin!==env.CATALOG_BASE_URL||env.CATALOG_ROLE!==role)
      return json(503,{code:"DEPENDENCY_UNAVAILABLE"});
    if(origin!==null&&!allowed)return json(403,{code:"FORBIDDEN"});
    if(request.method!=="GET"&&request.method!=="OPTIONS")return json(405,{code:"METHOD_NOT_ALLOWED"});
    if(url.pathname.startsWith(prefix)){
      const file=url.pathname.slice(prefix.length);
      if(!knownImages.has(file)||request.method!=="GET"||url.search)return json(404,{code:"NOT_FOUND"});
      try {
        const object=await env.CATALOG_DEMO_ASSETS.get(objectPrefix+file);
        if(!object)return json(404,{code:"NOT_FOUND"});
        return new Response(object.body,{headers:{...headers,"content-type":"image/png","cache-control":"public, max-age=300"}});
      }catch{return json(503,{code:"DEPENDENCY_UNAVAILABLE"});}
    }
    if(service&&url.pathname==="/health"&&request.method==="GET")return json(200,{status:"ok",service,mode:"catalog-only"});
    const catalog=handler(async (cfg,sql,params)=>(await readRows(cfg,sql,params)).map(row=>{
      const asset=images.get(row.id);
      if(syntheticOnly&&!asset)throw new Error("unexpected catalog fixture");
      return {...row,image_url:asset?env.CATALOG_BASE_URL+prefix+asset:null};
    }));
    const upstream=await catalog(request,env);
    const out=new Headers(upstream.headers);
    for(const [name,val] of Object.entries(headers))out.set(name,val);
    return new Response(upstream.body,{status:upstream.status,headers:out});
  };
}
export default {fetch:createHandler()};
