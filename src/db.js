// db.js — everything is kept in chrome.storage.local on this laptop.
// Layout:  schemaVersion: 1
//          "t:<key>": one title  { key, rawTitle, kind, status, rating, seen[], lastSeen, lastAt, ... }
//          log: last 2000 watch events
export const SCHEMA_VERSION = 1;
const PREFIX = "t:";
const LOG_MAX = 2000;

export function slug(s) {
  return (s || "").normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "unknown";
}

export async function ensureSchema() {
  const { schemaVersion } = await chrome.storage.local.get("schemaVersion");
  if (!schemaVersion) await chrome.storage.local.set({ schemaVersion: SCHEMA_VERSION });
}

export async function getTitle(key) {
  const k = PREFIX + key;
  const r = await chrome.storage.local.get(k);
  return r[k] || null;
}

export async function putTitle(t) {
  await chrome.storage.local.set({ [PREFIX + t.key]: t });
  return t;
}

export async function getAll() {
  const all = await chrome.storage.local.get(null);
  return Object.entries(all).filter(([k]) => k.startsWith(PREFIX)).map(([, v]) => v);
}

export async function patchTitle(key, patch) {
  const t = await getTitle(key);
  if (!t) return null;
  Object.assign(t, patch, { updatedAt: Date.now() });
  return putTitle(t);
}

export async function removeTitle(key) {
  await chrome.storage.local.remove(PREFIX + key);
}

function newTitle(info) {
  const now = Date.now();
  return {
    key: info.key, rawTitle: info.rawTitle, kind: info.kind, year: info.year ?? null,
    status: "watching", rating: null,
    seen: [], lastSeen: null, lastAt: now, firstAt: now, url: info.url || null,
    match: null, meta: null, updatedAt: now,
  };
}

// Make sure a title exists (used when rating something before it's logged).
export async function ensureTitle(info) {
  await ensureSchema();
  return (await getTitle(info.key)) || putTitle(newTitle(info));
}

// Called when a video passed 90%, or when the popup's "Log this now" is pressed.
export async function recordWatch(info) {
  await ensureSchema();
  const t = (await getTitle(info.key)) || newTitle(info);
  const now = Date.now();
  if (info.episode != null) {
    const tag = `${info.season ?? 1}x${info.episode}`;
    if (!t.seen.includes(tag)) t.seen.push(tag);
    t.lastSeen = tag;
    if (t.status === "dropped" || t.status === "plan") t.status = "watching";
    if (info.isFinal) t.status = "finished";
  } else {
    t.status = "finished";             // a movie is done once watched
  }
  if (t.kind === "movie" && info.kind !== "movie") t.kind = info.kind;
  t.lastAt = now;
  t.updatedAt = now;
  t.url = info.url || t.url;
  await putTitle(t);

  const { log = [] } = await chrome.storage.local.get("log");
  log.push({ key: t.key, season: info.season ?? null, episode: info.episode ?? null, at: now });
  await chrome.storage.local.set({ log: log.slice(-LOG_MAX) });
  return t;
}

// Backup = your titles and log only. The TMDB key is left out on purpose.
export async function exportAll() {
  const all = await chrome.storage.local.get(null);
  const out = {};
  for (const [k, v] of Object.entries(all)) {
    if (k === "schemaVersion" || k === "log" || k === "hiddenRecs" || k.startsWith(PREFIX)) out[k] = v;
  }
  return out;
}

// Merge a backup back in: same keys are overwritten with the backup's copy.
export async function importAll(obj) {
  if (!obj || typeof obj !== "object" || !obj.schemaVersion) throw new Error("This doesn't look like a Watch Tracker backup.");
  if (obj.schemaVersion > SCHEMA_VERSION) throw new Error("This backup is from a newer version.");
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === "schemaVersion" || k === "log" || k === "hiddenRecs" || k.startsWith(PREFIX)) clean[k] = v;
  }
  await chrome.storage.local.set(clean);
  return Object.keys(clean).filter(k => k.startsWith(PREFIX)).length;
}

// --- episodes -------------------------------------------------------------------------------
export function parseTag(tag) { const [s, e] = String(tag).split("x").map(Number); return { s, e }; }

// The episode after the last one you saw, using the season sizes from TMDB/AniList if known.
export function nextEpisodeTag(t) {
  const seasons = t.meta?.seasons || [];
  if (!t.lastSeen) return seasons.length ? `${seasons[0].n}x1` : "1x1";
  const { s, e } = parseTag(t.lastSeen);
  const cur = seasons.find(x => x.n === s);
  if (cur && e >= cur.count) {
    const nxt = seasons.find(x => x.n > s);
    return nxt ? `${nxt.n}x1` : null;          // that was the last episode there is
  }
  return `${s}x${e + 1}`;
}

