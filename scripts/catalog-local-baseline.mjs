// Disposable loopback only. Never call this script against staging/production.
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";
const requirePg=createRequire(new URL("../services/api/package.json",import.meta.url));
const { Pool }=requirePg("pg");
const uri=process.env.VELNOX_BENCH_DATABASE_URL;
const dest=uri?new URL(uri):null;
if(process.env.VELNOX_BENCH_DISPOSABLE!=="1"||!dest||
  !["127.0.0.1","localhost","[::1]"].includes(dest.hostname)||
  dest.pathname!=="/velnox_benchmark"||!["postgres:","postgresql:"].includes(dest.protocol)){
  throw new Error("Use explicit disposable local velnox_benchmark DB");
}
const fixtureRows=Number(process.env.VELNOX_BENCH_ROWS??"10000");
if(!Number.isSafeInteger(fixtureRows)||fixtureRows<1||fixtureRows>100000) throw new Error("Benchmark fixture limit: 100000");
const pool=new Pool({connectionString:uri,max:4});
const client=await pool.connect();
const pin="11111111-1111-4111-8111-111111000001";
const shop="11111111-1111-4111-8111-111111000002";
try{
 await client.query("BEGIN");
 const existing=await client.query("select count(*)::int as n from public.products");
 if(existing.rows[0].n) throw new Error("Refusing to seed a non-empty benchmark database");
 await client.query("insert into public.users(id,email,display_name,status) values ($1,'velnox-perf@qa.invalid','Benchmark only','suspended')",[pin]);
 await client.query("insert into public.stores(id,owner_id,name,status) values($1,$2,'Benchmark','approved')",[shop,pin]);
 await client.query(`insert into public.products(id,store_id,title,status,description,category)
  select ('22222222-2222-4222-8222-'||lpad(i::text,12,'0'))::uuid,$1,
         case when i%7=0 then 'กระเป๋าทดลอง ' else 'สินค้า ' end||i,
         'published','Synthetic catalog benchmark',case when i%2=0 then 'fashion' else 'home' end
  from generate_series(1,$2::int) as i`,[shop,fixtureRows]);
 await client.query(`insert into public.variants(id,product_id,sku,price_satang,stock,reserved)
  select ('33333333-3333-4333-8333-'||lpad(i::text,12,'0'))::uuid,
    ('22222222-2222-4222-8222-'||lpad(i::text,12,'0'))::uuid,
    'BENCH'||i, 14900+i%7*100, 20, 1 from generate_series(1,$1::int) as i`,[fixtureRows]);
 await client.query("COMMIT");
 await client.query("ANALYZE public.products; ANALYZE public.variants; ANALYZE public.stores");
 const sql=`select id,title,price_satang,available from public.velnox_public_catalog
 where ($1::text is null or strpos(lower(title),lower($1))>0) and ($2::text is null or category=$2)
 order by id limit 24`;
 const cases=[["home",null,null],["thai","กระเป๋า",null],["category",null,"fashion"],["negative","ไม่พบ-qa",null]];
 const median=(a,p)=>a[Math.ceil(a.length*p)-1];
 for(const [name,search,category] of cases){
  const samples=[];let count=0;
  for(let batch=0;batch<8;batch++){
    await Promise.all(Array.from({length:3},async()=>{
      const t=performance.now();
      const r=await pool.query(sql,[search,category]);
      count=r.rowCount;
      samples.push(performance.now()-t);
    }));
  }
  samples.sort((a,b)=>a-b);
  console.log(JSON.stringify({benchmark:name,fixtureRows,requests:samples.length,parallel:3,rows:count,p50Millis:+median(samples,0.5).toFixed(1),p95Millis:+median(samples,0.95).toFixed(1),scope:"local SQL only; not HTTP, WAN, Workers, mobile, or launch capacity"}));
 }
}catch(e){await client.query("ROLLBACK").catch(()=>{});throw e;}
finally{client.release();await pool.end();}
