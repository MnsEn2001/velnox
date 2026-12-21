import { VelnoxError } from "@velnox/business-core";

const DEV_RATE_URL = "https://mkpservice.shippop.dev/pricelist/";
const MAX_RESPONSE = 64 * 1024;
const CODE = /^[A-Z][A-Z0-9_-]{0,23}$/;
const POSTAL = /^[1-9][0-9]{4}$/;
const invalid = () => new VelnoxError("VALIDATION_FAILED","provide the origin, destination and packed parcel dimensions");
const unavailable = () => new VelnoxError("DEPENDENCY_UNAVAILABLE","SHIPPOP Sandbox quotes are unavailable");
const obj = (value:unknown):Record<string,unknown>|null =>
  value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:null;
const intIn=(value:unknown,min:number,max:number) =>
  typeof value==="number"&&Number.isSafeInteger(value)&&value>=min&&value<=max;
function text(value:unknown,max:number) {
  return typeof value==="string"&&value===value.trim()&&value.length>0&&value.length<=max&&
    !/[\p{Cc}\p{Cf}<>]/u.test(value) ? value : null;
}
export interface SandboxParcel {
  fromPostalCode:string;
  toPostalCode:string;
  weightGrams:number;
  widthCm:number;
  lengthCm:number;
  heightCm:number;
}
export interface SandboxCarrierOffer {
  courierCode:string;
  carrierName:string;
  priceSatang:number;
  estimatedDelivery:string|null;
  source:"shippop_sandbox";
}
export type SandboxQuoteResult = { state:"quoted"; offers:SandboxCarrierOffer[] } | { state:"no_service"; offers:[] };

export function parseShippopSandboxOffer(raw:unknown, allow:ReadonlySet<string>):SandboxQuoteResult {
  const root=obj(raw), data=root?.data;
  const bucket=obj(Array.isArray(data)?data[0]:obj(data)?.["0"]);
  if(root?.status!==true||!bucket) throw unavailable();
  const rows=Object.entries(bucket);
  if(rows.length>100) throw unavailable();
  const offers:SandboxCarrierOffer[]=[];
  for(const [code,value] of rows) {
    if(!allow.has(code)) continue;
    const rate=obj(value);
    if(!rate||rate.courier_code!==code||typeof rate.available!=="boolean") throw unavailable();
    if(!rate.available) continue;
    const carrierName=text(rate.courier_name,80);
    // Provider docs define price as integer THB with applicable route
    // surcharges included. Never sum surcharge fields a second time.
    if(!intIn(rate.price,0,10_000)||!carrierName) throw unavailable();
    offers.push({courierCode:code,carrierName,priceSatang:Number(rate.price)*100,
      estimatedDelivery:text(rate.estimate_time,120),source:"shippop_sandbox"});
  }
  if(offers.length===0) return {state:"no_service",offers:[]};
  // Stable presentation only. An offer is never preselected, even if only one exists.
  offers.sort((a,b)=>a.priceSatang-b.priceSatang||a.courierCode.localeCompare(b.courierCode));
  return {state:"quoted",offers};
}

async function readJson(response:Response) {
  if(!response.ok||!response.body) throw unavailable();
  const contentType=response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if(contentType!=="application/json") throw unavailable();
  const length=response.headers.get("content-length");
  if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX_RESPONSE)) throw unavailable();
  const reader=response.body.getReader();
  let bytes=0;
  const chunks:Uint8Array[]=[];
  try {
    while(true) {
      const {value,done}=await reader.read();
      if(done) break;
      bytes+=value.byteLength;
      if(bytes>MAX_RESPONSE) throw unavailable();
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } finally {
    // Cancels only an unread/oversized test response, never a shipment.
    void reader.cancel().catch(()=>undefined);
  }
}

export class ShippopSandboxRates {
  private readonly allowed:Set<string>;
  private readonly key:string;
  // Not wired to the public checkout: verify provider data and packing facts first.
  constructor(options:{appEnv:string;enabled:boolean;key:string;allowedCouriers:readonly string[]},
              private readonly request:typeof fetch=fetch) {
    if(options.appEnv!=="staging"||!options.enabled||!text(options.key,256)||
      !options.allowedCouriers.length||options.allowedCouriers.length>32||
      options.allowedCouriers.some(x=>!CODE.test(x))) throw unavailable();
    this.allowed=new Set(options.allowedCouriers);
    this.key=options.key;
  }
  async quote(parcel:SandboxParcel):Promise<SandboxQuoteResult> {
    if(!parcel||typeof parcel.fromPostalCode!=="string"||typeof parcel.toPostalCode!=="string"||
      !POSTAL.test(parcel.fromPostalCode)||!POSTAL.test(parcel.toPostalCode)||
      !intIn(parcel.weightGrams,1,100_000)||!intIn(parcel.widthCm,1,300)||
      !intIn(parcel.lengthCm,1,300)||!intIn(parcel.heightCm,1,300)) throw invalid();
    // No buyer names, phone numbers, exact addresses or payment amounts. The
    // provider must confirm whether these fields suffice for a usable estimate.
    const body={api_key:this.key,data:{"0":{
      from:{postcode:parcel.fromPostalCode},to:{postcode:parcel.toPostalCode},
      parcel:{name:"Velnox sandbox parcel",weight:parcel.weightGrams,
        width:parcel.widthCm,length:parcel.lengthCm,height:parcel.heightCm},
      showall:0,
    }}};
    try {
      const response=await this.request(DEV_RATE_URL,{
        method:"POST",headers:{accept:"application/json","content-type":"application/json"},
        body:JSON.stringify(body),redirect:"error",signal:AbortSignal.timeout(3500),
      });
      return parseShippopSandboxOffer(await readJson(response),this.allowed);
    }catch{throw unavailable();}
  }
}
