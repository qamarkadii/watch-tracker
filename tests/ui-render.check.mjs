import { fileURLToPath, pathToFileURL } from "node:url";
// Renders every screen of the extension in jsdom with sample data and fake chrome APIs.
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
const PAGES = ["library", "popup", "options"];
const args = process.argv.slice(2);
const root = (args.find(a => !PAGES.includes(a)) || fileURLToPath(new URL("..", import.meta.url))).replace(/[\\/]$/, "");
const which = args.find(a => PAGES.includes(a)) || "library";
const page = { library: "src/library/library.html", popup: "src/popup/popup.html", options: "src/options/options.html" }[which];
const html = readFileSync(`${root}/${page}`, "utf8").replace(/<script[^>]*src="[^"]*"[^>]*><\/script>/g, "");
const dom = new JSDOM(html, { url: `chrome-extension://x/${page}`, pretendToBeVisual: true });
const w = dom.window;
Object.assign(globalThis, { window: w, document: w.document, location: w.location, Blob: w.Blob, HTMLElement: w.HTMLElement,
  requestAnimationFrame: w.requestAnimationFrame.bind(w), alert: m => console.log("ALERT", m), confirm: () => true, prompt: () => null });
w.scrollTo = () => {};
const errors = [];
w.addEventListener("error", e => errors.push(e.message));
process.on("unhandledRejection", e => { errors.push(String(e?.stack || e)); });

