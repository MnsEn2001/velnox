"use client";

import { useEffect, useState } from "react";
import "./theme.css";

const copy = {
  th: { shop: ["VelShop","หน้าร้านสำหรับผู้ซื้อ","เลือกสินค้าและติดตามคำสั่งซื้อ"], seller: ["VelSeller","พื้นที่ผู้ขาย","จัดการร้านค้า สินค้า และคำสั่งซื้อ"], admin: ["VelCenter","หลังบ้านบริษัท","จัดการการอนุมัติร้านค้าและงานปฏิบัติการ"], label: "ภาษา", preview: "รุ่นเตรียมระบบ", desc: "หน้านี้ใช้ตรวจการเชื่อมต่อกับ API ร่วม ยังไม่เปิดบัญชีผู้ใช้ การสั่งซื้อ หรือเครื่องมือหลังบ้าน", api: "สถานะ API และฐานข้อมูล", wait: "กำลังตรวจ", ready: "เชื่อมต่อแล้ว", failed: "ยังเชื่อมต่อไม่ได้", unconfigured: "ยังไม่ได้ตั้งค่า API", retry: "ตรวจอีกครั้ง" },
  en: { shop: ["VelShop","Marketplace","Browse products and track orders"], seller: ["VelSeller","Seller workspace","Manage your store, products and orders"], admin: ["VelCenter","Company console","Review merchants and manage operations"], label: "Language", preview: "Foundation preview", desc: "This page checks the shared API connection. Accounts, checkout and operational tools are not enabled here yet.", api: "API and database", wait: "Checking", ready: "Connected", failed: "Unavailable", unconfigured: "API not configured", retry: "Check again" },
  my: { shop: ["VelShop","ဈေးဝယ်ရန်","ကုန်ပစ္စည်းများကြည့်ရန်နှင့် အမှာစာများစစ်ဆေးရန်"], seller: ["VelSeller","ရောင်းချသူစနစ်","ဆိုင်၊ ကုန်ပစ္စည်းနှင့် အမှာစာများကို စီမံရန်"], admin: ["VelCenter","ကုမ္ပဏီစီမံရေး","ဆိုင်များကို စစ်ဆေးပြီး လုပ်ငန်းများကို စီမံရန်"], label: "ဘာသာစကား", preview: "စမ်းသပ်ဗားရှင်း", desc: "ဤစာမျက်နှာသည် API ချိတ်ဆက်မှုကို စစ်ဆေးပါသည်။ အကောင့်၊ ငွေပေးချေမှုနှင့် စီမံရေးစနစ်များ မဖွင့်ရသေးပါ။", api: "API နှင့် ဒေတာဘေ့စ်", wait: "စစ်ဆေးနေသည်", ready: "ချိတ်ဆက်ပြီး", failed: "ချိတ်ဆက်၍ မရပါ", unconfigured: "API မသတ်မှတ်ရသေးပါ", retry: "ထပ်စစ်ရန်" },
};

export default function Portal({ surface, apiOrigin }) {
  const [locale, setLocale] = useState("th");
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState(apiOrigin ? "wait" : "unconfigured");
  const t = copy[locale];
  const [name, title, subtitle] = t[surface];

  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  useEffect(() => {
    if (!apiOrigin) return;
    const controller = new AbortController();
    let disposed = false;
    const timeout = setTimeout(() => controller.abort(), 6000);
    async function check() {
      try {
        const url = new URL("/v1/health/ready", apiOrigin);
        if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) throw new Error("invalid API URL");
        const res = await fetch(url, { signal: controller.signal, cache: "no-store", credentials: "omit", redirect: "error", headers: { Accept: "application/json" } });
        if (!res.ok) throw new Error("API unavailable");
        const result = await res.json();
        if (!disposed) setState(result.status === "ok" && result.service === "velnox-api" && result.db === "up" ? "ready" : "failed");
      } catch {
        if (!disposed) setState("failed");
      } finally {
        clearTimeout(timeout);
      }
    }
    void check();
    return () => { disposed = true; controller.abort(); clearTimeout(timeout); };
  }, [apiOrigin, attempt]);

  return <div className="portal">
    <header><div className="header-inner">
      <div className="brand"><img src="/velnox.svg" width="126" height="31" alt="Velnox" /><span>{name}</span></div>
      <label>{t.label}<select value={locale} onChange={e => setLocale(e.target.value)}><option value="th">ไทย</option><option value="en">English</option><option value="my">မြန်မာ</option></select></label>
    </div></header>
    <main>
      <section className="intro"><p className="tag">{t.preview}</p><h1>{title}</h1><p className="subtitle">{subtitle}</p><p>{t.desc}</p></section>
      <section className="check"><div><h2>{t.api}</h2><p className={"status " + state} role="status">{t[state]}</p></div>
      {apiOrigin && <button type="button" disabled={state === "wait"} onClick={() => { setState("wait"); setAttempt(n => n + 1); }}>{t.retry}</button>}</section>
    </main>
  </div>;
}
