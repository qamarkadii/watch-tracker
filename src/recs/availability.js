// availability.js — "is it on FaselPlus?"
// The extension never crawls the site. Instead, while you browse FaselPlus normally, the content
// script notes the titles it sees in links (home page rows, categories, search results). A pick
// counts as "On FaselPlus" when its name matches one of those. Anything else gets a
// "Search on FaselPlus" button.
import { similarity } from "../meta/match.js";

export async function loadSiteInfo() {
  const { catalogue = {}, siteSearch = null, siteOrigin = null } =
    await chrome.storage.local.get(["catalogue", "siteSearch", "siteOrigin"]);
  return { catalogue, siteSearch, siteOrigin };
}

// Exact name first, then a close match (90%+).
export function findOnSite(names, catalogue) {
  const keys = Object.keys(catalogue);
  for (const n of names.filter(Boolean)) {
    const k = n.toLowerCase().replace(/\s+/g, " ").trim();
    if (catalogue[k]) return catalogue[k];
  }
  let best = null;
  for (const n of names.filter(Boolean)) {
    for (const k of keys) {
      const s = similarity(n, catalogue[k].name);
      if (s >= 0.9 && (!best || s > best.s)) best = { s, entry: catalogue[k] };
    }
  }
  return best ? best.entry : null;
}

// Where "Search on FaselPlus" goes: the site's own search, if the extension has seen you use it.
export function searchLink(name, { siteSearch, siteOrigin }) {
  if (siteSearch) return siteSearch.replace("{q}", encodeURIComponent(name));
  return null;
}

export function homeLink({ siteOrigin }) {
  return siteOrigin || "https://faselplus.ac/";
}
