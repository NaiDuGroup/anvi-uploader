/**
 * Copies 7-Zip compiled to WASM (`node_modules/7z-wasm`) into
 * `public/vendor/7z/`, where the order wizard loads it at runtime when a
 * .7z «Пакет файлов» is picked (it is never bundled). Run after upgrading
 * the package; a unit test checks the copies match.
 */
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const from = path.join(root, "node_modules", "7z-wasm");
const to = path.join(root, "public", "vendor", "7z");
mkdirSync(to, { recursive: true });
for (const f of ["7zz.es6.js", "7zz.wasm", "License.txt", "unRarLicense.txt"]) {
  copyFileSync(path.join(from, f), path.join(to, f));
}
console.log(`7z-wasm copied to ${path.relative(root, to)}`);
