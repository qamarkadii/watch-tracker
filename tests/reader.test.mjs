// Run from the project folder:  node tests/reader.test.mjs
// Checks site-reader.js against every page saved in tests/fixtures/pages.json.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ctx = vm.createContext({});
vm.runInContext(readFileSync(join(root, "src/reader/site-reader.js"), "utf8"), ctx);
const { readPage } = ctx.WTReader;
const pages = JSON.parse(readFileSync(join(root, "tests/fixtures/pages.json"), "utf8"));

let passed = 0;
for (const p of pages) {
  const got = readPage(p.url, p.tabTitle, p.heading || "");
  const wrong = Object.entries(p.expect).filter(([k, v]) => (got ? got[k] : undefined) !== v);
  if (got && wrong.length === 0) {
    passed++;
    console.log(`PASS  ${p.tabTitle || p.heading}`);
  } else {
    console.log(`FAIL  ${p.tabTitle || p.heading}`);
    for (const [k, v] of wrong) console.log(`        ${k}: expected ${JSON.stringify(v)}, got ${JSON.stringify(got && got[k])}`);
  }
}
console.log(`\n${passed} of ${pages.length} passed`);
process.exit(passed === pages.length ? 0 : 1);
