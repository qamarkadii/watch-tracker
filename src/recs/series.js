// series.js — movie series (Harry Potter, Avengers…): how far you are and which film is next.
import { genresFromTmdbIds } from "./genres.js";
import { sameTitle } from "./availability.js";

function watchedPart(part, titles) {
  return titles.find(t =>
    t.status === "finished" &&
    (t.match?.source === "tmdb" && t.match.type === "movie" ? t.match.id === part.id
      : t.kind === "movie" && sameTitle(t.meta?.name || t.rawTitle, part.name)));
}

/**
 * One entry per series you've watched at least one film of.
 * @returns [{ id, name, poster, parts: [{...part, watched, released, isNext}], watched, total, next }]
 */
export function seriesProgress(titles, collections) {
  const ids = new Set(titles.map(t => t.meta?.collection?.id).filter(Boolean));
  const today = new Date().toISOString().slice(0, 10);
  const out = [];
  for (const id of ids) {
    const c = collections[id];
    if (!c?.parts?.length) continue;
    let next = null;
    const parts = c.parts.map(p => {
      const w = watchedPart(p, titles);
      const released = !!p.date && p.date <= today;
      return { ...p, watched: !!w, rating: w?.rating ?? null, released };
    });
    for (const p of parts) if (!p.watched && p.released) { next = p; p.isNext = true; break; }
    const released = parts.filter(p => p.released);
    out.push({
      id, name: c.name, poster: c.poster || parts[0]?.poster || null, parts,
      watched: parts.filter(p => p.watched).length, total: released.length, next,
      done: released.length > 0 && released.every(p => p.watched),
    });
  }
  // Unfinished series first, then by how far along you are.
  return out.sort((a, b) => (a.done - b.done) || (b.watched / b.total) - (a.watched / a.total));
}

// "Next in the series" picks for the For you tab.
export function nextInSeries(titles, collections) {
  return seriesProgress(titles, collections).filter(s => s.next).map(s => ({
    key: `tmdb:movie:${s.next.id}`, source: "tmdb", type: "movie", id: s.next.id,
    name: s.next.name, poster: s.next.poster, genres: genresFromTmdbIds(s.next.genreIds),
    score: 2, series: s.name,
    because: `Next in ${s.name} (${s.watched} of ${s.total} watched)`, becauseRated: null,
  }));
}
