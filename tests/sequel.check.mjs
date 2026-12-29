// A sequel is never logged, ticked or matched as the first film. node tests/sequel.check.mjs
import assert from "node:assert/strict";
const local = { schemaVersion: 1 };
let onMsg; const ev = { addListener() {} };
globalThis.chrome = { storage: { local: { async get(k) { if (k == null) return structuredClone(local); const r = {}; for (const x of typeof k === "object" && !Array.isArray(k) ? Object.keys(k) : [k].flat()) if (x in local) r[x] = structuredClone(local[x]); return r; },
    async set(v) { Object.assign(local, structuredClone(v)); }, async remove(k) { delete local[k]; } }, session: { async get() { return {}; }, async set() {}, async remove() {} }, onChanged: ev },
  runtime: { onInstalled: ev, onStartup: ev, onMessage: { addListener: f => { onMsg = f; } }, getURL: p => p },
  alarms: { onAlarm: ev, async get() {}, create() {} }, notifications: { onClicked: ev }, action: {}, tabs: { onRemoved: ev } };
await import("../src/background.js");
const { addPlanned, slug } = await import("../src/db.js");
const { similarity, findMatch } = await import("../src/meta/match.js");
const { seriesProgress } = await import("../src/recs/series.js");
const watch = name => new Promise(r => onMsg({ type: "logNow", info: { rawTitle: name, key: slug(name), kind: "movie", season: null, episode: null } }, {}, r));
const status = name => local["t:" + slug(name)]?.status;

for (const [first, second] of [["The Angry Birds Movie", "The Angry Birds Movie 2"], ["Inside Out", "Inside Out 2"], ["Alien", "Aliens"], ["Frozen", "Frozen II"], ["The Incredibles", "Incredibles 2"]]) {
  await addPlanned({ name: first, type: "movie", source: "tmdb", id: 1 });
  await watch(second);
  assert.equal(status(first), "plan", `${first} stays planned`);
  assert.equal(status(second), "finished", `${second} is logged as itself`);
}
await addPlanned({ name: "The Angry Birds Movie 3", type: "movie" }); await watch("Angry Birds 3");   // same film, written differently
assert.equal(status("The Angry Birds Movie 3"), "finished"); assert.equal(status("Angry Birds 3"), undefined);

const parts = { 9: { name: "Angry Birds", parts: [{ id: 1, name: "The Angry Birds Movie", date: "2016-05-11" }, { id: 2, name: "The Angry Birds Movie 2", date: "2019-08-02" }] } };
const seen = (name, id) => ({ rawTitle: name, kind: "movie", status: "finished", match: id && { source: "tmdb", type: "movie", id }, meta: { name, collection: { id: 9 } } });
for (const id of [1, null]) assert.deepEqual(seriesProgress([seen("The Angry Birds Movie", id)], parts)[0].parts.map(p => p.watched), [true, false]);
assert.deepEqual(seriesProgress([seen("The Angry Birds Movie 2", 2)], parts)[0].parts.map(p => p.watched), [false, true]);

local.tmdbToken = "x";
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ results: [{ id: 1, title: "The Angry Birds Movie", popularity: 900 }, { id: 2, title: "The Angry Birds Movie 2", popularity: 1 }] }) });
assert.equal((await findMatch({ rawTitle: "The Angry Birds Movie 2", kind: "movie" })).match.id, 2, "details of the sequel, even if the first is far more popular");
assert.equal((await findMatch({ rawTitle: "The Angry Birds Movie", kind: "movie" })).match.id, 1);
assert.equal(similarity("Frozen II", "Frozen") <= 0.7, true); assert.equal(similarity("Ponyo 2008", "Ponyo") > 0.7, true); assert.equal(similarity("Dark", "Dark"), 1);
console.log("sequels: all passed");
process.exit(0);
