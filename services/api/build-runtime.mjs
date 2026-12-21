// tsc emits the shared domain library in this same build, including .js imports.
import { mkdir, writeFile } from "node:fs/promises";
const path = new URL("./dist/node_modules/@velnox/business-core/", import.meta.url);
await mkdir(path, { recursive: true });
await writeFile(new URL("package.json", path), JSON.stringify({
  type: "module",
  main: "../../../packages/business-core/src/index.js",
}));
