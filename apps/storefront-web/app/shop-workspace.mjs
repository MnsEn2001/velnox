const SCREENS = new Set(["market", "categories", "messages", "cart", "profile", "orders", "saved", "settings"]);
const ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const KEY = "velshop:workspace:v1";
export const EMPTY_WORKSPACE = { cart: [], saved: [], activity: [], compact: false };

export function screenFromUrl(href) {
  const value = new URL(href).searchParams.get("tab");
  return SCREENS.has(value) ? value : "home";
}

export function screenUrl(href, page) {
  const next = new URL(href);
  next.searchParams.delete("product");
  if (SCREENS.has(page)) next.searchParams.set("tab", page);
  else next.searchParams.delete("tab");
  next.hash = "";
  return next;
}

export function cleanWorkspace(value) {
  const bounded = (list, n) => Array.isArray(list) ? list.slice(0, n) : [];
  const product = (x) => x && ID.test(x.id) && typeof x.id === "string" &&
    typeof x.title === "string" && x.title.length > 0 && x.title.length <= 200;
  const saved = [...new Map(bounded(value?.saved, 24).filter(product).map(x => [x.id, {
    id:x.id, title:x.title,
  }])).values()];
  const cart = [...new Map(bounded(value?.cart, 24).filter(x => product(x) &&
    typeof x.variantId === "string" && ID.test(x.variantId) &&
    Number.isSafeInteger(x.priceSatang) && x.priceSatang >= 0 && x.priceSatang <= 1_000_000_000 &&
    Number.isInteger(x.qty) && x.qty >= 1 && x.qty <= 99).map(x => [x.variantId, {
    id: x.id, title: x.title, variantId: x.variantId,
    sku: typeof x.sku === "string" ? x.sku.slice(0, 80) : "",
    priceSatang: x.priceSatang, qty: x.qty,
    ...(typeof x.storeId === "string" && ID.test(x.storeId) ? {
      storeId:x.storeId, storeName:typeof x.storeName==="string"?x.storeName.slice(0,160):"",
    } : {}),
    ...(typeof x.imageUrl === "string" && x.imageUrl.length <= 1200 ? {imageUrl:x.imageUrl} : {}),
  }])).values()];
  const activity = bounded(value?.activity, 20).filter(x => product(x) &&
    ["cart", "saved"].includes(x.kind) && Number.isSafeInteger(x.at) && x.at > 0 &&
    x.at <= Date.now() + 60000).map(({id,title,kind,at}) => ({id,title,kind,at}));
  return {cart, saved, activity, compact: value?.compact === true};
}

export function readWorkspace(storage) {
  try { return cleanWorkspace(JSON.parse(storage.getItem(KEY) ?? "null")); }
  catch { return cleanWorkspace(null); }
}

export function writeWorkspace(storage, value) {
  try { storage.setItem(KEY, JSON.stringify(cleanWorkspace(value))); return true; }
  catch { return false; }
}
