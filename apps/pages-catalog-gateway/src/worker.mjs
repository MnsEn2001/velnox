const detail=/^\/v1\/catalog\/products\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const collection="/v1/catalog/products";
export function handler() {
  return async (request,env) => {
    const origin=request.headers.get("Origin");
    const allowed=Boolean(origin&&origin===env.SHOP_ORIGIN);
    const headers={
      "cache-control":"no-store","vary":"Origin","x-content-type-options":"nosniff",
      ...(allowed?{"access-control-allow-origin":origin}:{}),
    };
    const json=(data,status)=>Response.json(data,{status,headers});
    const url=new URL(request.url);
    if(origin&&!allowed)return json({error:"origin_not_allowed"},403);
    if(url.pathname==="/health"&&request.method==="GET")return json({status:"ok",service:"velnox-pages-catalog-gateway"},200);
    if(url.pathname!==collection&&!detail.test(url.pathname))return json({error:"not_found"},404);
    if(request.method==="OPTIONS") {
      const method=request.headers.get("Access-Control-Request-Method");
      if(!allowed||method!=="GET"||request.headers.get("Access-Control-Request-Headers"))return json({error:"preflight_denied"},403);
      return new Response(null,{status:204,headers:{...headers,"access-control-allow-methods":"GET, OPTIONS"}});
    }
    if(request.method!=="GET")return json({error:"method_not_allowed"},405);
    const permitted=new Set(["q","limit","cursor","category"]);
    if(url.search.length>1200||[...url.searchParams.keys()].some(k=>!permitted.has(k))||
       (url.pathname!==collection&&url.search))return json({error:"bad_filter"},400);
    try {
      // Internal service binding; no client Authorization, Cookie, or Origin forwarded.
      const upstream=await env.CATALOG.fetch(new Request("https://catalog.internal"+url.pathname+url.search,
        {method:"GET",redirect:"manual",headers:{accept:"application/json"}}));
      if(![200,400,404,503].includes(upstream.status)||!upstream.headers.get("content-type")?.startsWith("application/json")){
        return json({error:"catalog_unavailable"},503);
      }
      return new Response(upstream.body,{status:upstream.status,headers:{...headers,"content-type":"application/json"}});
    } catch {
      return json({error:"catalog_unavailable"},503);
    }
  };
}
export default {fetch:handler()};
