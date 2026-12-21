const UUID=/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const HTTP_TEXT={
  400:"กรอกข้อมูลให้ครบแล้วลองใหม่",401:"เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่",
  403:"บัญชีนี้ยังไม่มีสิทธิ์ทำรายการ",404:"ไม่พบรายการ หรือสินค้าไม่พร้อมขาย",
  409:"ราคา สต็อก หรือใบเสนอราคาเปลี่ยน กรุณาตรวจตะกร้าและขอราคาใหม่",
  429:"ขอราคาเร็วเกินไป กรุณารอสักครู่แล้วลองใหม่",
  503:"บริการขนส่งทดสอบยังไม่พร้อม ระบบไม่ได้บันทึกยอดหรือสร้างคำสั่งซื้อ",
};
export class CheckoutError extends Error {
  constructor(status){super(HTTP_TEXT[status]??"ยังทำรายการไม่ได้ ลองอีกครั้ง");this.status=status;}
}
export function commerceOrigin(raw, catalog=""){
  try{
    const x=new URL(raw), y=catalog?new URL(catalog):null;
    if(x.protocol!=="https:"||x.username||x.password||x.pathname!=="/"||x.search||x.hash||x.origin===y?.origin)return null;
    return x.origin;
  }catch{return null;}
}
export function initialVariant(search){
  const raw=new URLSearchParams(search).get("variant");
  return raw&&UUID.test(raw)?raw:null;
}
export function shipmentSelections(quote, choices){
  if(!quote?.shipments?.length)return null;
  const seen=new Set(), confirmed=[];
  for(const group of quote.shipments){
    if(!UUID.test(group.storeId)||seen.has(group.storeId))return null;
    seen.add(group.storeId);
    const offerId=choices[group.storeId];
    const matching=group.offers.find(offer=>offer.offerId===offerId);
    if(!matching)return null;
    confirmed.push({storeId:group.storeId,offerId});
  }
  return confirmed;
}
export function makeCheckoutClient(origin, catalog, fetcher=fetch){
  const endpoint=commerceOrigin(origin,catalog);
  async function send(path,{method="GET",body,token}={}){
    if(!endpoint)throw new CheckoutError(503);
    const c=new AbortController();
    const timeout=setTimeout(()=>c.abort(),10000);
    try{
      const r=await fetcher(endpoint+path,{method,signal:c.signal,redirect:"error",cache:"no-store",credentials:"omit",
        headers:{Accept:"application/json",...(body?{"Content-Type":"application/json"}:{}),...(token?{Authorization:"Bearer "+token}:{})},
        ...(body?{body:JSON.stringify(body)}:{})});
      if(!r.ok)throw new CheckoutError(r.status);
      return await r.json();
    }catch(e){if(e instanceof CheckoutError)throw e;throw new CheckoutError(0);}
    finally{clearTimeout(timeout);}
  }
  const cartPath=(id)=>{if(!UUID.test(id))throw new CheckoutError(400);return "/v1/cart/items/"+id;};
  return {
    register:(body)=>send("/v1/auth/register",{method:"POST",body}),
    buyerAccount:(token)=>send("/v1/buyer/account",{token}),
    saveProfile:(token,body)=>send("/v1/buyer/account/profile",{method:"PUT",token,body}),
    saveAddress:(token,body,id=null)=>{
      if(id!==null&&!UUID.test(id))throw new CheckoutError(400);
      return send("/v1/buyer/account/addresses"+(id?"/"+id:""),{token,body,method:id?"PUT":"POST"});
    },
    deleteAddress:(token,id)=>{
      if(!UUID.test(id))throw new CheckoutError(400);
      return send("/v1/buyer/account/addresses/"+id,{token,method:"DELETE"});
    },
    login:(email,password)=>send("/v1/auth/login",{method:"POST",body:{email,password}}),
    mfa:(challengeToken,code)=>send("/v1/auth/mfa/verify",{method:"POST",body:{challengeToken,code}}),
    logout:(refreshToken)=>send("/v1/auth/logout",{method:"POST",body:{refreshToken}}),
    cart:(token)=>send("/v1/cart",{token}),
    put:(token,id,quantity)=>send(cartPath(id),{method:"PUT",token,body:{quantity}}),
    remove:(token,id)=>send(cartPath(id),{method:"DELETE",token}),
    quote:(token,postalCode)=>send("/v1/checkout/quotes",{method:"POST",token,body:{postalCode}}),
    quoteFromAddress:(token,addressId)=>{
      if(typeof addressId!=="string"||!UUID.test(addressId))throw new CheckoutError(400);
      return send("/v1/checkout/quotes",{method:"POST",token,body:{addressId}});
    },
    select:(token,quoteId,selections)=>{
      if(!UUID.test(quoteId))throw new CheckoutError(400);
      return send("/v1/checkout/quotes/"+quoteId+"/selection",{method:"PUT",token,body:{selections}});
    },
    order:(token,quoteId)=>{
      if(!UUID.test(quoteId))throw new CheckoutError(400);
      return send("/v1/checkout/staging-orders",{method:"POST",token,body:{quoteId,idempotencyKey:quoteId}});
    },
    orderStatus:(token,id)=>{
      if(!UUID.test(id))throw new CheckoutError(400);
      return send("/v1/checkout/staging-orders/"+id,{token});
    },
    cancelOrder:(token,id)=>{
      if(!UUID.test(id))throw new CheckoutError(400);
      return send("/v1/checkout/staging-orders/"+id,{method:"DELETE",token});
    },
  };
}
