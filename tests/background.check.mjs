import { fileURLToPath, pathToFileURL } from "node:url";
// Background worker: new episode alerts and plan-to-watch joining, with fake chrome + TMDB.
const root = (process.argv[2] && !process.argv[2].endsWith(".js") ? process.argv[2] : fileURLToPath(new URL("..", import.meta.url))).replace(/[\\/]$/, "");
const store = { tmdbToken: "eyJ.fake", schemaVersion: 1 };
const listeners = {}, notes = [], alarms = {};
const on = name => ({ addListener: f => { listeners[name] = f; } });
globalThis.chrome = {
  storage: { local: { async get(k) { if (k == null) return structuredClone(store); const ks = typeof k === "string" ? [k] : Array.isArray(k) ? k : Object.keys(k); const o = {}; for (const x of ks) if (x in store) o[x] = structuredClone(store[x]); return o; },
      async set(o) { Object.assign(store, structuredClone(o)); }, async remove(k) { delete store[k]; } },
    session: { async get() { return {}; }, async set() {} } },
  runtime: { onInstalled: on("installed"), onStartup: on("startup"), onMessage: on("message"), getURL: p => `ext://${p}` },
  alarms: { async get(n) { return alarms[n]; }, create(n, o) { alarms[n] = o; }, onAlarm: on("alarm") },
  notifications: { create(id, o) { notes.push([id, o.title, o.message]); }, onClicked: on("click"), clear() {} },
  action: { async setBadgeText() {}, async setBadgeBackgroundColor() {} }, tabs: { create() {}, onRemoved: { addListener() {} } },
};
let lastEp = { season_number: 5, episode_number: 3 };
globalThis.fetch = async url => ({ ok: true, status: 200, json: async () => ({
  name: "The Show", status: "Returning Series", first_air_date: "2020-01-01", number_of_seasons: 5, number_of_episodes: 50, genres: [{ name: "Drama" }],
  seasons: [{ season_number: 5, episode_count: 10 }], last_episode_to_air: lastEp, recommendations: { results: [] } }) });
const bg = await import(pathToFileURL(`${root}/src/background.js`).href);
await new Promise(r => setTimeout(r, 50));
console.log("alarm set:", JSON.stringify(alarms));
const db = await import(pathToFileURL(`${root}/src/db.js`).href);
await db.putTitle({ key: "the-show", rawTitle: "The Show", kind: "series", status: "watching", seen: ["5x2"], lastSeen: "5x2", match: { source: "tmdb", type: "tv", id: 7 }, meta: null });
let r = await bg.checkNewEpisodes();
console.log("first check (just remembers):", r.found.length, "knownLast", (await db.getTitle("the-show")).knownLast, "notes", notes.length);
lastEp = { season_number: 5, episode_number: 4 };
await db.patchTitle("the-show", { meta: { ...(await db.getTitle("the-show")).meta, fetchedAt: 0 } });
r = await bg.checkNewEpisodes();
console.log("second check:", JSON.stringify(r.found), "notes:", JSON.stringify(notes));
r = await bg.checkNewEpisodes();
console.log("third check (no repeat):", r.found.length, "notes", notes.length);
store.alertsOn = false;
console.log("alerts off:", JSON.stringify(await bg.checkNewEpisodes()));
// plan joining: planned "Severance" under TMDB name, site reports "Severance" with different key
await db.addPlanned({ name: "Severance", type: "tv", source: "tmdb", id: 95396 });
await new Promise(res => listeners.message({ type: "logNow", info: { rawTitle: "Severance.", key: "severance-x", kind: "series", season: 1, episode: 1 } }, {}, res));
const all = await db.getAll();
console.log("joined plan:", all.filter(t => /severance/.test(t.key)).map(t => `${t.key}=${t.status} ${t.seen}`).join(" | "));
// history import: new movie, existing show gets more episodes, planned title joins
await db.addPlanned({ name: "Ponyo", type: "movie", source: "tmdb", id: 12429 });
const imp = await new Promise(res => listeners.message({ type: "importHistory", items: [
  { name: "Ponyo", kind: "movie", url: "u1", tags: [], count: 1 },
  { name: "Severance", kind: "series", url: "u2", tags: ["1x3", "1x4", "bad"], count: 2 },
  { name: "Modern Family", kind: "series", url: "u3", tags: [], count: 12 } ] }, { tab: { id: 1 } }, res));
console.log("import reply:", JSON.stringify(imp));
const after = await db.getAll();
for (const k of ["ponyo", "severance", "modern-family"]) { const t = after.find(x => x.key === k); console.log(" ", k, t.status, JSON.stringify(t.seen), "imported eps", t.importedEpisodes ?? "-", "counted", db.episodesSeen(t)); }
console.log(" log grew by import?", (store.log || []).length);
// rating card is asked for after a movie is logged; "rate" saves half stars, refuses junk
globalThis.chrome.tabs.sendMessage = async (id, m, o) => { console.log(" tab message:", m.type, m.name, m.label, m.ask, JSON.stringify(o)); };
await new Promise(res => listeners.message({ type: "watched", fromTop: true, info: { rawTitle: "Inception", key: "inception", kind: "movie" } }, { tab: { id: 3 } }, res));
await new Promise(r => setTimeout(r, 50));
console.log(" rate 3.5:", JSON.stringify(await new Promise(res => listeners.message({ type: "rate", key: "inception", rating: 3.5 }, { tab: { id: 3 } }, res))), (await db.getTitle("inception")).rating);
console.log(" rate 9:", JSON.stringify(await new Promise(res => listeners.message({ type: "rate", key: "inception", rating: 9 }, { tab: { id: 3 } }, res))), (await db.getTitle("inception")).rating);
process.exit(0);