const now = Date.now(), day = 864e5;
const store = {
  schemaVersion: 1, tmdbToken: "eyJ.fake", alertsOn: true,
  "t:modern-family": { key: "modern-family", rawTitle: "Modern Family", kind: "series", status: "watching", rating: 5, seen: ["4x13", "4x14"], lastSeen: "4x14", lastAt: now - 3600e3, url: "https://faselplus.ac/watch/18106",
    match: { source: "tmdb", type: "tv", id: 1421 },
    meta: { v: 2, name: "Modern Family", poster: "p.jpg", backdrop: "b.jpg", vote: 7.9, year: 2009, yearEnd: 2020, ended: true, genres: ["Comedy", "Family"], totalEpisodes: 250, numberOfSeasons: 11, runtime: 22, link: "https://www.themoviedb.org/tv/1421",
      seasons: [{ n: 1, count: 24 }, { n: 4, count: 24 }, { n: 5, count: 24 }], overview: "Three families. ".repeat(30), lastEpisode: "11x18", fetchedAt: now,
      recs: [{ source: "tmdb", type: "tv", id: 1100, name: "How I Met Your Mother", poster: "h.jpg", genreIds: [35] }, { source: "tmdb", type: "tv", id: 2316, name: "The Office", genreIds: [35] }, { source: "tmdb", type: "movie", id: 3, name: "Cheaper by the Dozen", genreIds: [35, 10751] }, { source: "tmdb", type: "tv", id: 8, name: "Parks and Recreation", genreIds: [35] }] } },
  "t:frieren": { key: "frieren", rawTitle: "Frieren", kind: "anime", status: "watching", rating: 4.5, seen: ["1x1", "1x2", "1x3", "2x1"], lastSeen: "1x3", lastAt: now - 2 * day,
    match: { source: "anilist", type: "anime", id: 154587 }, meta: { v: 2, name: "Frieren: Beyond Journey's End", genres: ["Adventure", "Fantasy", "Drama"], seasons: [{ n: 1, count: 28 }], totalEpisodes: 28, runtime: 24, fetchedAt: now, recs: [] } },
  "t:zz": { key: "zz", rawTitle: "Zz", kind: "series", status: "watching", seen: ["1x1"], lastSeen: "1x1", needsMatch: true, lastAt: now - 9 * day },
  "t:dune": { key: "dune", rawTitle: "Dune", kind: "movie", status: "plan", plannedAt: now - day, seen: [], match: { source: "tmdb", type: "movie", id: 438631 } },
  "t:hp1": { key: "hp1", rawTitle: "Harry Potter and the Philosopher's Stone", kind: "movie", status: "finished", rating: 4, seen: [], lastAt: now - 40 * day, match: { source: "tmdb", type: "movie", id: 671 },
    meta: { v: 2, name: "Harry Potter and the Philosopher's Stone", runtime: 152, genres: ["Adventure", "Fantasy"], collection: { id: 1241, name: "Harry Potter" }, recs: [], fetchedAt: now } },
  catalogue: { "how i met your mother": { name: "How I Met Your Mother", url: "https://faselplus.ac/watch/1" } },
  collections: { 1241: { id: 1241, name: "Harry Potter", parts: [
    { id: 671, name: "Harry Potter and the Philosopher's Stone", date: "2001-11-16", year: 2001, genreIds: [12, 14] },
    { id: 672, name: "Harry Potter and the Chamber of Secrets", date: "2002-11-13", year: 2002, genreIds: [12, 14] },
    { id: 999, name: "Future Film", date: "2099-01-01", year: 2099, genreIds: [12] }] } },
  log: [{ key: "modern-family", season: 4, episode: 13, at: now - day }, { key: "modern-family", season: 4, episode: 14, at: now - 3600e3 }, { key: "hp1", at: now - 40 * day }],
};
const sent = [];
const dd = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
globalThis.fetch = async (url, opts) => {
  const u = String(url);
  if (u.includes("graphql.anilist.co")) {
    const body = String(opts?.body || "");
    if (body.includes("airingSchedule")) return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: { Media: { airingSchedule: { nodes: [{ episode: 5, airingAt: Math.floor(Date.now() / 1000) + 2 * 86400 }, { episode: 6, airingAt: Math.floor(Date.now() / 1000) + 9 * 86400 }] } } } }) };
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ data: { Page: { media: [{ id: 9, title: { english: "New Anime Adventure" }, coverImage: { large: "a.jpg" }, genres: ["Adventure", "Fantasy"], popularity: 900, format: "TV", startDate: { year: +dd(3).slice(0, 4), month: +dd(3).slice(5, 7), day: +dd(3).slice(8, 10) } }] } } }) };
  }
  if (u.includes("/discover/movie")) return { ok: true, status: 200, json: async () => ({ results: [{ id: 50, title: "Big Comedy Movie", release_date: dd(1), poster_path: "/m.jpg", genre_ids: [35], popularity: 80 }, { id: 51, title: "Grim Horror", release_date: dd(4), poster_path: "/h.jpg", genre_ids: [27], popularity: 60 }] }) };
  if (u.includes("/discover/tv")) return { ok: true, status: 200, json: async () => ({ results: [{ id: 60, name: "New Family Sitcom", first_air_date: dd(2), poster_path: "/t.jpg", genre_ids: [35, 10751], popularity: 50, original_language: "en" }] }) };
  if (String(url).includes("/season/4")) return { ok: true, status: 200, json: async () => ({ episodes: Array.from({ length: 24 }, (_, i) => ({ episode_number: i + 1, name: `Ep name ${i + 1}`, air_date: "2013-01-01" })) }) };
  return { ok: false, status: 404, json: async () => ({}) };
};
globalThis.chrome = {
  storage: { local: { async get(k) { if (k == null) return structuredClone(store); const ks = typeof k === "string" ? [k] : Array.isArray(k) ? k : Object.keys(k); const o = {}; for (const x of ks) if (x in store) o[x] = structuredClone(store[x]); return o; },
      async set(o) { Object.assign(store, structuredClone(o)); }, async remove(k) { delete store[k]; } },
    session: { async get() { return {}; }, async set() {} }, onChanged: { addListener() {} } },
  runtime: { async sendMessage(m) { sent.push(m.type);
      if (m.type === "whatsPlaying" || m.type === "pageInfo") return null;
      if (m.type === "checkEpisodes") return { ok: true, checked: 2, found: [] };
      return { ok: true, done: 0, failed: 0, skipped: 0 }; }, openOptionsPage() {}, getURL: p => `chrome-extension://x/${p}` },
  tabs: { async create() {}, async query() { return [{ id: 1, url: "https://www.faselplus.ac/watch/18106?season_id=1&episode_id=2", title: "Fasel+" }]; }, async sendMessage() { return { info: { rawTitle: "Modern Family", key: "modern-family", kind: "series", season: 4, episode: 15 } }; } },
};
const text = sel => (document.querySelector(sel)?.textContent || "").replace(/\s+/g, " ").trim();
const wait = ms => new Promise(r => setTimeout(r, ms));

