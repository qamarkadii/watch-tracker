// calendar.js — what's coming: next episodes of what you watch, plus new movies, shows and anime.
// Everything is cached in storage for 12 hours so the calendar opens fast and asks TMDB/AniList little.
import * as tmdb from "../meta/tmdb.js";
import * as anilist from "../meta/anilist.js";
import { buildProfile, cosine } from "./score.js";
import { normGenres, genresFromTmdbIds } from "./genres.js";

const TTL = 12 * 3600 * 1000;
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export { iso };

async function cached(key, fn, ttl = TTL) {
  const { [key]: c } = await chrome.storage.local.get(key);
  if (c && Date.now() - c.at < ttl) return c.data;
  try {
    const data = await fn();
    await chrome.storage.local.set({ [key]: { at: Date.now(), data } });
    return data;
  } catch (e) {
    if (c) return c.data;
    throw e;
  }
}

// Next episodes for one title you follow.
async function episodesFor(t) {
  const m = t.meta || {};
  if (t.match?.source === "anilist") {
    if (m.ended && !m.nextAir) return [];
    const list = await cached(`cal:al:${t.match.id}`, () => anilist.upcoming(t.match.id));
    return list.map(x => ({ date: iso(new Date(x.at)), at: x.at, tag: `1x${x.episode}` }));
  }
  if (t.match?.source === "tmdb" && t.match.type === "tv" && m.nextAir) {
    const n = +m.nextAir.tag.split("x")[0];
    const eps = await cached(`cal:tv:${t.match.id}:${n}`, () => tmdb.season(t.match.id, n));
    const today = iso(new Date());
    return eps.filter(e => e.date && e.date >= today).map(e => ({ date: e.date, tag: `${n}x${e.n}`, epName: e.name }));
  }
  return [];
}

/**
 * Calls onUpdate(events) each time more arrives, so the page can draw as data comes in.
 * event: { date, at?, kind: "episode"|"movie"|"tv"|"anime", name, poster, tag?, key?, rec?, fit, onList }
 */
export async function loadCalendar(titles, { year, month, hidden = [] }, onUpdate) {
  const events = [];
  const push = list => { events.push(...list); onUpdate([...events]); };
  const profile = buildProfile(titles, hidden);
  const fitOf = genres => cosine(profile, genres) > 0.25;
  const planned = new Set(titles.filter(t => t.status === "plan").map(t => (t.meta?.name || t.rawTitle).toLowerCase()));
  const have = new Set(titles.map(t => `${t.match?.source}:${t.match?.id}`));
  const jobs = [];

  // 1. your shows and anime
  for (const t of titles.filter(t => (t.status === "watching" || t.status === "plan") && t.kind !== "movie" && t.match)) {
    jobs.push(episodesFor(t).then(list => push(list.map(e => ({
      ...e, kind: "episode", name: t.meta?.name || t.rawTitle, poster: t.meta?.poster || null, key: t.key, fit: true, onList: true,
    })))).catch(e => console.warn("[watch-tracker] calendar", t.rawTitle, e.message)));
  }

  // 2. new releases this month
  const from = iso(new Date(year, month, 1)), to = iso(new Date(year, month + 1, 0));
  const ym = `${year}-${month}`;
  const hasKey = !!(await tmdb.getToken());
  if (hasKey) for (const kind of ["movie", "tv"]) {
    jobs.push(cached(`cal:new:${kind}:${ym}`, () => tmdb.discover(kind, from, to)).then(list => push(list.filter(x => x.date).map(x => {
      const genres = genresFromTmdbIds(x.genreIds);
      const anime = kind === "tv" && x.lang === "ja" && x.genreIds.includes(16);
      return { date: x.date, kind: anime ? "anime" : kind, name: x.name, poster: x.poster, fit: fitOf(genres),
        onList: planned.has(x.name.toLowerCase()) || have.has(`tmdb:${x.id}`), rec: { ...x, genres } };
    }))).catch(e => console.warn("[watch-tracker] calendar new", kind, e.message)));
  }
  // anime starting this month (AniList seasons are 3 months)
  const season = ["WINTER", "WINTER", "SPRING", "SPRING", "SPRING", "SUMMER", "SUMMER", "SUMMER", "FALL", "FALL", "FALL", "WINTER"][month];
  const sYear = month === 11 ? year + 1 : year;
  jobs.push(cached(`cal:anime:${season}:${sYear}`, () => anilist.seasonAnime(season, sYear)).then(list => push(list
    .filter(x => x.date && x.date >= from && x.date <= to)
    .map(x => ({ date: x.date, kind: "anime", name: x.name, poster: x.poster, fit: fitOf(normGenres(x.genres)),
      onList: planned.has((x.name || "").toLowerCase()) || have.has(`anilist:${x.id}`), rec: { ...x, genres: normGenres(x.genres) } }))))
    .catch(e => console.warn("[watch-tracker] calendar anime", e.message)));

  await Promise.all(jobs);
  return events;
}
