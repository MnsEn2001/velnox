# ฐานพัฒนา Velnox เดิม
- ต้นทางเว็บ: velnox-marketplace-main (1).zip โครงสร้างเดิมที่รูท, VelShop, VelSeller, VelCenter, เว็บบริษัท, backend, Worker และ migration เดิม
- ต้นทางแอป: velnox-mobile-main (1).zip ที่ apps/velnox-android เป็น Android Kotlin/Jetpack Compose ไม่ใช่ Flutter และไม่มีโปรเจกต์ iOS ในต้นฉบับ
- เก็บไฟล์ตัวอย่างและชุดทดสอบโดยใช้ค่า fixture แยก ไม่พกข้อมูลล็อกอินเดิม ประวัติผู้ช่วย และค่าผู้ให้บริการเดิมไปด้วย
- เวิร์กโฟลว์เก่าเก็บใต้ Docs-Main/legacy-ci-disabled เพื่ออ้างอิงเท่านั้น ไม่เปิด CI/CD หรือย้ายฐานข้อมูลด้วยการอัปโหลดนี้
- ก่อนเชื่อม Cloudflare ให้ทดสอบเว็บทั้งสามและ backend กับฐานแยก ตรวจ schema เดิมเทียบกับ staging ปัจจุบันก่อนรัน migration ใด ๆ
- ก่อนอัปเดต APK ต้องตรวจว่า apk เดิมมี applicationId และลายเซ็นตรงกัน; ห้ามใช้คีย์ของโปรเจกต์อื่น

## ผลตรวจรอบนำกลับ
- ติดตั้ง dependencies จาก bun.lock แบบ frozen และผ่าน typecheck:all ของเว็บ แพ็กเกจ และ Worker
- Migration tests ผ่าน 10/11; ไฟล์ schema ฝั่งฐานข้อมูลและ Worker ไม่ตรงกันในชุดบทบาทผู้ใช้ ต้องตัดสิน schema ที่ถูกต้องและทดสอบกับฐานแยกก่อนย้ายจริง ไม่แก้ migration เก่าโดยเดา
- ZIP Android ไม่มาพร้อม Gradle Wrapper JAR/properties; ใช้ Gradle ตามโปรเจกต์และ Android SDK ตาม compileSdk เมื่อตั้งค่าบิวด์ใหม่ เวิร์กโฟลว์เก่าด้านบนยังไม่ทำงาน
- เก็บ Velnox เวอร์ชันปัจจุบันและ Cloudflare ไว้ตามเดิม งานนี้ยังไม่สลับ branch ที่เสิร์ฟเว็บจริง
