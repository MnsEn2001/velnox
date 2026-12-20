# GitHub Actions workflows (staging source)

โฟลเดอร์ `.github` เป็น protected dot path ที่เครื่องมือใน workspace นี้เขียนไม่ได้
therefore workflow ทั้งหมดถูกเก็บไว้ที่ `infrastructure/github/workflows/` และต้องให้เจ้าของคัดลอกเข้า `.github/workflows/` ก่อนเปิดใช้

## วิธีเปิดใช้
1. คัดลอกไฟล์ทั้งหมดใน `infrastructure/github/workflows/` ไปไว้ที่ `.github/workflows/` (ชื่อไฟล์เดียวกัน)
2. สร้าง `pnpm-lock.yaml` ด้วย `pnpm install` แล้ว commit
3. Pin ทุก `uses:` เป็น commit SHA (ตอนนี้ใช้ major tag เช่น `actions/checkout@v4` เพื่อให้อ่านง่าย)
4. สร้าง GitHub Environments: `staging` (ไม่ต้องมี reviewer) และ `production` (ต้องมี required reviewers = เจ้าของ)
5. ตั้ง Secrets/Variables ตามตารางด้านล่าง แล้วจึงรัน workflow แบบ manual

## รายการ workflow
| ไฟล์ | Trigger | หมายเหตุ |
|---|---|---|
| pr-check.yml | pull_request, workflow_dispatch | typecheck, unit tests, openapi contract, migrate:status, flutter analyze/test |
| security-test.yml | pull_request, push main, workflow_dispatch | gitleaks, pnpm audit (high+), ตรวจ YAML ของ workflow |
| android-build.yml | workflow_dispatch, tag v* | debug APK; release APK/AAB ต้องมี signing secrets + environment production |
| ios-build.yml | workflow_dispatch, tag v* | simulator build; signed IPA + TestFlight ต้องมี secrets + environment production |
| web-deploy.yml | workflow_dispatch | Cloudflare Pages; ข้ามถ้ายังไม่มี `apps/*-web` |
| workers-deploy.yml | push main (services/gateway), workflow_dispatch | deploy gateway Worker ไป staging + smoke test |
| container-deploy.yml | workflow_dispatch | build/push API image; deploy ต่อเมื่อมี config runtime หลัง G0 POC |
| database-migrate.yml | workflow_dispatch | backup ด้วย pg_dump ก่อน migrate ผ่าน direct URL; production ต้องอนุมัติ |
| production-release.yml | workflow_dispatch + input `APPROVE-PRODUCTION` | preflight checks แล้ว deploy เฉพาะผ่าน environment production |

## Secrets ที่ต้องตั้ง (ห้าม commit ลง repo)
- `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
- `GATEWAY_SERVICE_TOKEN_STAGING`, `GATEWAY_SERVICE_TOKEN_PRODUCTION` (ชื่อ production secret ตั้งแยกตาม environment)
- `DATABASE_URL_DIRECT` (Neon direct endpoint เท่านั้น — ห้ามใช้ pooled)
- `DATABASE_URL_POOLED` (สำหรับ runtime ของ API — ตั้งใน container/runtime secret ไม่ใช่ใน repo)
- `JWT_SECRET` (อย่างน้อย 32 ตัวอักษร, แยกต่อ environment)
- `MFA_ENCRYPTION_KEY` (อย่างน้อย 32 ตัวอักษร, ใช้เข้ารหัส secret TOTP; production บังคับให้ตั้ง — ถ้าไม่ตั้ง staging จะ derive จาก `JWT_SECRET`)
- Android: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`
- iOS: `IOS_DIST_CERT_P12_BASE64`, `IOS_DIST_CERT_PASSWORD`, `IOS_PROVISIONING_PROFILE_BASE64`, `ASC_API_KEY_ID`, `ASC_API_ISSUER_ID`, `ASC_API_KEY_P8`
- Container registry: `CONTAINER_REGISTRY_USERNAME`, `CONTAINER_REGISTRY_PASSWORD`

## Variables ที่ต้องตั้ง
- `STAGING_ORIGIN_URL`, `STAGING_API_BASE_URL`, `PRODUCTION_API_BASE_URL`
- `CONTAINER_REGISTRY`

## ข้อจำกัดที่ยังไม่ได้ตรวจ
- ยังไม่ได้รัน workflow บน GitHub จริง (ต้องมี repo remote, lockfile และ secrets)
- ยังไม่มี `infrastructure/containers/api.Dockerfile` — workflow container-deploy จะข้ามอย่างชัดเจนจนกว่าจะมี
- ยังไม่มี `apps/*-web` — workflow web-deploy จะข้ามอย่างชัดเจนจนกว่าจะมี
