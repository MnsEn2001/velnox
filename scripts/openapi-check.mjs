#!/usr/bin/env node
// ตรวจว่า contracts/openapi.yaml อ่านได้ มี operationId ไม่ซ้ำ และทุก path ขึ้นต้นด้วย /v1
// หมายเหตุ: ไม่มี dependency ตัวแยก YAML จึงตรวจแบบ line-based ที่เข้มกับโครงสร้างที่ repo ใช้
import { readFile } from "node:fs/promises";

const file = new URL("../contracts/openapi.yaml", import.meta.url);
const text = await readFile(file, "utf8");
const lines = text.split(/\r?\n/);

const errors = [];
const opIds = new Map();
let currentPath = null;

if (!/^openapi:\s*3\./.test(lines[0] ?? "")) {
  errors.push("openapi version header missing");
}

for (const [i, line] of lines.entries()) {
  const pathMatch = /^  (\/[^\s:]+):\s*$/.exec(line);
  if (pathMatch) {
    currentPath = pathMatch[1];
    if (!currentPath.startsWith("/v1/")) errors.push(`line ${i + 1}: path ${currentPath} must start with /v1/`);
    continue;
  }
  const opMatch = /^\s+operationId:\s*(\S+)\s*$/.exec(line);
  if (opMatch) {
    const id = opMatch[1];
    if (opIds.has(id)) errors.push(`line ${i + 1}: duplicate operationId ${id} (first at line ${opIds.get(id)})`);
    opIds.set(id, i + 1);
    if (!currentPath) errors.push(`line ${i + 1}: operationId ${id} outside of a path`);
  }
}

if (opIds.size === 0) errors.push("no operationId found");

console.log(JSON.stringify({ operations: opIds.size, errors }, null, 2));
process.exit(errors.length ? 1 : 0);
