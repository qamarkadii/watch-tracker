// background.js — the service worker. It has no page; it wakes when a message comes in.
import { ensureSchema, recordWatch, slug, getAll, getTitle, patchTitle, putTitle, importHistory } from "./db.js";
import { enrich, META_V, similarity } from "./meta/match.js";
import { getToken } from "./meta/tmdb.js";

const RETRY_UNMATCHED_MS = 7 * 24 * 3600 * 1000;

function explain(e) {
  const m = String(e?.message || e);
  if (/failed to fetch|networkerror|load failed/i.test(m)) return "couldn't reach the details service (no internet, or the site is blocked on this network)";
  return m;
}

// Add poster, genres and episode count to one title, and remember any error so the library
// can show it. "Skipped" means there's no TMDB key yet (anime still works: AniList needs no key).
async function enrichOne(t, { manual = false, force = false, link = null } = {}) {
  const hasKey = !!(await getToken());
  if (!hasKey && t.kind !== "anime" && !link) {
    if (manual) await patchTitle(t.key, { detailsError: "no TMDB key saved yet (Settings page)" });
    return { skipped: true };
  }
  if (!manual && t.needsMatch && t.matchTried && Date.now() - t.matchTried < RETRY_UNMATCHED_MS) return { skipped: true };
  try {
    const out = await enrich(t.key, { force, link });
    await patchTitle(t.key, { detailsError: null });
    return { ok: true, title: out };
  } catch (e) {
    const msg = explain(e);
    console.warn("[watch-tracker] couldn't add details for", t.rawTitle, msg);
    await patchTitle(t.key, { detailsError: msg, detailsErrorAt: Date.now() });
    return { ok: false, error: msg };
  }
}
const enrichQuietly = t => enrichOne(t);

let enrichingAll = null;
function enrichAll(manual = false) {
  if (enrichingAll) return enrichingAll;
  enrichingAll = (async () => {
    const res = { done: 0, failed: 0, skipped: 0, firstError: null };
    for (const t of await getAll()) {
      if (t.meta && t.meta.v === META_V && Date.now() - (t.meta.fetchedAt || 0) < 30 * 24 * 3600 * 1000) continue;
      const r = await enrichOne(t, { manual });
      if (r.skipped) res.skipped++;
      else if (r.ok) res.done++;
      else { res.failed++; res.firstError ||= r.error; }
    }
    return res;
  })().finally(() => { enrichingAll = null; });
  return enrichingAll;
}

chrome.runtime.onInstalled.addListener(() => { ensureSchema(); setupAlarm(); });
chrome.runtime.onStartup.addListener(() => setupAlarm());

// --- plan to watch: a planned title you start on the site joins its existing entry ----------
// (the plan was saved under TMDB's name; the site may spell it a little differently)
async function joinPlanned(info) {
  if (!info?.rawTitle || await getTitle(info.key)) return info;
  const plans = (await getAll()).filter(t => t.status === "plan");
  let best = null, bestScore = 0;
  for (const t of plans) {
    const s = Math.max(similarity(info.rawTitle, t.rawTitle), similarity(info.rawTitle, t.meta?.name || ""));
    if (s > bestScore) { best = t; bestScore = s; }
  }
  return best && bestScore >= 0.9 ? { ...info, key: best.key } : info;
}

// --- new episode alerts -------------------------------------------------------------------
// Twice a day, refresh the details of shows you're watching. When a newer episode than the one
// we knew about appears, show one Windows notification. Turn off in Settings.
const ALARM = "newEpisodes";
function setupAlarm() {
  chrome.alarms.get(ALARM).then(a => { if (!a) chrome.alarms.create(ALARM, { delayInMinutes: 5, periodInMinutes: 720 }); });
}
const tagNum = tag => { const [s, e] = String(tag || "0x0").split("x").map(Number); return s * 10000 + e; };

