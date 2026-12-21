# VelShop: ดีไซน์จากต้นฉบับที่ผู้ใช้ส่งให้

อ้างอิงไฟล์ `velnox-marketplace-main (1).zip` โดยตรง: `ShopHeader`, `ShopHome`, `ShopProducts`, `ShopProfile`, `AnnouncementCarousel`, `TopBanner`, `CategoryStrip`, `HorizontalRail`, `ProductCard` และ token ใน `packages/shared/src/index.css` ต้นฉบับเป็น React/Vite; ย้ายหน้าตามายัง Next.js เดิมเท่านั้น ไม่ย้าย OAuth, cookie, tracking, เงื่อนไขราคา หรือ backend เก่ามาทับ

- แถบแบรนด์เขียวและตรา Velnox สีขาว, ค้นหาในแถวเดียวบนมือถือ, แถบหลักด้านล่าง
- หน้าแรกมีประกาศแบบสลับเอง, แบนเนอร์พาไป VelSeller, แถบหมวดหมู่, แถวสินค้าแนะนำแบบเลื่อนข้าง และกริดสินค้าจริง
- หน้าตลาดมีตัวกรองช่วงราคา/สต็อกจากรายการที่โหลดอยู่ จัดเรียงสินค้าตามราคา และค้นหา/กรองหมวดกับ API; การ์ดมีภาพสี่เหลี่ยม ราคาแดง และปุ่มรายการโปรด
- ไม่สร้างคะแนน ยอดขาย โปรโมชัน หรือข้อมูลแชตปลอม แยกสถานะทดสอบจากสินค้าใน Neon/R2; แถบข้อความยังคงแทนงานที่ยังไม่เปิด ไม่เพิ่มแท็บคำสั่งซื้อที่ใช้งานไม่ได้
- ทดสอบผ่าน `scripts/shop-next-live-browser-qa.cjs` กับ Worker เดิม; `VELNOX_QA_LIVE_PAGES=1` ตรวจโดเมน Pages ที่เผยแพร่จริง
