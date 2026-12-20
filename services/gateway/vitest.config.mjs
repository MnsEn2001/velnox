import { defineConfig } from "vitest/config";

// ทดสอบเฉพาะ pure helper ที่ไม่ต้องมี runtime ของ Cloudflare (workerd)
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
