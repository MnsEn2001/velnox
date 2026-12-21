import {isIP} from "node:net";
import {requestJson} from "./request-json.js";

const ROUTES = new Map<string,number>([
  ["/v1/auth/register",202],
  ["/v1/auth/login",200],
  ["/v1/auth/mfa/verify",200],
  ["/v1/auth/refresh",200],
  ["/v1/auth/logout",200],
]);
export const authPath = (path: string) => ROUTES.has(path);
export interface BuyerAuthEnv {
  APP_ENV: string;
  BUYER_EDGE_AUTH?: string;
  BUYER_AUTH_ISSUER?: { fetch(request: Request): Promise<Response> };
  BUYER_AUTH_ISSUER_TOKEN?: string;
  BUYER_AUTH_RATE_LIMITER?: { limit(input: { key: string }): Promise<{ success: boolean }> };
}

export async function handleBuyerAuth(
  request: Request,url: URL,env: BuyerAuthEnv,origin: string|null,allowed: boolean,headers: Record<string,string>,
) {
  const error=(status:number,code:string,extra:Record<string,string>={})=>Response.json({code},{status,headers:{...headers,...extra}});
  const rateLimited=(seconds:string)=>error(429,"RATE_LIMITED",{"retry-after":seconds,
    ...(allowed?{"access-control-expose-headers":"Retry-After"}:{})});
  const unavailable=()=>error(503,"DEPENDENCY_UNAVAILABLE");
  const issuer=env.BUYER_AUTH_ISSUER, limiter=env.BUYER_AUTH_RATE_LIMITER, token=env.BUYER_AUTH_ISSUER_TOKEN;
  if(env.APP_ENV!=="staging"||env.BUYER_EDGE_AUTH!=="1"||!issuer||!limiter||
     typeof token!=="string"||!/^[A-Za-z0-9_-]{32,128}$/.test(token))return unavailable();
  if(origin!==null&&!allowed)return error(403,"FORBIDDEN");
  if(url.search)return error(400,"VALIDATION_FAILED");
  if(request.method==="OPTIONS") {
    const names=(request.headers.get("access-control-request-headers")??"").toLowerCase().split(",").map(name=>name.trim()).filter(Boolean);
    if(!allowed||request.headers.get("access-control-request-method")!=="POST"||names.some(name=>name!=="content-type"))return error(403,"FORBIDDEN");
    return new Response(null,{status:204,headers:{...headers,
      "access-control-allow-methods":"POST, OPTIONS","access-control-allow-headers":"Content-Type"}});
  }
  if(request.method!=="POST")return error(405,"METHOD_NOT_ALLOWED",{allow:"POST, OPTIONS"});
  // Only the Cloudflare-supplied address, never X-Forwarded-For or a caller-supplied key.
  const ip=request.headers.get("cf-connecting-ip")??"";
  if(!isIP(ip))return unavailable();

  try {
    if((await limiter.limit({key:url.pathname+":"+ip})).success!==true)
      return rateLimited("60");
    const body=await requestJson(request,4096);
    if(body===null)return error(400,"VALIDATION_FAILED");
    // Host is constant; the actual destination is the named private service binding.
    // Never forward client headers, cookies, auth, request ID, or redirects.
    const abort=new AbortController();
    const timer=setTimeout(()=>abort.abort(),5000);
    try {
      const result=await issuer.fetch(new Request("https://velnox-identity.internal"+url.pathname,{
        method:"POST",redirect:"manual",signal:abort.signal,body:JSON.stringify(body),
        headers:{"content-type":"application/json","x-velnox-gateway-token":token},
      }));
      const expected=ROUTES.get(url.pathname);
      if(result.status===429) {
        void result.body?.cancel().catch(()=>undefined);
        const retry=result.headers.get("retry-after")??"";
        return rateLimited(/^(?:[1-9]|[1-5][0-9]|60)$/.test(retry)?retry:"60");
      }
      if(result.status===401) { void result.body?.cancel().catch(()=>undefined); return error(401,"UNAUTHENTICATED"); }
      if(result.status===400) { void result.body?.cancel().catch(()=>undefined); return error(400,"VALIDATION_FAILED"); }
      if(result.status!==expected||!result.body||result.headers.get("content-type")?.split(";")[0]?.trim()!=="application/json") {
        void result.body?.cancel().catch(()=>undefined);
        return unavailable();
      }
      return new Response(result.body,{status:result.status,headers:{...headers,"content-type":"application/json; charset=utf-8"}});
    } finally {clearTimeout(timer);}
  } catch {return unavailable();}
}
