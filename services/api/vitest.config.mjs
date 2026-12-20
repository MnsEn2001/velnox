import { defineConfig } from "vitest/config";

// unit tests ของ API (pure logic: JWT, session policy, validation) — ไม่ต้องมี PostgreSQL
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    exclude: ["src/**/*.integration.test.ts", "node_modules/**", "dist/**"],
  },
});
