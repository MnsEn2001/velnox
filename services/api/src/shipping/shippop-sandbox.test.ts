import {describe,expect,it,vi} from "vitest";
import {parseShippopSandboxOffer,ShippopSandboxRates} from "./shippop-sandbox.js";

const allowed=new Set(["FLE","EMST","EMSX"]);
const config={appEnv:"staging",enabled:true,key:"disposable-quote-fixture",allowedCouriers:[...allowed]};
const parcel={fromPostalCode:"10400",toPostalCode:"10500",weightGrams:500,widthCm:20,lengthCm:30,heightCm:10};
const row=(courier_code:string,price:number,available=true)=>({
 courier_code,price,available,courier_name:"Carrier "+courier_code,estimate_time:"1-2 วัน",price_fuel_surcharge:10,
});
const ready={status:true,data:{"0":{FLE:row("FLE",45),EMST:row("EMST",40),EMSX:row("EMSX",20,false),OTHER:row("OTHER",5)}}};

describe("SHIPPOP Sandbox quote adapter",()=>{
 it("lists eligible carriers without selecting any; uses inclusive price exactly once in satang",()=>{
   expect(parseShippopSandboxOffer(ready,allowed)).toEqual({state:"quoted",offers:[
     {courierCode:"EMST",carrierName:"Carrier EMST",priceSatang:4000,estimatedDelivery:"1-2 วัน",source:"shippop_sandbox"},
     {courierCode:"FLE",carrierName:"Carrier FLE",priceSatang:4500,estimatedDelivery:"1-2 วัน",source:"shippop_sandbox"},
   ]});
   expect(parseShippopSandboxOffer({status:true,data:[{EMST:row("EMST",40)}]},allowed)).toMatchObject({
     state:"quoted",offers:[{courierCode:"EMST"}],
   });
   expect(parseShippopSandboxOffer({status:true,data:{"0":{FLE:row("FLE",45,false)}}},allowed)).toEqual({state:"no_service",offers:[]});
 });
 it("rejects provider error, inconsistent code, malformed amount and missing availability",()=>{
   for(const value of [{status:false,data:{}},{status:true,data:{}},
     {status:true,data:{"0":{FLE:row("OTHER",30)}}},{status:true,data:{"0":{FLE:row("FLE",30.5)}}},
     {status:true,data:{"0":{FLE:{...row("FLE",30),available:"true"}}}},
   ]) expect(()=>parseShippopSandboxOffer(value,allowed)).toThrow();
 });
 it("uses only the fixed Development price endpoint and ignores extra PII in supplied object",async()=>{
   const request=vi.fn<typeof fetch>().mockResolvedValue(Response.json(ready));
   const adapter=new ShippopSandboxRates(config,request);
   const extended={...parcel,name:"unused",address:"unused",tel:"unused",cod_amount:500};
   expect((await adapter.quote(extended)).state).toBe("quoted");
   const [url,init]=request.mock.calls[0]!;
   expect(url).toBe("https://mkpservice.shippop.dev/pricelist/");
   expect(init).toMatchObject({method:"POST",redirect:"error"});
   expect(JSON.parse(String(init?.body))).toEqual({api_key:config.key,data:{"0":{
      from:{postcode:"10400"},to:{postcode:"10500"},parcel:{name:"Velnox sandbox parcel",weight:500,width:20,length:30,height:10},showall:0,
   }}});
 });
 it("denies production, disabled mode, invalid dimensions, timeout and oversize response without fallback prices",async()=>{
   const request=vi.fn<typeof fetch>();
   expect(()=>new ShippopSandboxRates({...config,appEnv:"production"},request)).toThrow();
   expect(()=>new ShippopSandboxRates({...config,enabled:false},request)).toThrow();
   const adapter=new ShippopSandboxRates(config,request);
   await expect(adapter.quote({...parcel,weightGrams:0})).rejects.toMatchObject({code:"VALIDATION_FAILED"});
   expect(request).not.toHaveBeenCalled();
   request.mockRejectedValueOnce(new Error("synthetic timeout"));
   await expect(adapter.quote(parcel)).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
   request.mockResolvedValueOnce(Response.json({large:"a".repeat(70*1024)}));
   await expect(adapter.quote(parcel)).rejects.toMatchObject({code:"DEPENDENCY_UNAVAILABLE"});
 });
});
