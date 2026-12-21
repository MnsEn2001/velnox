const PRODUCT_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function productFromURL(url) {
  const values = new URL(url).searchParams.getAll("product");
  if (!values.length) return null;
  return values.length === 1 && PRODUCT_ID.test(values[0])
    ? { id: values[0].toLowerCase() }
    : { invalid: true };
}

export function productURL(url, id) {
  const next = new URL(url);
  if (id === null) next.searchParams.delete("product");
  else {
    if (typeof id !== "string" || !PRODUCT_ID.test(id)) throw new TypeError("Invalid product ID");
    next.searchParams.set("product", id.toLowerCase());
  }
  return next.toString();
}

export function shareProductURL(url, id) {
  const next = new URL(url);
  next.search = "";
  next.hash = "";
  return productURL(next, id);
}
