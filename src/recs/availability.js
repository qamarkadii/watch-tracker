// availability.js — "is it on FaselPlus?"
// The extension doesn't look around the site by itself. While you browse FaselPlus normally, the content
// script notes the titles it sees in links (home page rows, categories, search results). A pick
// counts as "On FaselPlus" when its name matches one of those. Anything else gets an
// "Open on FaselPlus" button, which searches the site for it in the tab it opens.

export async function loadSiteInfo() {
  const { catalogue = {}, siteSearch = null, siteOrigin = null } =
    await chrome.storage.local.get(["catalogue", "siteSearch", "siteOrigin"]);
  return { catalogue, siteSearch, siteOrigin };
}

// Two names are the same title only when every word that matters is the same. "The Angry Birds
// Movie" = "Angry Birds", but never "The Angry Birds Movie 2", because this decides which film opens.
const FILLER = new Set(["the", "a", "an", "and", "movie", "film", "part", "chapter"]);
const NUMBERS = { ii: "2", iii: "3", iv: "4", vi: "6", vii: "7", viii: "8", ix: "9",
  two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9" };
const cache = new Map();
export function titleId(name) {
  name = String(name || "");
  if (cache.has(name)) return cache.get(name);
  const words = name.normalize("NFKD").toLowerCase()
    .replace(/[\u0300-\u036f\u064b-\u0655\u0640]/g, "").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .replace(/['’`]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => NUMBERS[w] || w);
  const main = words.filter(w => !FILLER.has(w));
  const id = (main.some(w => !/^\d+$/.test(w)) ? main : words).join(" ");
  if (cache.size > 20000) cache.clear();
  cache.set(name, id);
  return id;
}
export function sameTitle(a, b) { const x = titleId(a); return !!x && x === titleId(b); }

export function findOnSite(names, catalogue) {
  names = names.filter(Boolean);
  for (const n of names) {
    const k = n.toLowerCase().replace(/\s+/g, " ").trim();
    if (catalogue[k]) return catalogue[k];
  }
  for (const n of names) for (const k in catalogue) if (sameTitle(n, catalogue[k].name)) return catalogue[k];
  return null;
}

// Which link on a page is this title? links = [{ names: [...], text, url }] in page order.
// A link that shows a different year is another film with the same name (Dune 1984 / 2021).
export function pickLink({ names, year, kind = "movie" }, links) {
  const hits = links.filter(l => l.names.some(n => names.some(w => sameTitle(n, w))));
  if (!year || kind !== "movie") return hits[0] || null;   // a show's card may carry a later season's year
  const wanted = names.join(" ");
  const years = l => (String(l.text || "").match(/\b(19|20)\d{2}\b/g) || []).filter(y => !wanted.includes(y)).map(Number);
  return hits.find(l => years(l).some(y => Math.abs(y - year) <= 1)) || hits.find(l => !years(l).length) || null;
}

// A title's details page (/title/ID) and its player (/watch/ID) share the same number, but the site
// only opens the player through the play link on the details page: that link carries a code that
// belongs to your session, and without it you land on the home page. So a saved address is only used
// for its number and, for a show, which episode it was.
export function siteId(url) {
  try {
    const u = new URL(url), id = u.pathname.match(/^\/(?:title|watch)\/(\d+)/)?.[1];
    return id ? { id, episode: u.searchParams.get("episode_id"), page: `${u.origin}/title/${id}` } : null;
  } catch { return null; }
}

// Open a title on FaselPlus. The background finds the page (see "open a title" in background.js).
export function openOnSite({ names, url = null, year = null, kind = "movie", genres = [], key = null }) {
  return chrome.runtime.sendMessage({ type: "openOnSite", names: [...new Set(names.filter(Boolean))], url, year, kind, genres, key });
}

// Where "Search on FaselPlus" goes: the site's own search, if the extension has seen you use it.
export function searchLink(name, { siteSearch, siteOrigin }) {
  if (siteSearch) return siteSearch.replace("{q}", encodeURIComponent(name));
  return null;
}

export function homeLink({ siteOrigin }) {
  return siteOrigin || "https://faselplus.ac/";
}

// What to look for, from a title in the library.
export const openWhat = t => ({ key: t.key, names: [t.meta?.name, t.rawTitle], url: t.url, kind: t.kind,
  year: t.meta?.year || t.year || null, genres: t.meta?.genres || [] });
