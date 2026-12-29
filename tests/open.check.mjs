// Opening a title on the site: name matching, and the background's steps. node tests/open.check.mjs
import assert from "node:assert/strict";
const local = {}, session = {}, tabs = [];
const area = o => ({ async get(k) { if (k == null) return { ...o }; const r = {}; for (const x of [k].flat()) if (x in o) r[x] = structuredClone(o[x]); return r; },
  async set(v) { Object.assign(o, structuredClone(v)); }, async remove(k) { for (const x of [k].flat()) delete o[x]; } });
let onMsg; const ev = { addListener() {} };
globalThis.chrome = { storage: { local: area(local), session: area(session), onChanged: ev },
  runtime: { onInstalled: ev, onStartup: ev, onMessage: { addListener: f => { onMsg = f; } }, getURL: p => p },
  alarms: { onAlarm: ev, async get() {}, create() {} }, notifications: { onClicked: ev }, action: {},
  tabs: { onRemoved: ev, async create(o) { tabs.push({ id: tabs.length + 1, ...o }); return tabs.at(-1); }, async update(id, o) { Object.assign(tabs[id - 1], o); } } };
const { sameTitle, pickLink } = await import("../src/recs/availability.js");
await import("../src/background.js");
const ask = (msg, sender = { url: "chrome-extension://x/popup.html" }) => new Promise(r => { if (onMsg(msg, sender, r) !== true) r("ignored"); });

for (const [a, b, want] of [["The Angry Birds Movie", "Angry Birds", true], ["The Angry Birds Movie", "The Angry Birds Movie 2", false],
  ["Dune: Part Two", "Dune 2", true], ["Dune", "Dune: Part Two", false], ["Alien", "Aliens", false], ["Spider-Man", "spider man", true],
  ["Rocky III", "Rocky 3", true], ["1917", "1917", true], ["The Movie", "The Part", false], ["", "", false], ["Amélie", "Amelie", true]])
  assert.equal(sameTitle(a, b), want, `${a} / ${b}`);
const L = (n, t, url) => ({ names: [n], text: t, url });
assert.equal(pickLink({ names: ["Dune"], year: 2021 }, [L("Dune", "Dune 1984", "a"), L("Dune", "Dune 2021", "b")]).url, "b");
assert.equal(pickLink({ names: ["Dune"], year: 2021 }, [L("Dune", "Dune 1984", "a")]), null);
assert.equal(pickLink({ names: ["1917"], year: 2019 }, [L("1917", "1917", "c")]).url, "c");

const S = "https://www.faselplus.ac";
await ask({ type: "openOnSite", names: ["X"], url: S + "/watch/5" });
assert.equal(tabs.at(-1).url, S + "/title/5", "never a bare player address");
local.catalogue = { "the angry birds movie 2": { name: "The Angry Birds Movie 2", url: S + "/watch/2" } };
local.siteOrigin = S + "/";
local["t:ab"] = { key: "ab", rawTitle: "The Angry Birds Movie", kind: "movie" };
const evil = await ask({ type: "openOnSite", names: ["The Angry Birds Movie"], url: "https://evil.example/", year: 2016, key: "ab" });
assert.equal(evil.how, "search"); assert.equal(tabs.at(-1).url, S + "/explore");
const from = { tab: { id: tabs.length }, frameId: 0, url: S };
const step = (step, more) => ask({ type: "openStep", step, ...more }, from);
assert.equal((await step("start")).task.searched, false);
assert.equal((await step("links", { links: [L("The Angry Birds Movie 2", "", S + "/watch/2")] })).url, undefined);
await step("searched"); assert.equal((await step("start")).task.searched, true);
assert.equal((await step("links", { links: [L("Angry Birds", "2016", S + "/title/4167")] })).url, S + "/title/4167", "goes to the film's page");
assert.equal((await step("start")).task.play.id, "4167", "then its play button is followed"); await step("stop");
assert.equal(local["t:ab"].url, S + "/title/4167", "remembered");
await ask({ type: "openOnSite", names: ["Dark"], kind: "series", url: S + "/title/7" }); assert.equal(tabs.at(-1).url, S + "/title/7", "shows keep their page");
assert.equal(await step("start"), null, "one-shot");
local.siteSearch = S + "/search?q={q}";
await ask({ type: "openOnSite", names: ["Ice Age"] }); assert.equal(tabs.at(-1).url, S + "/search?q=Ice%20Age");
session["open:" + tabs.length].at -= 7 * 60000; from.tab.id = tabs.length; assert.equal(await step("start"), null, "expires");
assert.equal(await ask({ type: "openOnSite", names: ["Y"] }, { url: S, tab: { id: 1 } }), "ignored", "web pages can't use it");
console.log("open on site: all passed"); process.exit(0);
