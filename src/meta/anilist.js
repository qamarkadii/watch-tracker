// anilist.js — free AniList GraphQL API for anime. No key needed.
// Limit is 90 requests a minute (30 while their API is degraded), so every call waits its turn,
// at least 2.5 seconds apart.
const URL_ = "https://graphql.anilist.co";
const GAP_MS = 2500;
let queue = Promise.resolve();
let lastCall = 0;

const FIELDS = `id isAdult title { romaji english native } synonyms episodes status seasonYear format
  genres tags { name rank } coverImage { large } bannerImage siteUrl averageScore duration
  description(asHtml: false) endDate { year } nextAiringEpisode { episode airingAt }
  recommendations(perPage: 15, sort: RATING_DESC) { nodes { mediaRecommendation {
    id isAdult title { romaji english } genres coverImage { large } popularity } } }`;

function gql(query, variables) {
  const run = async () => {
    const wait = lastCall + GAP_MS - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastCall = Date.now();
    const res = await fetch(URL_, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 429) {
      const after = +(res.headers.get("Retry-After") || 60);
      await new Promise(r => setTimeout(r, after * 1000));
      lastCall = Date.now();
      return run();
    }
    const json = await res.json();
    if (json.errors?.length && !json.data) throw new Error(`AniList: ${json.errors[0].message}`);
    return json.data;
  };
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

function shape(m) {
  return {
    source: "anilist", type: "anime", id: m.id,
    names: [m.title?.english, m.title?.romaji, m.title?.native, ...(m.synonyms || [])].filter(Boolean),
    year: m.seasonYear || null, raw: m,
  };
}

export async function search(query) {
  const d = await gql(`query ($q: String) { Page(perPage: 6) { media(search: $q, type: ANIME) { ${FIELDS} } } }`, { q: query });
  return (d?.Page?.media || []).filter(m => !m.isAdult).map(shape);
}

export async function byId(id) {
  const d = await gql(`query ($id: Int) { Media(id: $id, type: ANIME) { ${FIELDS} } }`, { id: +id });
  return d?.Media ? shape(d.Media) : null;
}

export function toMeta(m) {
  const next = m.nextAiringEpisode;
  return {
    v: 2,
    name: m.title?.english || m.title?.romaji,
    poster: m.coverImage?.large || null,
    backdrop: m.bannerImage || null,
    vote: m.averageScore ? m.averageScore / 10 : null,
    year: m.seasonYear || null,
    yearEnd: m.endDate?.year || null,
    seasons: m.episodes ? [{ n: 1, count: m.episodes }] : [],
    numberOfSeasons: 1,
    runtime: m.duration || null,
    nextAir: next ? { tag: `1x${next.episode}`, date: new Date(next.airingAt * 1000).toISOString().slice(0, 10) } : null,
    genres: m.genres || [],
    tags: (m.tags || []).filter(t => t.rank >= 60).map(t => t.name).slice(0, 30),
    overview: (m.description || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
    totalEpisodes: m.episodes ?? null,
    ended: m.status === "FINISHED",
    lastEpisode: next && next.episode > 1 ? `1x${next.episode - 1}` : (m.episodes ? `1x${m.episodes}` : null),
    link: m.siteUrl || `https://anilist.co/anime/${m.id}`,
    recs: (m.recommendations?.nodes || []).map(n => n.mediaRecommendation).filter(Boolean).map(r => ({
      source: "anilist", type: "anime", id: r.id, name: r.title?.english || r.title?.romaji,
      poster: r.coverImage?.large || null, genres: r.genres || [], popularity: r.popularity || 0, adult: !!r.isAdult,
    })),
  };
}

// Next episodes of one anime (calendar).
export async function upcoming(id) {
  const d = await gql(`query ($id: Int) { Media(id: $id, type: ANIME) { airingSchedule(notYetAired: true, perPage: 12) { nodes { episode airingAt } } } }`, { id: +id });
  return (d?.Media?.airingSchedule?.nodes || []).map(n => ({ episode: n.episode, at: n.airingAt * 1000 }));
}

// Anime starting in a season (calendar's new releases). season: WINTER | SPRING | SUMMER | FALL
export async function seasonAnime(season, year) {
  const d = await gql(`query ($s: MediaSeason, $y: Int) { Page(perPage: 25) { media(season: $s, seasonYear: $y, type: ANIME, sort: POPULARITY_DESC, isAdult: false) {
    id title { romaji english } coverImage { large } genres popularity format startDate { year month day } nextAiringEpisode { episode airingAt } } } }`, { s: season, y: year });
  return (d?.Page?.media || []).filter(m => m.format !== "MUSIC").map(m => ({
    source: "anilist", type: "anime", id: m.id, name: m.title?.english || m.title?.romaji, poster: m.coverImage?.large || null,
    genres: m.genres || [], popularity: m.popularity || 0, format: m.format,
    date: m.startDate?.year && m.startDate?.month && m.startDate?.day ? `${m.startDate.year}-${String(m.startDate.month).padStart(2, "0")}-${String(m.startDate.day).padStart(2, "0")}` : null,
  }));
}
