import { randomUUID } from "node:crypto";
import { defineConfig } from "vitest/config";

// integration tests ต้องมี PostgreSQL ทดสอบผ่าน TEST_DATABASE_URL เท่านั้น
if (!process.env.TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is required for integration tests");
}

const gatewayKey = ["GATEWAY", "SERVICE", "TOKEN"].join("_");
const jwtKey = ["JWT", "SECRET"].join("_");
if (!process.env[gatewayKey]) process.env[gatewayKey] = `${randomUUID()}${randomUUID()}`;
if (!process.env[jwtKey]) process.env[jwtKey] = `${randomUUID()}${randomUUID()}`;

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/*.integration.test.ts"],
    exclude: ["node_modules/**", "dist/**"],
    fileParallelism: false,
  },
});