function sortTags(tags) {
  return [...tags].sort((a, b) => { const A = parseTag(a), B = parseTag(b); return A.s - B.s || A.e - B.e; });
}

// Tick or untick one episode by hand (title page, "+" on a card).
export async function setSeen(key, tag, on) {
  const t = await getTitle(key);
  if (!t) return null;
  const set = new Set(t.seen || []);
  if (on) set.add(tag); else set.delete(tag);
  t.seen = sortTags(set);
  t.lastSeen = t.seen.at(-1) || null;
  if (on) {
    t.lastAt = Date.now();
    if (t.status === "plan" || t.status === "dropped") t.status = "watching";
    const { log = [] } = await chrome.storage.local.get("log");
    const { s, e } = parseTag(tag);
    log.push({ key, season: s, episode: e, at: Date.now(), byHand: true });
    await chrome.storage.local.set({ log: log.slice(-LOG_MAX) });
  }
  t.updatedAt = Date.now();
  return putTitle(t);
}

// --- plan to watch --------------------------------------------------------------------------
// item: { name, type: "movie"|"tv"|"anime", source, id, poster, genres }
export async function addPlanned(item) {
  await ensureSchema();
  const key = slug(item.name);
  const have = await getTitle(key);
  if (have) {
    if (have.status !== "plan" && have.status !== "dropped") return have;   // already watching/finished
    have.status = "plan"; have.updatedAt = Date.now();
    return putTitle(have);
  }
  const now = Date.now();
  return putTitle({
    key, rawTitle: item.name, kind: item.type === "tv" ? "series" : item.type, year: null,
    status: "plan", rating: null, seen: [], lastSeen: null, lastAt: null, firstAt: now, plannedAt: now, url: null,
    match: item.id ? { source: item.source, type: item.type === "anime" ? "anime" : item.type, id: item.id } : null,
    matchedBy: item.id ? "auto" : null, meta: null, updatedAt: now,
  });
}

// --- import from FaselPlus's own watch history page -----------------------------------------
// items: [{ key, name, kind: "movie"|"series"|"anime", url, tags: ["4x14", ...], count }]
// Movies become Finished. Shows join or start as Watching with the episodes the page showed;
// when the page didn't show episode numbers, only the count is kept (importedEpisodes).
// Nothing goes into the watch log, so stats by month aren't filled with one day of imports.
export async function importHistory(items) {
  await ensureSchema();
  const now = Date.now();
  let added = 0, updated = 0;
  for (const [i, it] of items.entries()) {
    const have = await getTitle(it.key);
    const t = have || { ...newTitle({ key: it.key, rawTitle: it.name, kind: it.kind, url: it.url }), lastAt: now - (i + 1) * 1000, imported: now };
    if (it.kind === "movie") {
      if (t.status !== "finished") t.status = "finished";
    } else {
      const set = new Set([...(t.seen || []), ...(it.tags || [])]);
      t.seen = sortTags(set);
      t.lastSeen = t.seen.at(-1) || t.lastSeen || null;
      if (!it.tags?.length && it.count) t.importedEpisodes = Math.max(t.importedEpisodes || 0, it.count);
      if (!have || t.status === "plan") t.status = "watching";
    }
    t.url = t.url || it.url || null;
    t.updatedAt = now;
    await putTitle(t);
    have ? updated++ : added++;
  }
  return { added, updated };
}

// Episodes seen, counting ones imported without numbers.
export function episodesSeen(t) {
  return Math.max(t.seen?.length || 0, t.importedEpisodes || 0);
}

// Tick or untick many episodes at once ("Select all" on a season or the whole show).
// No log entries: these are usually episodes watched in the past, so they don't belong in this month's stats.
export async function setSeenMany(key, tags, on) {
  const t = await getTitle(key);
  if (!t) return null;
  const set = new Set(t.seen || []);
  for (const tag of tags) on ? set.add(tag) : set.delete(tag);
  t.seen = sortTags(set);
  t.lastSeen = t.seen.at(-1) || null;
  if (on && (t.status === "plan" || t.status === "dropped")) t.status = "watching";
  if (on && !t.lastAt) t.lastAt = Date.now();
  t.updatedAt = Date.now();
  return putTitle(t);
}

// Every episode that has aired, from the season sizes (capped at the latest aired episode).
export function allAiredTags(t) {
  const m = t.meta || {};
  const cap = m.lastEpisode ? parseTag(m.lastEpisode) : null;
  const out = [];
  for (const s of m.seasons || []) {
    if (cap && s.n > cap.s) continue;
    const max = cap && s.n === cap.s ? Math.min(s.count, cap.e) : s.count;
    for (let e = 1; e <= max; e++) out.push(`${s.n}x${e}`);
  }
  return out;
}
