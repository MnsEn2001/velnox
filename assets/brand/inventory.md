# Velnox brand asset inventory

Source of truth: `velnox-logo-pack/` (เจ้าของส่งให้เป็นโฟลเดอร์ ไม่ใช่ `.zip`)
ใช้ไฟล์จากโฟลเดอร์นี้เท่านั้น; ห้ามสร้าง แก้ไข หรือเปลี่ยนสีโลโก้เอง

## สถานะ
- [x] ได้รับแพ็กโลโก้จากเจ้าของแล้วที่ `velnox-logo-pack/` และตรวจรายชื่อไฟล์แล้ว
- [x] อ่าน `velnox-logo-pack/README.md` และ `velnox-logo-pack/guidelines/brand-guidelines.md`
- [ ] คำนวณ SHA256 ของทุกไฟล์ในแพ็ก — สภาพแวดล้อมนี้ไม่มี shell/hash tool; ขณะนี้มีเฉพาะ SHA256 ของไฟล์ที่ย้ายเข้าแอป (จาก tool ที่ยืนยันการย้าย)
- หมายเหตุ: ไม่มีการ extract archive และไม่ได้สแกน malware (ไม่มีเครื่องมือ); ไฟล์ในโฟลเดอร์เป็น SVG/PNG/ICO/MD/HTML/JSON ตามที่แพ็กแจ้ง
- wordmark ในแพ็กวาดเป็น path ไม่ใช่ฟอนต์ (ตาม brand guidelines) จึงไม่มีประเด็น font license

## สิ่งที่อยู่ในแพ็ก
| โฟลเดอร์ | เนื้อหา |
|---|---|
| `svg/mark/` | V mark เดี่ยว 4 สี: slate, white, emerald, silver |
| `svg/wordmark/` | คำว่า VELNOX 4 แบบ: slate, white, emerald, emerald-dark |
| `svg/lockup-stacked/` | mark เหนือชื่อ 6 colorways |
| `svg/lockup-horizontal/` | mark ซ้าย ชื่อขวา 6 colorways |
| `svg/app-icons/` | app icon 4 แบบ: dark, emerald, light, maskable |
| `png/` | PNG พื้นหลังโปร่งใสของทุกกลุ่ม + app icons 1024 px |
| `favicon/` | favicon.ico, favicon.svg, apple-touch-icon.png, icon-192/512, icon-maskable-512, site.webmanifest, head-snippet.html |
| `social/` | og-image 1200x630, banner 1500x500, avatar 1080, wallpaper 1920x1080 (PNG + SVG) |
| `guidelines/` | brand-guidelines.md และ brand sheet |

## สีจาก brand guidelines
| Role | Name | Hex | Token ในแอป |
|---|---|---|---|
| Primary dark | Slate 900 | `#0F172A` | `VelnoxTokens.ink` |
| Dark background | Night | `#0B1220` | `VelnoxTokens.night` |
| Brand accent | Emerald | `#10B981` | `VelnoxTokens.emerald` |
| Text-safe green on light | Emerald dark | `#047857` | `VelnoxTokens.emeraldDark` |
| พื้นหลังสว่าง | White | `#FFFFFF` | `VelnoxTokens.paper` |

Silver gradient (`#F6F8FA` → `#BCC4CC` → `#EEF1F3` → `#8E98A2` → `#D9DEE2`) ใช้เฉพาะพื้นหลังมืด ยังไม่ได้ใช้ใน UI ตอนนี้

## การ map asset
| งาน | ไฟล์จากแพ็ก | สถานะ |
|---|---|---|
| หน้าแรกแอป (พื้นสว่าง) | `png/lockup-horizontal/velnox-horizontal-light-1200.png` → ย้ายไป `apps/mobile/assets/brand/velnox-horizontal-light-1200.png` (SHA256 `7f71ccb052e586a38ec4bd716407f1a1aa768c34d38fec9ac7730358c873f133`) | ใช้งานในแอปแล้ว; ไฟล์ SVG master และ PNG 2400 px ยังอยู่ในแพ็ก |
| มาสเตอร์โลโก้แนวนอน light | `svg/lockup-horizontal/velnox-horizontal-light.svg` | เก็บในแพ็ก |
| โลโก้แนวนอนพื้นมืด | `svg/lockup-horizontal/velnox-horizontal-dark.svg` (`png/.../velnox-horizontal-dark-1200.png`) | ยังไม่ใช้ (แอปยังไม่มี dark theme) |
| wordmark เดี่ยว | `svg/wordmark/velnox-wordmark-emerald-dark.svg` (พื้นสว่าง), `velnox-wordmark-emerald.svg` (พื้นมืด) | ยังไม่ใช้ |
| symbol | `svg/mark/velnox-mark-slate.svg` (พื้นสว่าง), `velnox-mark-emerald.svg`/silver (พื้นมืด) | ยังไม่ใช้ |
| monochrome | `svg/lockup-horizontal/velnox-horizontal-mono.svg`, `svg/lockup-stacked/velnox-stacked-mono.svg` | ยังไม่ใช้ |
| Android adaptive icons | `png/app-icons/velnox-app-icon-maskable-1024.png`, `svg/app-icons/velnox-app-icon-maskable.svg` | ยังไม่ตั้งค่า — ยังไม่มีโฟลเดอร์ android (workflow รัน `flutter create` ตอน CI) |
| iOS AppIcon | `png/app-icons/velnox-app-icon-light-1024.png` (หรือ dark/emerald) | ยังไม่ตั้งค่า — ยังไม่มีโฟลเดอร์ ios |
| favicon / PWA 192-512 / maskable | `favicon/` ทั้งโฟลเดอร์ + `favicon/head-snippet.html` | ยังไม่ติดตั้ง — web apps ยังเป็น scaffold (มีแค่ README) |
| splash screen | ยังไม่มีไฟล์เฉพาะในแพ็ก; ใช้ `svg/mark/` หรือ `svg/lockup-stacked/` เมื่อทำ | ยังไม่ตั้งค่า |
| social preview | `social/og-image-1200x630.png` | ยังไม่ใช้ |
| email / invoice logo | `svg/lockup-horizontal/velnox-horizontal-light.svg` | ยังไม่มีโมดูลอีเมล/ใบแจ้งหนี้ |

## สถานะการใช้งานในโค้ด
- `apps/mobile/pubspec.yaml`: ประกาศ asset `assets/brand/velnox-horizontal-light-1200.png`
- `apps/mobile/lib/src/theme/tokens.dart`: ใช้สีจาก brand guidelines
- `apps/mobile/lib/src/features/home/home_screen.dart`: แสดง `Image.asset` โลโก้แนวนอน light แทนข้อความ "Velnox"
- `apps/mobile/test/widget_test.dart`: ตรวจว่าใช้ asset path จากแพ็ก
- web apps ทั้งหมดยังไม่มีโค้ด — ยังไม่ได้ติดตั้ง favicon/social
