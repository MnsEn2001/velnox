# แผนลงมือ Velnox: เว็บสามฝั่งและ Flutter

| ส่วน | โค้ด | โฮสต์เป้าหมาย | ใช้งานชุดข้อมูล |
|---|---|---|---|
| VelShop | apps/storefront-web | Cloudflare Workers | API /v1 |
| VelSeller | apps/seller-web | Cloudflare Workers | API /v1 |
| VelCenter | apps/admin-web | Cloudflare Workers + ด่าน Access ก่อนเปิดหลังบ้าน | API /v1 |
| Velnox Android/iOS | apps/mobile | APK ทดสอบ / TestFlight | API /v1 |

ทุกฝั่งเรียก API กลางผ่าน Cloudflare ไม่รับ DATABASE_URL ในเบราว์เซอร์หรือ APK Gateway ต่อไปยัง NestJS origin ภายใน เตรียมพิสูจน์การรัน origin บน Cloudflare Containers ก่อนเลือกแผนหรือสร้างทรัพยากรเสียเงิน ไม่สลับไปผู้ให้บริการอื่นเอง Neon PostgreSQL เป็นข้อมูลหลักแยกสภาพแวดล้อม; R2 เก็บ media เมื่อมีงานอัปโหลด; Stripe เฉพาะ Sandbox จนกว่าจะได้รับอนุมัติแยก

## ลำดับและเกณฑ์รับงาน
1. **Foundation**: ใช้ธีม v2.0 ทำหน้าตั้งต้นทั้งสามเว็บพร้อมตรวจ API จริง สร้างแอปทั้งสองแพลตฟอร์ม ใช้ lockfile และ CI แยก DB ทดสอบ ต้องทดสอบ build และ startup ไม่ใช่ syntax อย่างเดียว
2. **Identity และร้าน**: สมัคร/ล็อกอิน/กู้บัญชี/MFA ตาม ADR เดิม Seller ส่งคำขออนุมัติและ VelCenter อนุมัติพร้อมเหตุผล ร้าน A มองไม่เห็นข้อมูลร้าน B ต้องตรวจผ่าน API และทดสอบ flow บน UI ทั้งสองฝั่ง
3. **ซื้อสินค้าชิ้นแรกครบวงจร**: Seller ลงสินค้าพร้อม variant/สต็อก → ผู้ซื้อเห็นบนเว็บและแอปจากข้อมูลเดียว → ใส่ตะกร้า → คำนวณราคา/ส่งของฝั่งเซิร์ฟเวอร์ → จ่ายใน Stripe Sandbox → ทั้งสามฝ่ายเห็นออเดอร์ตามสิทธิ์ ต้องทดสอบ stock race, webhook ซ้ำ และ idempotency ก่อนนับว่าจบ
4. **งานหลังซื้อและบริษัท**: ยกเลิก/คืนสินค้า/คืนเงิน บัญชีตรวจสอบย้อนหลัง แดชบอร์ดบริษัทและสิทธิ์ย่อย ทดสอบ reconcile, audit และการกู้ข้อมูล เฟส Social/Creator/Live/AI ในแผนเดิมตามมาหลังระบบซื้อขายผ่าน
5. **ส่งทดสอบ**: staging แยกและข้อมูลจำลอง, smoke จากเว็บและอุปกรณ์จริง Android APK ชี้ staging, macOS runner/Xcode สำหรับ iOS, signed build ส่ง TestFlight ผ่านทีมเจ้าของ งาน CI ของ simulator ไม่ใช่ไฟล์ติดตั้ง iPhone
6. **เปิดจริง**: ผ่าน release gates ในเอกสารเดิมและต้องมีอนุมัติแยก ไม่มี workflow เปิด production หรือรับเงินจริงจากแพตช์นี้

รอบ Foundation เว็บเป็นหน้าเริ่มต้นและตรวจ readiness จริง ไม่อ้างว่า catalog, auth UI, checkout หรือหลังบ้านใช้งานแล้ว Neon เชื่อมต่อได้เมื่อระบุองค์กร พบ branch production เท่านั้น; ใช้ฐานข้อมูล PostgreSQL ทดสอบแยก ไม่สร้างฐานข้อมูลหรือใช้ production secrets จาก MCP โดยอัตโนมัติ
