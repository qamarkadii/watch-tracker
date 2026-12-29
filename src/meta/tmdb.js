// tmdb.js — free TMDB API for movies and TV shows.
// Needs your own token, saved on the Settings page (never in the code).
// "This product uses the TMDB API but is not endorsed or certified by TMDB."
const API = "https://api.themoviedb.org/3";
export const IMG = "https://image.tmdb.org/t/p/w342";
export const BACKDROP = "https://image.tmdb.org/t/p/w1280";

export async function getToken() {
  const { tmdbToken } = await chrome.storage.local.get("tmdbToken");
  return (tmdbToken || "").trim();
}

// Accepts the long "API Read Access Token" (preferred) or the short v3 "API Key".
async function call(path, params = {}, token) {
  token = token ?? await getToken();
  if (!token) throw new Error("No TMDB key yet. Add it on the Settings page.");
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== "") url.searchParams.set(k, v);
  const headers = { Accept: "application/json" };
  if (/^[0-9a-f]{32}$/i.test(token)) url.searchParams.set("api_key", token);
  else headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers });
  if (res.status === 401) throw new Error("TMDB says the key is wrong. Check it on the Settings page.");
  if (res.status === 429) { await new Promise(r => setTimeout(r, 2000)); return call(path, params, token); }
  if (!res.ok) throw new Error(`TMDB error ${res.status}`);
  return res.json();
}

export async function testToken(token) {
  const r = await call("/authentication", {}, token);
  return !!r.success;
}

// kind: "movie" | "series" | anything else (searches both)
export async function search(query, kind, year) {
  const out = [];
  const wantTv = kind !== "movie", wantMovie = kind === "movie" || kind === "unknown";
  if (wantTv) {
    const r = await call("/search/tv", { query, first_air_date_year: year, include_adult: "false", language: "en-US" });
    for (const x of r.results || []) out.push({
      source: "tmdb", type: "tv", id: x.id, names: [x.name, x.original_name].filter(Boolean),
      year: x.first_air_date ? +x.first_air_date.slice(0, 4) : null,
      popularity: x.popularity || 0, isAnime: (x.genre_ids || []).includes(16) && x.original_language === "ja",
    });
  }
  if (wantMovie) {
    const r = await call("/search/movie", { query, year, include_adult: "false", language: "en-US" });
    for (const x of r.results || []) out.push({
      source: "tmdb", type: "movie", id: x.id, names: [x.title, x.original_title].filter(Boolean),
      year: x.release_date ? +x.release_date.slice(0, 4) : null,
      popularity: x.popularity || 0, isAnime: (x.genre_ids || []).includes(16) && x.original_language === "ja",
    });
  }
  return out;
}

// One call gets details, keywords and TMDB's own recommendations.
export async function details(type, id) {
  const d = await call(`/${type}/${id}`, { append_to_response: "keywords,recommendations", language: "en-US" });
  const keywords = (d.keywords?.results || d.keywords?.keywords || []).map(k => k.name);
  const last = d.last_episode_to_air;
  const next = d.next_episode_to_air;
  return {
    v: 2,
    name: d.name || d.title,
    poster: d.poster_path ? IMG + d.poster_path : null,
    backdrop: d.backdrop_path ? BACKDROP + d.backdrop_path : null,
    vote: d.vote_average ? Math.round(d.vote_average * 10) / 10 : null,
    yearEnd: +(d.last_air_date || "").slice(0, 4) || null,
    seasons: (d.seasons || []).filter(x => x.season_number > 0 && x.episode_count > 0)
      .map(x => ({ n: x.season_number, count: x.episode_count, name: x.name })),
    numberOfSeasons: d.number_of_seasons ?? null,
    runtime: type === "tv" ? (d.episode_run_time?.[0] || last?.runtime || null) : (d.runtime || null),
    nextAir: next ? { tag: `${next.season_number}x${next.episode_number}`, date: next.air_date || null } : null,
    year: +(d.first_air_date || d.release_date || "").slice(0, 4) || null,
    genres: (d.genres || []).map(g => g.name),
    tags: keywords.slice(0, 30),
    overview: d.overview || "",
    totalEpisodes: d.number_of_episodes ?? null,
    ended: type === "tv" ? /ended|canceled/i.test(d.status || "") : true,
    lastEpisode: last ? `${last.season_number}x${last.episode_number}` : null,
    link: `https://www.themoviedb.org/${type}/${id}`,
    // A movie that is part of a series (Harry Potter, Avengers…): TMDB calls it a collection.
    collection: d.belongs_to_collection ? { id: d.belongs_to_collection.id, name: d.belongs_to_collection.name } : null,
    recs: (d.recommendations?.results || []).slice(0, 15).map(x => ({
      source: "tmdb", type: x.media_type || (type === "movie" ? "movie" : "tv"),
      id: x.id, name: x.name || x.title,
      poster: x.poster_path ? IMG + x.poster_path : null,
      genreIds: x.genre_ids || [], popularity: x.popularity || 0, adult: !!x.adult,
    })),
  };
}