if (which === "library") {
  await import(pathToFileURL(`${root}/src/library/library.js`).href);
  await wait(400);
  console.log("HOME sections:", [...document.querySelectorAll("section h2")].map(h => h.textContent).join(" | "));
  console.log("  wide cards:", [...document.querySelectorAll(".wide .nm")].map(n => n.textContent).join(", "));
  console.log("  pills:", [...document.querySelectorAll(".pills button")].map(b => b.textContent).join(" | "));
  console.log("  tiles:", document.querySelectorAll(".tile").length, "series cards:", document.querySelectorAll(".series-card").length, "picks:", [...document.querySelectorAll(".pick .nm")].map(n => n.textContent).join(", "));
  console.log("  first pick:", text(".pick"));
  // + on Modern Family
  document.querySelector(".wide .plus").click(); await wait(300);
  console.log("  after +: seen", store["t:modern-family"].seen.join(","), "toast:", text("#toast"));
  // plan to watch filter
  const planBtn = [...document.querySelectorAll(".pills button")].find(b => b.textContent.startsWith("Plan"));
  planBtn.click(); await wait(500);
  console.log("  plan filter tiles:", [...document.querySelectorAll(".tile .nm")].map(n => n.textContent).join(", "));
  // add a pick to plan
  document.querySelector(".pick .acts .btn").click(); await wait(200);
  console.log("  planned now:", Object.values(store).filter(v => v?.status === "plan").map(t => t.rawTitle).join(", "));
  // title page
  location.hash = "title=modern-family"; w.dispatchEvent(new w.HashChangeEvent("hashchange")); await wait(700);
  console.log("TITLE:", text(".dhead"), "|", text(".stats4"));
  console.log("  season pills:", [...document.querySelectorAll(".season-pills button")].map(b => `${b.textContent}${b.getAttribute("aria-pressed") === "true" ? "*" : ""}`).join(" "));
  console.log("  eps head:", text(".eps-head"), "| ep1:", text(".ep"), "| on:", document.querySelectorAll(".ep .circle.on").length);
  document.querySelectorAll(".ep .circle")[15].click(); await wait(200);
  console.log("  after tick E16: seen", store["t:modern-family"].seen.join(","), "|", text(".eps-head"));
  const pick = [...document.querySelectorAll(".eps-head button")][0];
  console.log("  select button:", pick?.textContent);
  pick.click(); await wait(300);
  console.log("  after select all S4:", store["t:modern-family"].seen.filter(x => x.startsWith("4x")).length, "|", text(".eps-head"), "| on:", document.querySelectorAll(".ep .circle.on").length);
  document.querySelector(".eps-head button").click(); await wait(300);
  console.log("  after unselect S4:", store["t:modern-family"].seen.filter(x => x.startsWith("4x")).length, "|", text(".eps-head"));
  const whole = [...document.querySelectorAll(".dcard button")].find(b => b.textContent.includes("watched it all"));
  console.log("  whole-show button:", !!whole);
  whole.click(); await wait(700);
  console.log("  after watched it all:", store["t:modern-family"].seen.length, "eps, status", store["t:modern-family"].status, "| log entries:", store.log.length);
  // anime title page (numbered episodes, no TMDB)
  location.hash = "title=frieren"; w.dispatchEvent(new w.HashChangeEvent("hashchange")); await wait(500);
  console.log("ANIME TITLE eps:", document.querySelectorAll(".ep").length, "on:", document.querySelectorAll(".ep .circle.on").length, "| pills:", [...document.querySelectorAll(".season-pills button")].map(b => b.textContent).join(" "), "| seen box:", text(".stats4"));
  // half star: click left half of 4th star = 3.5
  document.querySelectorAll(".stats4 .stars .half-l")[3].click(); await wait(250);
  console.log("  rated 3.5 ->", store["t:frieren"].rating, "| stars filled:", [...document.querySelectorAll(".stats4 .star")].map(x => x.dataset.fill[0]).join(""));
  // movie title page with series panel
  location.hash = "title=hp1"; w.dispatchEvent(new w.HashChangeEvent("hashchange")); await wait(500);
  console.log("MOVIE TITLE:", text(".dhead"), "| right:", text(".detail > .dcard:nth-child(2)").slice(0, 160));
  // needs match title
  location.hash = "title=zz"; w.dispatchEvent(new w.HashChangeEvent("hashchange")); await wait(400);
  console.log("NEEDS MATCH:", text(".dbody").slice(0, 200));
  // series page
  location.hash = "series=1241"; w.dispatchEvent(new w.HashChangeEvent("hashchange")); await wait(500);
  console.log("SERIES:", text(".shero"), "|", text(".stats3"), "| films:", [...document.querySelectorAll(".film")].map(f => f.textContent.replace(/\s+/g, " ").trim()).join(" // "));
  document.querySelectorAll(".film .circle")[1].click(); await wait(600);
  console.log("  after ticking film 2:", Object.values(store).filter(v => v?.rawTitle?.includes("Chamber")).map(t => `${t.rawTitle}=${t.status}`).join(", "), "|", text(".stats3"));
  // calendar
  store["t:frieren"].meta.nextAir = { tag: "1x5", date: dd(2) }; store["t:frieren"].status = "watching";
  location.hash = "calendar"; w.dispatchEvent(new w.HashChangeEvent("hashchange")); await wait(7500);
  console.log("CALENDAR:", text(".cal-title"), "| cells:", document.querySelectorAll(".cal-cell:not(.empty)").length, "| chips:", [...document.querySelectorAll(".cal-chip")].map(c => `${c.className.match(/k-\w+/)[0]}${c.classList.contains("fit") ? "*" : ""}:${c.textContent}`).join(", "));
  console.log("  agenda:", text(".cal-agenda").slice(0, 260));
  const planBtn2 = [...document.querySelectorAll(".cal-agenda .cal-item .btn")][0];
  planBtn2?.click(); await wait(200);
  console.log("  planned from calendar:", Object.values(store).filter(v => v?.status === "plan").map(t => t.rawTitle).join(", "));
  const movieTab = [...document.querySelectorAll(".cal-tools .segmented button")].find(b => b.textContent === "Movies"); movieTab.click(); await wait(400);
  console.log("  movies filter chips:", [...document.querySelectorAll(".cal-chip")].map(c => c.textContent).join(", "));
  // stats
  location.hash = "stats"; w.dispatchEvent(new w.HashChangeEvent("hashchange")); await wait(500);
  await wait(1200); console.log("STATS kpis:", text(".kpis"));
  console.log("  hero:", text(".hero"));
  console.log("  heatmap cells:", document.querySelectorAll(".heatmap .hm-cell").length, "lit:", document.querySelectorAll(".heatmap .hm-cell:not(.l0)").length, "| donuts:", document.querySelectorAll("svg.donut").length, "| hour bars:", document.querySelectorAll(".hb").length);
  console.log("  badges:", [...document.querySelectorAll(".badge")].map(b => `${b.querySelector(".bname").textContent}${b.classList.contains("got") ? "✓" : ""}`).join(", "));
  console.log("  wall:", [...document.querySelectorAll(".wall-item")].map(w => w.textContent.replace(/\s+/g, " ").trim()).join(" | "));
  console.log("  ratings:", text(".vbars.ten"), "|", text(".spanel .vote"));
}
if (which === "popup") {
  await import(pathToFileURL(`${root}/src/popup/popup.js`).href);
  await wait(500);
  console.log("POPUP:", document.body.textContent.replace(/\s+/g, " ").trim().slice(0, 500));
  console.log("  has backdrop/poster/check/stars/segmented:", !!document.querySelector(".backdrop"), !!document.querySelector(".poster"), !!document.querySelector(".check"), !!document.querySelector(".stars"), !!document.querySelector(".segmented"));
}
if (which === "options") {
  await import(pathToFileURL(`${root}/src/options/options.js`).href);
  await wait(200);
  document.getElementById("check").click(); await wait(100);
  console.log("OPTIONS:", [...document.querySelectorAll(".card h2")].map(h => h.textContent).join(" | "), "| alerts on:", document.getElementById("alerts").checked, "| check:", text("#check-msg"));
}
console.log("messages sent:", [...new Set(sent)].join(","), "| errors:", errors.length ? errors : "none");
process.exit(errors.length ? 1 : 0);