export async function checkNewEpisodes() {
  const { alertsOn = true } = await chrome.storage.local.get("alertsOn");
  if (!alertsOn) return { checked: 0, found: [] };
  const found = [];
  const shows = (await getAll()).filter(t => t.status === "watching" && t.kind !== "movie" && t.match);
  for (const t0 of shows) {
    let t;
    try { t = await enrich(t0.key, { refreshAfterMs: 11 * 3600 * 1000 }); } catch { continue; }
    const last = t?.meta?.lastEpisode;
    if (!last) continue;
    const known = t.knownLast;
    if (known && tagNum(last) > tagNum(known) && !(t.seen || []).includes(last)) {
      found.push({ key: t.key, name: t.meta?.name || t.rawTitle, tag: last });
      const [s, e] = last.split("x");
      chrome.notifications.create(`ep:${t.key}`, {
        type: "basic", iconUrl: chrome.runtime.getURL("icons/icon128.png"),
        title: `New episode: ${t.meta?.name || t.rawTitle}`,
        message: `Season ${s} episode ${e} is out.`, priority: 1,
      });
    }
    if (known !== last) { t.knownLast = last; await putTitle(t); }
  }
  await chrome.storage.local.set({ alertsCheckedAt: Date.now() });
  return { checked: shows.length, found };
}

chrome.alarms.onAlarm.addListener(a => { if (a.name === ALARM) checkNewEpisodes().catch(e => console.warn("[watch-tracker] alerts", e)); });
chrome.notifications.onClicked.addListener(id => {
  if (!id.startsWith("ep:")) return;
  chrome.tabs.create({ url: chrome.runtime.getURL(`src/library/library.html#title=${encodeURIComponent(id.slice(3))}`) });
  chrome.notifications.clear(id);
});

// Remember what each tab is showing (kept in session storage, because the worker can be
// stopped at any time and would forget a normal variable).
async function rememberPage(tabId, page) {
  await chrome.storage.session.set({ ["tab:" + tabId]: page });
}
async function pageForTab(tabId) {
  const k = "tab:" + tabId;
  const r = await chrome.storage.session.get(k);
  return r[k] || null;
}

async function flash(tabId, text) {
  try {
    await chrome.action.setBadgeBackgroundColor({ color: "#5BC0BE", tabId });
    await chrome.action.setBadgeText({ text, tabId });
    setTimeout(() => chrome.action.setBadgeText({ text: "", tabId }).catch(() => {}), 8000);
  } catch { /* tab closed */ }
}

async function onWatched(msg, sender) {
  const tabId = sender.tab?.id;
  // The video may sit in a frame; the page info then comes from the top frame's last report.
  let page = msg.fromTop ? { info: msg.info, debug: msg.debug } : await pageForTab(tabId);
  let info = page?.info ? await joinPlanned(page.info) : null;
  if (!info) {
    // Reader couldn't make sense of the page: still save it under the tab title, so nothing is lost.
    const raw = page?.debug?.tabTitle || sender.tab?.title || "Unknown title";
    info = { rawTitle: raw, key: slug(raw), kind: "unknown", season: null, episode: null, url: sender.tab?.url, unread: true };
  }
  const t = await recordWatch(info);
  console.log("[watch-tracker] saved", t.rawTitle, t.lastSeen ?? "(movie)", t);
  if (tabId != null) {
    flash(tabId, "✓");
    askRating(tabId, t, info).catch(() => {});
  }
  // Details next: also re-checks whether this was the show's last episode.
  enrichQuietly(t);
  return t;
}

// --- rate it when it ends: a small card over the page right after something is logged --------
// Movies and last episodes always ask; other episodes only while the show has no stars yet.
async function askRating(tabId, t, info) {
  const { askRating: on = true } = await chrome.storage.local.get("askRating");
  if (!on) return;
  const isMovie = t.kind === "movie";
  const ended = t.status === "finished";
  if (!isMovie && !ended && t.rating) return;
  await chrome.tabs.sendMessage(tabId, {
    type: "rateNow", key: t.key, name: t.meta?.name || t.rawTitle, poster: t.meta?.poster || null,
    rating: t.rating ?? null, label: isMovie ? "Movie logged" : ended ? "Finished the show" : `S${info.season ?? 1} E${info.episode} logged`,
    ask: isMovie ? "How was it?" : ended ? "How was the whole show?" : "How's the show so far?",
  }, { frameId: 0 });
}