// Every film in a movie series, oldest first.
export async function collection(id) {
  const c = await call(`/collection/${id}`, { language: "en-US" });
  const parts = (c.parts || [])
    .filter(p => !p.adult)
    .map(p => ({ id: p.id, name: p.title, date: p.release_date || "", year: +(p.release_date || "").slice(0, 4) || null,
                 poster: p.poster_path ? IMG + p.poster_path : null, genreIds: p.genre_ids || [] }))
    .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
  return { id: c.id, name: (c.name || "").replace(/\s+collection$/i, ""), poster: c.poster_path ? IMG + c.poster_path : null,
           backdrop: c.backdrop_path ? BACKDROP + c.backdrop_path : null, parts };
}

// Episode names and dates for one season (title page).
export async function season(tvId, n) {
  const d = await call(`/tv/${tvId}/season/${n}`, { language: "en-US" });
  return (d.episodes || []).map(e => ({ n: e.episode_number, name: e.name || `Episode ${e.episode_number}`,
    date: e.air_date || null, runtime: e.runtime || null }));
}

// New releases in a date range (calendar). Most popular first, no adult titles.
// Any movie or show by name, for the library's search box (best match first, as TMDB ranks them).
export async function findAnything(query) {
  const d = await call("/search/multi", { query, include_adult: "false", language: "en-US", page: 1 });
  return (d.results || []).filter(x => (x.media_type === "movie" || x.media_type === "tv") && !x.adult).map(x => {
    const date = x.release_date || x.first_air_date || null;
    return { source: "tmdb", type: x.media_type, id: x.id, name: x.title || x.name, date, year: date ? +date.slice(0, 4) : null,
      poster: x.poster_path ? IMG + x.poster_path : null, genreIds: x.genre_ids || [],
      isAnime: x.media_type === "tv" && (x.genre_ids || []).includes(16) && x.original_language === "ja" };
  });
}

export async function discover(kind, from, to) {
  const movie = kind === "movie";
  const d = await call(`/discover/${movie ? "movie" : "tv"}`, {
    language: "en-US", include_adult: "false", sort_by: "popularity.desc", page: 1,
    ...(movie ? { "primary_release_date.gte": from, "primary_release_date.lte": to, "vote_count.gte": 0 }
              : { "first_air_date.gte": from, "first_air_date.lte": to }),
  });
  return (d.results || []).filter(x => !x.adult && (x.poster_path || x.popularity > 20)).map(x => ({
    source: "tmdb", type: movie ? "movie" : "tv", id: x.id, name: x.title || x.name,
    date: (movie ? x.release_date : x.first_air_date) || null, poster: x.poster_path ? IMG + x.poster_path : null,
    genreIds: x.genre_ids || [], popularity: x.popularity || 0, overview: x.overview || "",
    lang: x.original_language || "",
  }));
}
