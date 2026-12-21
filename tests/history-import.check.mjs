import { fileURLToPath, pathToFileURL } from "node:url";
// The history importer on sample /watch-history pages (tv with and without episode labels, movies).
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
const root = (process.argv[2] && !process.argv[2].endsWith(".js") ? process.argv[2] : fileURLToPath(new URL("..", import.meta.url))).replace(/[\\/]$/, "");
const reader = readFileSync(`${root}/src/reader/site-reader.js`, "utf8");
const content = readFileSync(`${root}/src/content.js`, "utf8");
async function run(url, body, catalogue = {}) {
  const dom = new JSDOM(`<!doctype html><html><head><title>Fasel+</title></head><body>${body}</body></html>`, { url, runScripts: "outside-only", pretendToBeVisual: true });
  const w = dom.window; const sent = [];
  w.chrome = { runtime: { sendMessage: async m => { sent.push(m); return m.type === "importHistory" ? { ok: true, added: m.items.length, updated: 0 } : undefined; }, onMessage: { addListener() {} } },
    storage: { local: { get: async () => ({ catalogue }) } } };
  w.eval(reader); w.eval(content);
  await new Promise(r => setTimeout(r, 2600));
  const sh = w.document.querySelector("html > div")?.shadowRoot;
  const btn = sh?.querySelector("button");
  console.log(" button:", btn?.textContent);
  btn?.click(); await new Promise(r => setTimeout(r, 50));
  console.log(" list:", [...(sh?.querySelectorAll("li") || [])].map(li => li.textContent).join(" | "));
  sh?.getElementById("go")?.click(); await new Promise(r => setTimeout(r, 50));
  const imp = sent.find(m => m.type === "importHistory");
  console.log(" sent:", JSON.stringify(imp?.items));
  console.log(" msg:", sh?.getElementById("msg")?.textContent);
  w.close();
}
const card = (href, alt, label = "") => `<div class="card"><a href="${href}"><img src="x.jpg" alt="${alt}"><span class="ep">${label}</span></a></div>`;
console.log("TV with episode labels:");
await run("https://www.faselplus.ac/watch-history?type=tv",
  card("/watch/18106?season_id=18272&episode_id=18293", "Modern Family", "الموسم 4 الحلقة 14") +
  card("/watch/18106?season_id=18272&episode_id=18292", "Modern Family", "الموسم 4 الحلقة 13") +
  card("/watch/2001?season_id=1&episode_id=2", "Frieren", "S1 E5"));
console.log("TV without labels or alt text (names from the learned catalogue):");
await run("https://www.faselplus.ac/watch-history?type=tv",
  card("/watch/18106?season_id=18272&episode_id=18293", "") + card("/watch/18106?season_id=18272&episode_id=18294", "") + card("/watch/777?x=1", ""),
  { "modern family": { name: "Modern Family", url: "https://www.faselplus.ac/watch/18106" } });
console.log("Movies:");
await run("https://www.faselplus.ac/watch-history?type=movies",
  card("/watch/5001", "The Love Hypothesis") + card("/watch/5002", "F1 The Movie") + card("/watch/5003", "Ponyo 2008"));
console.log("Not a history page:");
await run("https://www.faselplus.ac/movies", card("/watch/5001", "Ponyo"));
process.exit(0);
