// match.js — links each title in your library to TMDB (movies, shows) or AniList (anime),
// then keeps its poster, genres and episode count up to date.
import * as tmdb from "./tmdb.js";
import * as anilist from "./anilist.js";
import { getTitle, putTitle } from "../db.js";
import { titleId } from "../recs/availability.js";

const STALE_MS = 30 * 24 * 3600 * 1000; // refresh details after 30 days
const SURE = 0.8;                         // below this, the title goes to "Needs a match"
export const META_V = 2;                  // bump when details gain new fields, so old ones refresh

// --- comparing names --------------------------------------------------------------------
export function norm(s) {
  return (s || "").normalize("NFKC").toLowerCase()
    .replace(/[أإآٱ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\bthe\b/g, " ")
    .replace(/\s+/g, " ").trim();
}

// The part number in a name: "Frozen II" and "Frozen 2" -> "2", "Frozen" -> "". Years don't count.
const partNumber = s => (titleId(s).match(/(?<!\S)\d{1,3}(?!\S)/g) || []).filter(n => n !== "1").join();

export function similarity(a, b) {
  const otherPart = partNumber(a) !== partNumber(b);
  a = norm(a); b = norm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length > 3 && b.length > 3 && (a.includes(b) || b.includes(a))) {
    // "Dark" inside "Dark Matter" is only a partial match: score by how much of the name is covered.
    const [short, long] = a.length < b.length ? [a, b] : [b, a];
    return Math.min(otherPart ? 0.7 : 1, 0.6 + 0.4 * (short.length / long.length));   // a sequel is never a sure match
  }
  const A = new Set(a.split(" ")), B = new Set(b.split(" "));
  const inter = [...A].filter(x => B.has(x)).length;
  return inter / new Set([...A, ...B]).size;   // share of words in common
}

export function score(rawTitle, year, cand) {
  let best = Math.max(0, ...cand.names.map(n => similarity(rawTitle, n)));
  if (year && cand.year) best += year === cand.year ? 0.1 : (Math.abs(year - cand.year) > 1 ? -0.1 : 0);
  return Math.min(1, best);
}

function pickBest(rawTitle, year, cands) {
  let best = null;
  for (const c of cands) {
    const s = score(rawTitle, year, c) + Math.min(0.05, (c.popularity || 0) / 2000);
    if (!best || s > best.s) best = { c, s };
  }
  return best;
}

// --- finding a match --------------------------------------------------------------------
async function findCandidates(t) {
  const out = [];
  if (t.kind === "anime") {
    out.push(...await anilist.search(t.rawTitle).catch(() => []));
    if (!out.length) out.push(...await tmdb.search(t.rawTitle, "series", t.year).catch(() => []));
  } else {
    out.push(...await tmdb.search(t.rawTitle, t.kind, t.year));
  }
  return out;
}

export async function findMatch(t) {
  const cands = await findCandidates(t);
  let best = pickBest(t.rawTitle, t.year, cands);
  // A Japanese animated show on TMDB is anime: AniList has better data for it.
  if (best && best.c.source === "tmdb" && best.c.isAnime) {
    const ani = await anilist.search(best.c.names[0]).catch(() => []);
    const b2 = pickBest(best.c.names[0], best.c.year, ani);
    if (b2 && b2.s >= SURE) best = { c: b2.c, s: Math.max(best.s, b2.s) };
  }
  if (!best) return { match: null, confidence: 0 };
  return { match: { source: best.c.source, type: best.c.type, id: best.c.id }, confidence: +Math.min(1, best.s).toFixed(2) };
}

// Paste a link from themoviedb.org or anilist.co to fix a wrong match by hand.
export function matchFromLink(link) {
  let m = (link || "").match(/themoviedb\.org\/(tv|movie)\/(\d+)/i);
  if (m) return { source: "tmdb", type: m[1].toLowerCase(), id: +m[2] };
  m = (link || "").match(/anilist\.co\/anime\/(\d+)/i);
  if (m) return { source: "anilist", type: "anime", id: +m[1] };
  return null;
}

async function fetchMeta(match) {
  if (match.source === "anilist") {
    const a = await anilist.byId(match.id);
    return a ? anilist.toMeta(a.raw) : null;
  }
  return tmdb.details(match.type, match.id);
}

// --- finished by episode count ----------------------------------------------------------
export function reachedEnd(t) {
  const m = t.meta;
  if (!m || !m.ended || t.kind === "movie" || !t.seen?.length) return false;
  if (m.lastEpisode && t.seen.includes(m.lastEpisode)) return true;
  if (t.match?.source === "anilist" && m.totalEpisodes) {
    const maxEp = Math.max(...t.seen.map(s => +s.split("x")[1]));
    return maxEp >= m.totalEpisodes;
  }
  return false;
}

// --- the one function the rest of the extension calls ------------------------------------
// force: look again even if already matched (used by "Search again").
export async function enrich(key, { force = false, link = null, refreshAfterMs = null } = {}) {
  const t = await getTitle(key);
  if (!t) return null;
  if (link) {
    const m = matchFromLink(link);
    if (!m) throw new Error("That link isn't a themoviedb.org or anilist.co title page.");
    t.match = m; t.matchConfidence = 1; t.needsMatch = false; t.matchedBy = "hand";
    if (m.source === "anilist") t.kind = "anime";
    t.meta = null;
  } else if (!t.match || force) {
    if (t.matchedBy === "hand" && !force) return t;
    const { match, confidence } = await findMatch(t);
    t.matchConfidence = confidence;
    if (match && confidence >= SURE) {
      t.match = match; t.needsMatch = false; t.matchedBy = "auto"; t.meta = null;
      if (match.source === "anilist") t.kind = "anime";
    } else {
      t.needsMatch = true;
      t.matchTried = Date.now();
      await putTitle(t);
      return t;
    }
  }
  const old = t.meta && t.meta.v !== META_V; // saved by an older version
  const maxAge = refreshAfterMs ?? STALE_MS;
  if (t.match && (!t.meta || old || Date.now() - (t.meta.fetchedAt || 0) > maxAge)) {
    const meta = await fetchMeta(t.match);
    if (meta) t.meta = { ...meta, fetchedAt: Date.now() };
  }
  if (t.meta?.collection) await saveCollection(t.meta.collection.id).catch(e => console.warn("[watch-tracker] series", e.message));
  if (t.status === "watching" && reachedEnd(t)) { t.status = "finished"; t.autoFinished = Date.now(); }
  if (t.year == null && t.meta?.year) t.year = t.meta.year;
  await putTitle(t);
  return t;
}

// --- movie series (TMDB collections), cached for 30 days in storage key "collections" ------
export async function saveCollection(id, { force = false } = {}) {
  const { collections = {} } = await chrome.storage.local.get("collections");
  const have = collections[id];
  if (have && !force && Date.now() - (have.fetchedAt || 0) < STALE_MS) return have;
  const c = await tmdb.collection(id);
  collections[id] = { ...c, fetchedAt: Date.now() };
  await chrome.storage.local.set({ collections });
  return collections[id];
}

export { fetchMeta };