const CATALOGUE_MAX = 8000;
async function mergeSite(msg) {
  const { catalogue = {} } = await chrome.storage.local.get("catalogue");
  const now = Date.now();
  for (const [k, v] of Object.entries(msg.titles || {})) catalogue[k] = { ...v, seenAt: now };
  let keys = Object.keys(catalogue);
  if (keys.length > CATALOGUE_MAX) {
    keys.sort((a, b) => catalogue[a].seenAt - catalogue[b].seenAt);
    for (const k of keys.slice(0, keys.length - CATALOGUE_MAX)) delete catalogue[k];
  }
  const set = { catalogue, siteOrigin: msg.origin + "/" };
  if (msg.search) set.siteSearch = msg.search;
  await chrome.storage.local.set(set);
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === "siteSeen" && sender.tab && sender.frameId === 0) {
    mergeSite(msg).catch(e => console.warn("[watch-tracker] catalogue", e));
    return;
  }
  if (msg.type === "page" && sender.tab && sender.frameId === 0) {
    rememberPage(sender.tab.id, { info: msg.info, debug: msg.debug });
    return;
  }
  if (msg.type === "watched") {
    onWatched(msg, sender).then(t => reply({ ok: true, title: t })).catch(e => reply({ ok: false, error: String(e) }));
    return true; // answer comes later
  }
  if (msg.type === "logNow") {
    joinPlanned(msg.info).then(recordWatch).then(t => { enrichQuietly(t); reply({ ok: true, title: t }); })
      .catch(e => reply({ ok: false, error: String(e) }));
    return true;
  }
  if (msg.type === "enrich") {         // from the library: Get details, Search again, Fix match
    getTitle(msg.key)
      .then(t => t ? enrichOne(t, { manual: true, force: !!msg.force, link: msg.link || null }) : { ok: false, error: "Title not found." })
      .then(r => reply(r.skipped ? { ok: false, error: "No TMDB key saved yet. Add it on the Settings page." } : r))
      .catch(e => reply({ ok: false, error: explain(e) }));
    return true;
  }
  if (msg.type === "importHistory" && sender.tab && Array.isArray(msg.items)) {
    (async () => {
      const items = [];
      for (const it of msg.items.slice(0, 2000)) {
        if (!it?.name || typeof it.name !== "string") continue;
        const info = await joinPlanned({ rawTitle: it.name.slice(0, 120), key: slug(it.name) });
        items.push({ key: info.key, name: it.name.slice(0, 120), kind: ["movie", "series", "anime"].includes(it.kind) ? it.kind : "series",
          url: typeof it.url === "string" ? it.url : null, tags: (it.tags || []).filter(x => /^\d+x\d+$/.test(x)), count: +it.count || 0 });
      }
      const r = await importHistory(items);
      enrichAll().catch(() => {});
      return r;
    })().then(r => reply({ ok: true, ...r })).catch(e => reply({ ok: false, error: explain(e) }));
    return true;
  }
  if (msg.type === "rate" && sender.tab && typeof msg.key === "string") {
    const v = msg.rating == null ? null : Math.round(+msg.rating * 2) / 2;
    if (v != null && !(v >= 0.5 && v <= 5)) { reply({ ok: false }); return; }
    patchTitle(msg.key, { rating: v }).then(() => reply({ ok: true })).catch(() => reply({ ok: false }));
    return true;
  }
  if (msg.type === "checkEpisodes") {
    checkNewEpisodes().then(r => reply({ ok: true, ...r })).catch(e => reply({ ok: false, error: explain(e) }));
    return true;
  }
  if (msg.type === "enrichAll") {
    enrichAll(!!msg.manual).then(r => reply({ ok: true, ...r })).catch(e => reply({ ok: false, error: explain(e) }));
    return true;
  }
});
setupAlarm();
