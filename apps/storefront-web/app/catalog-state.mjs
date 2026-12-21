export const DEFAULT_CATALOG=Object.freeze({query:"",category:"",priceBand:"",stockOnly:false,priceSort:"featured"});
const categories=new Set(["fashion","tech","home","beauty"]);
const bands=new Set(["under200","200-500","500-1000","1000plus"]);
const sorts=new Set(["low","high"]);
const idPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const keys=["q","category","price","stock","sort"];

export function validCatalogId(value){
  return typeof value==="string"&&idPattern.test(value);
}
export function cleanCatalog(value={}){
  return {
    query:typeof value.query==="string"?value.query.replace(/[\x00-\x1f\x7f]/g,"").slice(0,80):"",
    category:categories.has(value.category)?value.category:"",
    priceBand:bands.has(value.priceBand)?value.priceBand:"",
    stockOnly:value.stockOnly===true,
    priceSort:sorts.has(value.priceSort)?value.priceSort:"featured",
  };
}
export function catalogFromUrl(href){
  const p=new URL(href).searchParams;
  const one=key=>{const values=p.getAll(key);return values.length===1?values[0]:null;};
  return cleanCatalog({query:one("q"),category:one("category"),priceBand:one("price"),stockOnly:one("stock")==="1",priceSort:one("sort")});
}
export function catalogUrl(href,value){
  const next=new URL(href);
  for(const key of keys)next.searchParams.delete(key);
  const clean=cleanCatalog(value);
  if(clean.query)next.searchParams.set("q",clean.query);
  if(clean.category)next.searchParams.set("category",clean.category);
  if(clean.priceBand)next.searchParams.set("price",clean.priceBand);
  if(clean.stockOnly)next.searchParams.set("stock","1");
  if(clean.priceSort!=="featured")next.searchParams.set("sort",clean.priceSort);
  return next;
}
export function parseCatalogPage(data){
  if(!Array.isArray(data?.items))throw new TypeError("Invalid catalog data");
  return {items:mergeCatalogItems([],data.items),nextCursor:validCatalogId(data.nextCursor)?data.nextCursor:null};
}
export function mergeCatalogItems(previous,more){
  const rows=new Map(previous.map(item=>[item.id,item]));
  for(const x of more){
    if(validCatalogId(x?.id)&&typeof x.title==="string"&&Number.isSafeInteger(x.priceSatang)&&x.priceSatang>=0&&!rows.has(x.id))rows.set(x.id,x);
  }
  return [...rows.values()];
}
