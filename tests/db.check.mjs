import { fileURLToPath, pathToFileURL } from "node:url";
const store = {};
globalThis.chrome = { storage: { local: {
  async get(k) { if (k === null) return structuredClone(store); const ks = Array.isArray(k) ? k : [k]; const o = {}; for (const x of ks) if (x in store) o[x] = structuredClone(store[x]); return o; },
  async set(o) { Object.assign(store, structuredClone(o)); },
  async remove(k) { delete store[k]; },
}}};
const db = await import(process.argv[2] || new URL("../src/db.js", import.meta.url).href);
const ep = n => ({ rawTitle: "Dark", key: "dark", kind: "series", season: 3, episode: n, url: "u" });
await db.recordWatch(ep(1)); await db.recordWatch(ep(1)); await db.recordWatch(ep(2));
let t = await db.getTitle("dark"); console.log("seen", t.seen, t.status, t.lastSeen);
await db.recordWatch({ ...ep(8), isFinal: true }); t = await db.getTitle("dark"); console.log("final ->", t.status);
await db.recordWatch({ rawTitle: "Inception", key: "inception", kind: "movie", season: null, episode: null });
console.log("movie ->", (await db.getTitle("inception")).status);
await db.patchTitle("inception", { rating: 5 });
const backup = await db.exportAll();
await db.removeTitle("inception"); console.log("after remove", (await db.getAll()).length);
console.log("imported", await db.importAll(backup), "rating", (await db.getTitle("inception")).rating);
try { await db.importAll({ foo: 1 }); } catch (e) { console.log("bad import refused:", e.message); }
console.log("log length", store.log.length);
// plan to watch + episodes by hand
const p = await db.addPlanned({ name: "Severance", type: "tv", source: "tmdb", id: 95396 });
console.log("planned:", p.status, p.kind, JSON.stringify(p.match));
await db.recordWatch({ rawTitle: "Severance", key: "severance", kind: "series", season: 1, episode: 1 });
console.log("after watching:", (await db.getTitle("severance")).status);
await db.setSeen("severance", "1x2", true); await db.setSeen("severance", "1x5", true); await db.setSeen("severance", "1x5", false);
const s = await db.getTitle("severance"); console.log("setSeen:", s.seen, s.lastSeen);
console.log("next:", db.nextEpisodeTag({ lastSeen: "1x9", meta: { seasons: [{ n: 1, count: 9 }, { n: 2, count: 10 }] } }),
  db.nextEpisodeTag({ lastSeen: "2x10", meta: { seasons: [{ n: 1, count: 9 }, { n: 2, count: 10 }] } }), db.nextEpisodeTag({ lastSeen: null, meta: {} }));
