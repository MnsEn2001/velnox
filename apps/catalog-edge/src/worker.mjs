const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const CATEGORY = /^[a-z0-9][a-z0-9-]{0,63}$/;
const columns = 'id,title,description,category,image_url,store_id,store_name,price_satang,available';
const dbName = 'public.velnox_public_catalog';
const byId = 'SELECT '+columns+', variants FROM '+dbName+' WHERE id=$1::uuid';
const list = 'SELECT '+columns+' FROM '+dbName+' WHERE ($1::uuid IS NULL OR id>$1::uuid) AND ($2::text IS NULL OR strpos(lower(title),lower($2::text))>0) AND ($3::text IS NULL OR category=$3::text) ORDER BY id LIMIT $4::int';
const satang = value => {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error('invalid satang');
  return parsed;
};
function imageUrl(value) {
  try { const parsed = new URL(value); return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : null; }
  catch { return null; }
}
const map = x => ({id:x.id,title:x.title,description:x.description,category:x.category,imageUrl:imageUrl(x.image_url),storeId:x.store_id,storeName:x.store_name,priceSatang:satang(x.price_satang),available:x.available===true});
export async function query(env, query, params) {
  const conn = new URL(env.NEON_READONLY_URL);
  if (conn.protocol !== 'postgresql:' || !conn.hostname.endsWith('.neon.tech') || conn.username !== (new Set(['velnox_catalog_next_ro','velnox_catalog_main_ro']).has(env.CATALOG_ROLE) ? env.CATALOG_ROLE : 'velnox_catalog_ro') || conn.pathname !== '/velnox') throw new Error('invalid db target');
  const abort = new AbortController();
  const deadline = setTimeout(() => abort.abort(), 8000);
  const result = await fetch('https://'+conn.hostname+'/sql', {
    method:'POST', redirect:'manual', signal:abort.signal,
    headers:{'Content-Type':'application/json','Neon-Connection-String':env.NEON_READONLY_URL,'Neon-Raw-Text-Output':'true','Neon-Array-Mode':'false'},
    body:JSON.stringify({query,params}),
  }).finally(() => clearTimeout(deadline));
  if(!result.ok)throw new Error('catalog database unavailable');
  const body=await result.json();
  if(!Array.isArray(body.rows))throw new Error('unexpected db result');
  return body.rows.map(row=>({...row,available:row.available===true||row.available==='t'}));
}
export function handler(fetchRows=query) {
  return async (req,env) => {
    const origin=req.headers.get('origin');
    const allow=(env.CATALOG_ORIGINS??'').split(',').map(x=>x.trim()).includes(origin);
    const headers={'cache-control':'no-store','vary':'Origin','x-content-type-options':'nosniff',...(allow?{'access-control-allow-origin':origin}:{})};
    const json=(value,status=200)=>Response.json(value,{status,headers});
    if(req.method==='OPTIONS')return new Response(null,{status:allow?204:403,headers:{...headers,'access-control-allow-methods':'GET, OPTIONS'}});
    if(req.method!=='GET')return json({error:'method_not_allowed'},405);
    const {pathname,searchParams:s}=new URL(req.url);
    try {
      if(pathname==='/health')return json({status:'ok',service:'velnox-catalog-edge'});
      if(pathname==='/v1/catalog/products') {
        const l=s.get('limit')??'20', q=s.get('q')?.trim()||null,cursor=s.get('cursor'),category=s.get('category');
        if(!/^[1-9]\d?$/.test(l)||Number(l)>50||(q&&(q.length>100||q.includes('\0')))||(cursor!==null&&!UUID.test(cursor))||(category!==null&&!CATEGORY.test(category))||['limit','q','cursor','category'].some(k=>s.getAll(k).length>1))return json({error:'bad_filter'},400);
        const size=Number(l);
        const rows=await fetchRows(env,list,[cursor,q,category,size+1]);
        return json({items:rows.slice(0,size).map(map),nextCursor:rows.length>size?rows[size-1].id:null});
      }
      const match=pathname.match(/^\/v1\/catalog\/products\/([^/]+)$/);
      if(match) {
        if(!UUID.test(match[1]))return json({error:'bad_id'},400);
        const [row]=await fetchRows(env,byId,[match[1]]);
        if(!row)return json({error:'not_found'},404);
        const variants=typeof row.variants==='string'?JSON.parse(row.variants):row.variants;
        return json({...map(row),variants:variants.map(x=>({...x,priceSatang:satang(x.priceSatang)}))});
      }
      return json({error:'not_found'},404);
    } catch { return json({error:'catalog_unavailable'},503); }
  };
}
export default {fetch:handler()};
