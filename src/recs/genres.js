// genres.js — one shared list of genre names, so TMDB and AniList genres can be compared.
const TMDB_IDS = {
  28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary",
  18: "Drama", 10751: "Family", 14: "Fantasy", 36: "History", 27: "Horror", 10402: "Music",
  9648: "Mystery", 10749: "Romance", 878: "Sci-Fi", 10770: "TV Movie", 53: "Thriller", 10752: "War",
  37: "Western", 10759: "Action & Adventure", 10762: "Kids", 10763: "News", 10764: "Reality",
  10765: "Sci-Fi & Fantasy", 10766: "Soap", 10767: "Talk", 10768: "War & Politics",
};

const RENAME = { "science fiction": "Sci-Fi", "sci fi": "Sci-Fi", "slice of life": "Slice of Life" };

// "Action & Adventure" -> ["Action", "Adventure"]; "Science Fiction" -> ["Sci-Fi"]
export function normGenres(list) {
  const out = new Set();
  for (const g of list || []) {
    for (let part of String(g).split(/\s*&\s*/)) {
      part = part.trim();
      if (!part) continue;
      out.add(RENAME[part.toLowerCase()] || part.replace(/\b\w/g, c => c.toUpperCase()));
    }
  }
  return [...out];
}

export function genresFromTmdbIds(ids) {
  return normGenres((ids || []).map(id => TMDB_IDS[id]).filter(Boolean));
}
