import { fileURLToPath, pathToFileURL } from "node:url";
// The "rate it when it ends" card in a FaselPlus tab.
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
const root = (process.argv[2] && !process.argv[2].endsWith(".js") ? process.argv[2] : fileURLToPath(new URL("..", import.meta.url))).replace(/[\\/]$/, "");
const dom = new JSDOM(`<!doctype html><html><head><title>Fasel+</title></head><body><video></video></body></html>`, { url: "https://www.faselplus.ac/watch/1", runScripts: "outside-only", pretendToBeVisual: true });
const w = dom.window; const sent = []; let listener;
w.chrome = { runtime: { sendMessage: async m => { sent.push(m); return { ok: true }; }, onMessage: { addListener: f => { listener = f; } } }, storage: { local: { get: async () => ({}) } } };
w.eval(readFileSync(`${root}/src/reader/site-reader.js`, "utf8")); w.eval(readFileSync(`${root}/src/content.js`, "utf8"));
listener({ type: "rateNow", key: "inception", name: "Inception", poster: null, rating: null, label: "Movie logged", ask: "How was it?" }, {}, () => {});
await new Promise(r => setTimeout(r, 50));
const sh = [...w.document.documentElement.children].find(n => n.shadowRoot?.querySelector(".stars"))?.shadowRoot;
console.log("card:", sh.querySelector(".card").textContent.replace(/\s+/g, " ").trim());
sh.querySelectorAll(".star .l")[3].click(); await new Promise(r => setTimeout(r, 300));
console.log("sent:", JSON.stringify(sent.filter(m => m.type === "rate")), "| shown:", [...sh.querySelectorAll(".star")].map(s => s.dataset.f).join(""), "|", sh.querySelector(".done").textContent);
process.exit(0);
