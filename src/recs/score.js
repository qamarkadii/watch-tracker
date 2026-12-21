// score.js — picks what to watch next from your own stars. No network: it uses the
// recommendations TMDB and AniList already gave for the titles in your library.
import { normGenres, genresFromTmdbIds } from "./genres.js";

// How much one title in your library counts: 5 stars = +2 ... 1 star = -2.
// Not rated yet: watching or finished counts a little (+0.5); dropped counts against (-1).
export function weightOf(t) {
  if (t.rating) return t.rating - 3;
  if (t.status === "dropped") return -1;
  return 0.5;
}

// Your taste: a weight per genre.
export function buildProfile(titles, hiddenRecs = []) {
  const p = {};
  for (const t of titles) {
    const w = weightOf(t);
    for (const g of normGenres(t.meta?.genres)) p[g] = (p[g] || 0) + w;
  }
  for (const h of hiddenRecs) for (const g of h.genres || []) p[g] = (p[g] || 0) - 0.5;
  return p;
}

export function cosine(profile, genres) {
  if (!genres.length) return 0;
  const norm = Math.sqrt(Object.values(profile).reduce((s, v) => s + v * v, 0)) || 1;
  const dot = genres.reduce((s, g) => s + (profile[g] || 0), 0);
  return dot / (norm * Math.sqrt(genres.length));
}

export function recKey(r) { return `${r.source}:${r.type}:${r.id}`; }

function inLibrary(r, titles) {
  return titles.some(t =>
    (t.match && t.match.source === r.source && t.match.id === r.id) ||
    (t.meta?.name && r.name && t.meta.name.toLowerCase() === r.name.toLowerCase()) ||
    (r.name && t.rawTitle.toLowerCase() === r.name.toLowerCase()));
}

/**
 * @returns [{ key, source, type, id, name, poster, genres, score, because }]
 */
export function recommend(titles, { hidden = [], limit = 40 } = {}) {
  const hiddenKeys = new Set(hidden.map(h => h.key));
  const profile = buildProfile(titles, hidden);
  const pool = new Map();

  for (const t of titles) {
    const w = weightOf(t);
    if (w <= 0 || !t.meta?.recs?.length) continue;
    for (const r of t.meta.recs) {
      if (r.adult) continue;
      const key = recKey(r);
      if (hiddenKeys.has(key) || inLibrary(r, titles)) continue;
      const genres = r.genres ? normGenres(r.genres) : genresFromTmdbIds(r.genreIds);
      const c = pool.get(key) || { ...r, key, genres, support: 0, because: null, bestW: -1, popularity: r.popularity || 0 };
      c.support += w;
      if (w > c.bestW) { c.bestW = w; c.because = t.meta?.name || t.rawTitle; c.becauseRated = t.rating || null; }
      pool.set(key, c);
    }
  }

  const out = [...pool.values()].map(c => {
    const taste = cosine(profile, c.genres);
    const backed = Math.min(1, c.support / 3);           // recommended by several favourites
    const pop = Math.min(0.05, Math.log10(1 + c.popularity) / 60);
    return { ...c, score: +(0.6 * taste + 0.4 * backed + pop).toFixed(3) };
  });
  out.sort((a, b) => b.score - a.score);
  // Leave out picks that lean on genres you rated low.
  return out.filter(c => c.score > 0).slice(0, limit);

}
