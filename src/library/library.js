// library.js — the library page: home (watching, library, movie series, For you),
// a title page (#title=key), a movie series page (#series=id) and stats (#stats).
import { getAll, getTitle, patchTitle, removeTitle, setSeen, nextEpisodeTag, addPlanned, parseTag, episodesSeen, setSeenMany, allAiredTags } from "../db.js";
import { el, tickSvg, pop, starsEl, fmtRating, posterEl, backdropEl, bannerEl, barEl, segmented, epLabel, hours, dayLabel, agoLabel, KIND } from "../ui.js";
import { recommend } from "../recs/score.js";
import { normGenres, genresFromTmdbIds } from "../recs/genres.js";
import { loadSiteInfo, findOnSite, openOnSite, openWhat, sameTitle } from "../recs/availability.js";
import { seriesProgress, nextInSeries } from "../recs/series.js";
import { season as tmdbSeason, findAnything, getToken } from "../meta/tmdb.js";
import { loadCalendar, iso } from "../recs/calendar.js";

const view = document.getElementById("view");
const search = document.getElementById("search");
const toast = document.getElementById("toast");
let filter = "all";
let showAllPicks = false;
let quietUntil = 0;              // our own edits are drawn in place; skip the redraw they cause

document.getElementById("settings").onclick = () => chrome.runtime.openOptionsPage();
search.addEventListener("input", () => { if (location.hash) location.hash = ""; else render(true); });

// ------------------------------------------------------------------ helpers
const nameOf = t => t.meta?.name || t.rawTitle;
const isShow = t => t.kind !== "movie";
const DEFAULT_RUNTIME = { movie: 110, anime: 24, series: 40, unknown: 40 };

function stagger(nodes, step = 40) {
  nodes.forEach((n, i) => { n.classList.add("fadeup"); n.style.animationDelay = `${Math.min(i, 12) * step}ms`; });
  return nodes;
}
function showToast(text) {
  toast.textContent = text;
  toast.classList.add("show");
  clearTimeout(showToast.t);
  showToast.t = setTimeout(() => toast.classList.remove("show"), 2600);
}
async function quietly(fn) { quietUntil = Date.now() + 1500; return fn(); }

function yearsLine(t) {
  const m = t.meta || {};
  const y = m.year || t.year;
  const span = y ? (m.yearEnd && m.yearEnd !== y ? `${y}–${m.yearEnd}` : m.ended === false && isShow(t) ? `${y}–` : `${y}`) : "";
  const bits = [KIND[t.kind] || "Title", span];
  if (isShow(t) && m.numberOfSeasons) bits.push(`${m.numberOfSeasons} season${m.numberOfSeasons > 1 ? "s" : ""}`);
  if (t.kind === "movie" && m.runtime) bits.push(hours(m.runtime));
  return bits.filter(Boolean).join(" · ");
}

async function openTitle(what) {
  const r = await openOnSite(what).catch(() => null);
  if (!r?.ok) showToast("Couldn't open it. Reload the extension and try again.");
}


function siteButton(what, onSite, cls = "avail") {
  if (onSite) return el("button", { type: "button", class: `${cls} on`, textContent: "✓ On FaselPlus", onclick: () => openTitle({ ...what, url: what.url || onSite.url }) });
  return el("button", { type: "button", class: `${cls} off`, textContent: "▶ Open on FaselPlus", onclick: () => openTitle(what) });
}

async function fixMatch(t) {
  const link = prompt(`Paste the themoviedb.org or anilist.co page for "${t.rawTitle}":`);
  if (!link) return;
  const r = await chrome.runtime.sendMessage({ type: "enrich", key: t.key, link });
  if (!r?.ok) alert(r?.error || "Couldn't use that link.");
  render(true);
}

// ------------------------------------------------------------------ home
const FILTERS = [
  ["all", "All", t => t.status !== "plan"],
  ["watching", "Watching", t => t.status === "watching"],
  ["finished", "Finished", t => t.status === "finished"],
  ["unrated", "Not rated", t => t.status !== "dropped" && t.status !== "plan" && !t.rating],
  ["dropped", "Dropped", t => t.status === "dropped"],
  ["needsmatch", "Needs a match", t => t.needsMatch],
  ["plan", "Plan to watch", t => t.status === "plan"],
];

function seasonCount(t) {
  if (!t.lastSeen) return "";
  const { s } = parseTag(t.lastSeen);
  const size = t.meta?.seasons?.find(x => x.n === s)?.count;
  const n = (t.seen || []).filter(x => parseTag(x).s === s).length;
  return size ? `${n} of ${size}` : "";
}

function wideCard(t) {
  const next = nextEpisodeTag(t);
  const cur = t.lastSeen ? parseTag(t.lastSeen).s : null;
  const size = t.meta?.seasons?.find(x => x.n === cur)?.count || 0;
  const pct = size ? Math.min(100, (t.seen || []).filter(x => parseTag(x).s === cur).length / size * 100) : 0;
  const line = el("span", { class: "line", style: "width:0" });
  requestAnimationFrame(() => requestAnimationFrame(() => { line.style.width = `${pct}%`; }));
  const plus = el("button", { type: "button", class: "plus", textContent: "+", title: next ? `Mark ${epLabel(next)} as seen` : "No more episodes",
    disabled: !next, ariaLabel: next ? `Mark ${epLabel(next)} as seen` : "No more episodes",
    onclick: async e => {
      e.stopPropagation();
      pop(plus);
      await quietly(() => setSeen(t.key, next, true));
      showToast(`Logged ${nameOf(t)} ${epLabel(next)}`);
      setTimeout(() => render(true), 350);
    } });
  return el("div", { class: "wide lift", role: "link", tabIndex: 0, onclick: () => { location.hash = `title=${encodeURIComponent(t.key)}`; },
      onkeydown: e => { if (e.key === "Enter") location.hash = `title=${encodeURIComponent(t.key)}`; } },
    bannerEl(t.meta, 138),
    el("div", { class: "band" },
      el("div", { class: "txt" },
        el("div", { class: "nm", textContent: nameOf(t) }),
        el("div", { class: "small muted", textContent: [t.lastSeen ? epLabel(t.lastSeen) : "Not started", seasonCount(t), next ? null : "all caught up"].filter(Boolean).join(" · ") })),
      plus),
    line);
}

function tile(t) {
  const sub = t.status === "plan" ? "Plan to watch"
    : t.needsMatch ? "Needs a match"
    : isShow(t) && t.lastSeen ? `${epLabel(t.lastSeen)}${t.status === "finished" ? " · done" : ""}`
    : t.status === "dropped" ? "Dropped" : "Not rated";
  return el("div", { class: "tile", role: "link", tabIndex: 0,
      onclick: () => { location.hash = `title=${encodeURIComponent(t.key)}`; },
      onkeydown: e => { if (e.key === "Enter") location.hash = `title=${encodeURIComponent(t.key)}`; } },
    el("div", { class: "pwrap lift" },
      posterEl(t.meta?.poster, 150, 225),
      el("button", { type: "button", class: "check tplay", textContent: "▶", title: "Open on FaselPlus", ariaLabel: `Open ${nameOf(t)} on FaselPlus`,
        onclick: e => { e.stopPropagation(); openTitle(openWhat(t)); }, onkeydown: e => e.stopPropagation() })),
    el("div", { class: "nm", textContent: nameOf(t), title: nameOf(t) }),
    t.rating ? starsEl(t.rating, null, { mini: true }) : el("div", { class: "sub", textContent: sub }));
}

function pills(all, onPick) {
  const hl = el("span", { class: "hl shine glow", ariaHidden: "true" });
  const box = el("div", { class: "pills", role: "group", ariaLabel: "Filter your library" }, hl);
  const btns = [];
  for (const [id, label, fn] of FILTERS) {
    const n = all.filter(fn).length;
    if (id === "needsmatch" && !n && filter !== "needsmatch") continue;
    if (id === "plan" && !n && filter !== "plan") continue;
    const b = el("button", { type: "button", class: id === "needsmatch" ? "warn" : "", ariaPressed: String(filter === id) },
      label, el("span", { class: "count", textContent: n }));
    b.onclick = () => { btns.forEach(x => x.setAttribute("aria-pressed", String(x === b))); place(b); setTimeout(() => onPick(id), 200); };
    btns.push(b); box.append(b);
  }
  function place(b) {
    if (!b) return;
    hl.style.width = `${b.offsetWidth}px`; hl.style.height = `${b.offsetHeight}px`;
    hl.style.transform = `translate(${b.offsetLeft}px, ${b.offsetTop}px)`;
  }
  requestAnimationFrame(() => place(btns.find(b => b.getAttribute("aria-pressed") === "true")));
  return box;
}

function seriesCard(sr) {
  const posters = sr.parts.slice(0, 3).map((p, i) => posterEl(p.poster, 70, 105, `p${i}`));
  return el("div", { class: "series-card lift", role: "link", tabIndex: 0,
      onclick: () => { location.hash = `series=${sr.id}`; }, onkeydown: e => { if (e.key === "Enter") location.hash = `series=${sr.id}`; } },
    el("div", { class: "fan" }, ...posters),
    el("div", { class: "info" },
      el("div", { class: "nm", textContent: sr.name }),
      el("div", { class: "small muted", textContent: `${sr.parts.length} films · ${sr.watched} watched` }),
      barEl(sr.total ? sr.watched / sr.total * 100 : 0),
      sr.done ? el("div", { class: "small ok", textContent: "Series complete ✓" })
        : sr.next ? el("div", { class: "small", textContent: `Up next: ${sr.next.name}` }) : null));
}

async function picks(all) {
  const { hiddenRecs = [], onlyOnSite = false, collections = {} } = await chrome.storage.local.get(["hiddenRecs", "onlyOnSite", "collections"]);
  const site = await loadSiteInfo();
  const hiddenKeys = new Set(hiddenRecs.map(h => h.key));
  const planned = new Set(all.filter(t => t.status === "plan").map(t => nameOf(t).toLowerCase()));
  const nexts = nextInSeries(all, collections).filter(r => !hiddenKeys.has(r.key));
  const nextKeys = new Set(nexts.map(r => r.key));
  let recs = [...nexts, ...recommend(all, { hidden: hiddenRecs, limit: 60 }).filter(r => !nextKeys.has(r.key))]
    .filter(r => !planned.has(r.name.toLowerCase()))
    .map(r => ({ ...r, onSite: findOnSite([r.name], site.catalogue) }))
    .sort((a, b) => (b.score + (b.onSite ? 0.1 : 0)) - (a.score + (a.onSite ? 0.1 : 0)));
  const total = recs.length;
  if (onlyOnSite) recs = recs.filter(r => r.onSite);
  return { recs, total, onlyOnSite, site };
}

const pickWhat = r => ({ names: [r.name], year: r.year, kind: r.isAnime ? "anime" : r.type === "tv" ? "series" : r.type, genres: r.genres });

// Movies and shows that aren't in your library, for the search box.
const foundFor = new Map();        // what was typed -> results, so a redraw doesn't ask TMDB again
function moreResults(q, all) {
  const box = el("div", {}, el("p", { class: "small muted", textContent: "Searching…" }));
  const message = text => box.replaceChildren(el("p", { class: "small muted", textContent: text }));
  const show = list => {
    const mine = r => all.some(t => (t.match?.source === "tmdb" && t.match.type === r.type && t.match.id === r.id)
      || ((t.kind === "movie") === (r.type === "movie") && sameTitle(nameOf(t), r.name) && (!t.meta?.year || !r.year || Math.abs(t.meta.year - r.year) <= 1)));
    const today = iso(new Date());
    const cards = list.filter(r => !mine(r)).slice(0, 12).map(r => pickCard({ ...r, found: true, genres: genresFromTmdbIds(r.genreIds),
      reason: r.date && r.date > today ? `Not out yet: ${dayLabel(Date.parse(r.date))} ${r.year}` : r.year ? String(r.year) : "Year unknown" }));
    if (cards.length) box.replaceChildren(el("div", { class: "foryou-grid" }, ...stagger(cards)));
    else message("Nothing else found with that name.");
  };
  if (foundFor.has(q)) show(foundFor.get(q));
  else setTimeout(async () => {                             // wait until you stop typing
    if (search.value.trim().toLowerCase() !== q) return;
    try {
      if (!await getToken()) return message("Add your TMDB key in Settings to search for movies and shows outside your library.");
      const list = await findAnything(q);
      if (foundFor.size > 50) foundFor.clear();
      foundFor.set(q, list);
      show(list);
    } catch (e) { message(`Couldn't search: ${e.message}`); }
  }, 400);
  return el("section", {}, el("div", { class: "sec-head" }, el("h2", { textContent: "Not in your library" })), box);
}

function pickCard(r) {
  const reason = r.found ? r.reason : r.series ? r.because : r.becauseRated ? `Because you gave ${r.because} ${fmtRating(r.becauseRated)} stars` : `Because you watched ${r.because}`;
  const plan = el("button", { type: "button", class: "btn", textContent: "+ Plan to watch", onclick: async () => {
    await quietly(() => addPlanned({ name: r.name, type: r.type, source: r.source, id: r.id, poster: r.poster, genres: r.genres }));
    plan.textContent = "✓ On your list"; plan.disabled = true;
    showToast(`Added ${r.name} to Plan to watch`);
    chrome.runtime.sendMessage({ type: "enrichAll" }).catch(() => {});
  } });
  const card = el("div", { class: "pick lift" },
    posterEl(r.poster, 92, 138),
    el("div", { class: "info" },
      el("div", { class: "nm", textContent: r.name }),
      el("div", {}, el("span", { class: "chip", textContent: r.type === "tv" ? "Show" : r.type === "anime" ? "Anime" : "Movie" }), " ",
        ...r.genres.slice(0, 2).flatMap(g => [el("span", { class: "chip", textContent: g }), " "])),
      el("div", { class: "small muted", textContent: reason }),
      r.found ? el("div", {}, el("button", { type: "button", class: "primary", textContent: "▶ Open on FaselPlus", ariaLabel: `Open ${r.name} on FaselPlus`, onclick: () => openTitle(pickWhat(r)) }))
        : siteButton(pickWhat(r), r.onSite),
      el("div", { class: "acts" }, plan,
        r.found ? null : el("button", { type: "button", class: "link small muted", textContent: "Not interested", onclick: async () => {
          const { hiddenRecs = [] } = await chrome.storage.local.get("hiddenRecs");
          hiddenRecs.push({ key: r.key, name: r.name, genres: r.genres, at: Date.now() });
          card.classList.add("fadeout");
          await quietly(() => chrome.storage.local.set({ hiddenRecs }));
          setTimeout(() => render(true), 170);
        } }))));
  return card;
}

async function home(all) {
  const q = search.value.trim().toLowerCase();
  const match = t => !q || nameOf(t).toLowerCase().includes(q) || t.rawTitle.toLowerCase().includes(q);
  const out = [];

  if (!all.length && !q) {
    out.push(el("p", { class: "empty muted", textContent: "Nothing logged yet. Watch something on FaselPlus and it shows up here once you pass 90% of it." }));
    return out;
  }

  const watching = all.filter(t => t.status === "watching" && isShow(t) && match(t)).sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
  if (watching.length && !q) out.push(el("section", {},
    el("div", { class: "sec-head" }, el("h2", { textContent: "Currently watching" })),
    el("div", { class: "wide-grid" }, ...stagger(watching.slice(0, 6).map(wideCard)))));

  const fn = FILTERS.find(f => f[0] === filter)?.[2] || FILTERS[0][2];
  const items = all.filter(t => (q ? true : fn(t)) && match(t)).sort((a, b) => (b.lastAt || b.plannedAt || 0) - (a.lastAt || a.plannedAt || 0));
  const grid = items.length ? el("div", { class: "poster-grid" }, ...stagger(items.map(tile), 25))
    : el("p", { class: "empty muted", textContent: q ? `Nothing in your library matches "${search.value.trim()}".` : "Nothing here yet." });
  out.push(el("section", {},
    el("div", { class: "sec-head" }, el("h2", { textContent: q ? "In your library" : "Your library" }),
      q ? null : pills(all, id => { filter = id; const g = document.getElementById("libgrid"); if (g) g.classList.add("fadeout"); setTimeout(() => render(true), 150); })),
    el("div", { id: "libgrid" }, grid)));
  if (q) return [...out, moreResults(q, all)];

  const { collections = {} } = await chrome.storage.local.get("collections");
  const series = seriesProgress(all, collections);
  if (series.length) out.push(el("section", {},
    el("div", { class: "sec-head" }, el("h2", { textContent: "Movie series" })),
    el("div", { class: "series-grid" }, ...stagger(series.map(seriesCard)))));

  const { recs, total, onlyOnSite, site } = await picks(all);
  const shown = recs.slice(0, showAllPicks ? 24 : 3);
  const toggle = el("label", { class: "small muted" },
    el("input", { type: "checkbox", checked: onlyOnSite, onchange: async e => { await chrome.storage.local.set({ onlyOnSite: e.target.checked }); } }),
    " Only what I've seen on FaselPlus");
  const body = !total ? el("p", { class: "empty muted", textContent: "No picks yet. Add your TMDB key in Settings and rate a few titles." })
    : !recs.length ? el("p", { class: "empty muted", textContent: "None of your picks has been seen on FaselPlus yet. Browse the site's home page and categories, or turn the filter off." })
    : el("div", { class: "foryou-grid" }, ...stagger(shown.map(pickCard)));
  out.push(el("section", {},
    el("div", { class: "sec-head" }, el("h2", { textContent: "For you" }), toggle),
    body,
    recs.length > 3 ? el("div", { style: "margin-top:14px" }, el("button", { type: "button", class: "btn", textContent: showAllPicks ? "Fewer picks" : `More picks (${Math.min(recs.length, 24)})`,
      onclick: () => { showAllPicks = !showAllPicks; render(true); } })) : null,
    el("p", { class: "small muted", textContent: "\"On FaselPlus\" means the extension saw that title while you browsed the site. Browse its home page and categories now and then and more picks get the badge." })));
  return out;
}

// ------------------------------------------------------------------ title page
async function episodesFor(t, n, size = null) {
  const sz = size ?? t.meta?.seasons?.find(s => s.n === n)?.count ?? 0;
  const numbered = () => Array.from({ length: sz }, (_, i) => ({ n: i + 1, name: `Episode ${i + 1}`, date: null }));
  if (t.match?.source !== "tmdb" || t.match?.type !== "tv" || !t.meta?.seasons?.some(s => s.n === n)) return numbered();
  const key = `eps:${t.match.id}:${n}`;
  const { [key]: cached } = await chrome.storage.local.get(key);
  if (cached && Date.now() - cached.at < 7 * 864e5) return cached.list;
  try {
    const list = await tmdbSeason(t.match.id, n);
    await quietly(() => chrome.storage.local.set({ [key]: { at: Date.now(), list } }));
    return list;
  } catch { return cached?.list || numbered(); }
}

function statBox(label, value) {
  return el("div", { class: "stat" }, el("span", { class: "label", textContent: label }),
    typeof value === "string" ? el("span", { class: "v", textContent: value }) : value);
}

async function titlePage(key) {
  const t = await getTitle(key);
  if (!t) return [el("p", { class: "empty muted", textContent: "That title isn't in your library any more." }), el("a", { href: "#", class: "btn", textContent: "← Back to library" })];
  const m = t.meta || {};
  const site = await loadSiteInfo();
  const onSite = findOnSite([nameOf(t), t.rawTitle], site.catalogue);

  const check = el("button", { type: "button", class: "check" + (t.status === "finished" ? "" : " outline"), title: t.status === "finished" ? "Finished (click to undo)" : "Mark as finished",
    ariaLabel: t.status === "finished" ? "Finished, click to undo" : "Mark as finished" }, tickSvg());
  check.onclick = async () => {
    const done = t.status !== "finished";
    pop(check);
    check.classList.toggle("outline", !done);
    await quietly(() => patchTitle(t.key, { status: done ? "finished" : (t.lastSeen ? "watching" : "plan") }));
    showToast(done ? `${nameOf(t)} marked as finished` : `${nameOf(t)} moved back`);
    setTimeout(() => render(true), 400);
  };
  const play = el("button", { type: "button", class: "check", title: "Open on FaselPlus", ariaLabel: "Open on FaselPlus", textContent: "▶", onclick: () => openTitle(openWhat(t)) });

  const seenCount = episodesSeen(t);
  const third = isShow(t) ? statBox("Episodes seen", m.totalEpisodes && seenCount <= m.totalEpisodes ? `${seenCount} / ${m.totalEpisodes}` : String(seenCount))
                          : statBox("Runtime", m.runtime ? hours(m.runtime) : "—");
  const status = segmented([["watching", "Watching"], ["finished", "Finished"], ["dropped", "Dropped"], ["plan", "Plan"]], t.status,
    async v => { await quietly(() => patchTitle(t.key, { status: v })); render(true); });

  const overview = m.overview ? el("p", { class: "overview clamp", textContent: m.overview }) : null;
  const more = m.overview && m.overview.length > 220 ? el("button", { type: "button", class: "link small", textContent: "More",
    onclick: () => { overview.classList.toggle("clamp"); more.textContent = overview.classList.contains("clamp") ? "More" : "Less"; } }) : null;

  const left = el("div", { class: "dcard edge", style: "position:relative" },
    el("a", { href: "#", class: "back", textContent: "← My library" }),
    bannerEl(m, 220),
    el("div", { class: "dhead" },
      posterEl(m.poster, 120, 180),
      el("div", { class: "names" },
        el("div", { class: "nm tglow", textContent: nameOf(t) }),
        el("div", { class: "small muted", textContent: yearsLine(t) })),
      el("div", { class: "btns" }, play, check)),
    el("div", { class: "dbody" },
      el("div", {}, ...(m.genres || []).slice(0, 4).flatMap(g => [el("span", { class: "chip", textContent: g }), " "]),
        m.vote ? el("span", { class: "vote", textContent: ` ★ ${(+m.vote).toFixed(1)} on ${t.match?.source === "anilist" ? "AniList" : "TMDB"}` }) : null),
      el("div", { class: "stats4" },
        statBox("Your rating", starsEl(t.rating, async v => { await quietly(() => patchTitle(t.key, { rating: v })); })),
        third,
        statBox("Time watched", hours(minutesOf(t)) ),
        statBox(t.status === "plan" ? "Added" : "Last watched", dayLabel(t.lastAt || t.plannedAt) || "—")),
      status,
      overview, more,
      el("div", { class: "small" }, siteButton(openWhat(t), onSite)),
      t.needsMatch ? el("div", { class: "small", style: "color:var(--warn)", textContent: "Not sure which title this is yet, so no details. Use Fix match and paste its TMDB or AniList page." }) : null,
      t.detailsError && !t.meta ? el("div", { class: "small", style: "color:var(--warn)", textContent: `Couldn't get details: ${t.detailsError}` }) : null,
      el("div", { class: "dlinks small" },
        m.link ? el("a", { href: m.link, target: "_blank", textContent: t.match?.source === "anilist" ? "AniList page" : "TMDB page" }) : null,
        el("button", { type: "button", class: "link", textContent: t.needsMatch ? "Fix match" : "Wrong title?", onclick: () => fixMatch(t) }),
        !t.meta && !t.needsMatch ? el("button", { type: "button", class: "link", textContent: "Get details", onclick: async e => {
          e.target.textContent = "Getting details…"; e.target.disabled = true;
          const r = await chrome.runtime.sendMessage({ type: "enrich", key: t.key });
          if (!r?.ok) alert(r?.error || "Couldn't get details.");
          render(true);
        } }) : null,
        el("button", { type: "button", class: "link muted", textContent: "Remove", onclick: async () => {
          if (confirm(`Remove "${nameOf(t)}" from your library? Its episodes and rating go too.`)) { await removeTitle(t.key); location.hash = ""; }
        } }))));

  // Right side: episodes for shows, the series for movies.
  let right = null;
  if (isShow(t)) {
    const seasons = (m.seasons || []).filter(s => s.count > 0).map(s => ({ ...s }));
    // Seasons you watched on the site that the details don't list (AniList counts each season of an
    // anime as its own title, while FaselPlus keeps them together under one name).
    for (const n of [...new Set((t.seen || []).map(x => parseTag(x).s))]) {
      const maxE = Math.max(...t.seen.filter(x => parseTag(x).s === n).map(x => parseTag(x).e));
      const have = seasons.find(s => s.n === n);
      if (!have) seasons.push({ n, count: maxE, fromSite: true });
      else if (maxE > have.count) have.count = maxE;
    }
    seasons.sort((a, b) => a.n - b.n);
    if (seasons.length) {
      let cur = t.lastSeen ? parseTag(nextEpisodeTag(t) || t.lastSeen).s : seasons[0].n;
      if (!seasons.some(s => s.n === cur)) cur = seasons[0].n;
      const list = el("ul", { class: "eps" });
      const head = el("div", { class: "eps-head" });
      const seasonPills = el("div", { class: "season-pills", role: "group", ariaLabel: "Seasons" });
      const drawSeason = async n => {
        cur = n;
        for (const b of seasonPills.children) b.setAttribute("aria-pressed", String(+b.dataset.n === n));
        const eps = await episodesFor(t, n, seasons.find(s => s.n === n)?.count);
        const fresh = await getTitle(t.key);
        const { log = [] } = await chrome.storage.local.get("log");
        const when = {};
        for (const e of log) if (e.key === t.key && e.season === n) when[`${n}x${e.episode}`] = e.at;
        const seen = new Set(fresh?.seen || []);
        const today = new Date().toISOString().slice(0, 10);
        const aired = eps.filter(e => !(e.date && e.date > today)).map(e => `${n}x${e.n}`);
        const count = eps.length;
        const drawHead = seenSet => {
          const done = eps.filter(e => seenSet.has(`${n}x${e.n}`)).length;
          const all = aired.length && aired.every(x => seenSet.has(x));
          const pick = el("button", { type: "button", class: "btn small", textContent: all ? "Unselect season" : "Select all in season",
            ariaLabel: all ? `Untick every episode of season ${n}` : `Tick every aired episode of season ${n}`, disabled: !aired.length,
            onclick: async () => {
              await quietly(() => setSeenMany(t.key, aired, !all));
              const f = await getTitle(t.key);
              const fs = new Set(f.seen || []);
              for (const li of list.children) { const c = li.querySelector(".circle"); const on = fs.has(li.dataset.tag); if (c.classList.contains("on") !== on) { c.classList.toggle("on", on); c.setAttribute("aria-pressed", String(on)); pop(c); } }
              drawHead(fs);
              showToast(all ? `Season ${n} unticked` : `Season ${n} marked as watched`);
            } });
          head.replaceChildren(el("div", { class: "row-between" }, el("span", { class: "small muted", textContent: `Season ${n} · ${done} of ${count} seen` }), pick),
            barEl(count ? done / count * 100 : 0));
        };
        drawHead(seen);
        list.replaceChildren(...stagger(eps.map(e => {
          const tag = `${n}x${e.n}`;
          const on = seen.has(tag);
          const c = el("button", { type: "button", class: "circle" + (on ? " on" : ""), ariaPressed: String(on), ariaLabel: `Episode ${e.n} seen` }, tickSvg());
          c.onclick = async () => {
            const now = !c.classList.contains("on");
            c.classList.toggle("on", now); c.setAttribute("aria-pressed", String(now)); pop(c);
            await quietly(() => setSeen(t.key, tag, now));
            const f = await getTitle(t.key);
            drawHead(new Set(f.seen || []));
          };
          return el("li", { class: "ep" + (e.date && e.date > today ? " future" : ""), dataTag: tag },
            el("span", { class: "num", textContent: e.n }),
            el("div", { class: "txt" }, el("span", { class: "t", textContent: e.name }),
              el("span", { class: "small muted", textContent: e.date && e.date > today ? `Airs ${dayLabel(Date.parse(e.date))}`
                : on ? (when[tag] ? `Watched ${dayLabel(when[tag])}` : "Watched") : "Not watched yet" })),
            c);
        }), 18));
      };
      for (const s of seasons) seasonPills.append(el("button", { type: "button", dataN: String(s.n), textContent: s.name && !/^(season \d+|episodes)$/i.test(s.name) ? s.name : `Season ${s.n}`, onclick: () => drawSeason(s.n) }));
      const allTags = allAiredTags(t);
      const wholeShow = allTags.length ? el("button", { type: "button", class: "btn small", textContent: "I've watched it all",
        title: "Tick every episode that has aired", onclick: async () => {
          if (!confirm(`Tick all ${allTags.length} aired episodes of ${nameOf(t)}?`)) return;
          await quietly(async () => {
            await setSeenMany(t.key, allTags, true);
            if (t.meta?.ended) await patchTitle(t.key, { status: "finished" });
          });
          showToast(t.meta?.ended ? `${nameOf(t)} marked as finished` : `All aired episodes of ${nameOf(t)} ticked`);
          setTimeout(() => render(true), 300);
        } }) : null;
      right = el("div", { class: "dcard" }, el("div", { class: "row-between", style: "padding:18px 22px 0" }, el("span", { class: "label", textContent: "Episodes" }), wholeShow),
        seasonPills, head, list);
      drawSeason(cur);
    }
  } else if (m.collection?.id) {
    const { collections = {} } = await chrome.storage.local.get("collections");
    const sr = seriesProgress(await getAll(), collections).find(s => String(s.id) === String(m.collection.id));
    if (sr) right = el("div", { class: "dcard", style: "padding:18px 22px" },
      el("div", { class: "label", textContent: "Part of a series" }),
      el("div", { class: "nm", style: "font-family:var(--head);font-size:20px;font-weight:700;margin:4px 0 8px", textContent: sr.name }),
      el("div", { class: "small muted", textContent: `${sr.watched} of ${sr.total} watched` }), barEl(sr.total ? sr.watched / sr.total * 100 : 0),
      el("ol", { style: "margin:12px 0;padding-left:20px" }, ...sr.parts.map(p => el("li", { class: "small", style: p.isNext ? "color:var(--accent)" : p.watched ? "" : "color:var(--muted)",
        textContent: `${p.name}${p.year ? ` (${p.year})` : ""}${p.watched ? " ✓" : p.isNext ? " · next" : ""}` }))),
      el("a", { href: `#series=${sr.id}`, class: "btn", textContent: "Open the series" }));
  }

  const page = el("div", { class: "detail slidein" + (right ? "" : " solo") }, left, right);
  return [page];
}

// ------------------------------------------------------------------ series page
function yearSpan(parts) {
  const ys = parts.filter(p => p.released && p.year).map(p => p.year);
  return ys.length ? (Math.min(...ys) === Math.max(...ys) ? `${ys[0]}` : `${Math.min(...ys)} to ${Math.max(...ys)}`) : "";
}
async function seriesPage(id) {
  const all = await getAll();
  const { collections = {} } = await chrome.storage.local.get("collections");
  const sr = seriesProgress(all, collections).find(s => String(s.id) === String(id));
  const c = collections[id];
  if (!sr || !c) return [el("p", { class: "empty muted", textContent: "That series isn't in your library." }), el("a", { href: "#", class: "btn", textContent: "← Back to library" })];
  const site = await loadSiteInfo();
  const watchedTitles = sr.parts.filter(p => p.watched).map(p => all.find(t => t.match?.source === "tmdb" && t.match?.id === p.id) || all.find(t => nameOf(t).toLowerCase() === p.name.toLowerCase())).filter(Boolean);
  const rated = watchedTitles.filter(t => t.rating);
  const avg = rated.length ? (rated.reduce((s, t) => s + t.rating, 0) / rated.length) : 0;
  const mins = watchedTitles.reduce((s, t) => s + (t.meta?.runtime || DEFAULT_RUNTIME.movie), 0);
  const today = new Date().toISOString().slice(0, 10);

  const films = el("ol", { class: "films" }, ...stagger(sr.parts.map((p, i) => {
    const have = all.find(t => t.match?.source === "tmdb" && t.match?.id === p.id) || all.find(t => nameOf(t).toLowerCase() === p.name.toLowerCase());
    const onSite = findOnSite([p.name], site.catalogue);
    const circ = el("button", { type: "button", class: "circle" + (p.watched ? " on" : ""), ariaPressed: String(p.watched), ariaLabel: `${p.name} watched`, disabled: !p.released }, tickSvg());
    circ.onclick = async () => {
      const now = !circ.classList.contains("on");
      circ.classList.toggle("on", now); pop(circ);
      await quietly(async () => {
        let t = have || await addPlanned({ name: p.name, type: "movie", source: "tmdb", id: p.id, poster: p.poster, genres: [] });
        await patchTitle(t.key, now ? { status: "finished", lastAt: Date.now() } : { status: "plan" });
      });
      chrome.runtime.sendMessage({ type: "enrichAll" }).catch(() => {});
      setTimeout(() => render(true), 400);
    };
    return el("li", { class: "film" },
      el("span", { class: "num", textContent: i + 1 }),
      posterEl(p.poster, 40, 60),
      el("div", { class: "txt", onclick: () => { if (have) location.hash = `title=${encodeURIComponent(have.key)}`; } },
        el("span", { textContent: p.name, class: p.isNext ? "s-next" : "" }),
        el("span", { class: "small muted", textContent: !p.released ? `Coming ${p.date || "later"}`
          : p.watched ? `${p.year || ""} · Watched` : p.isNext ? `${p.year || ""} · Up next${onSite ? " · on FaselPlus" : ""}` : `${p.year || ""} · Not watched yet` })),
      p.rating ? starsEl(p.rating, null, { mini: true }) : null,
      p.released && !p.watched ? siteButton({ names: [p.name], year: p.year, kind: "movie", genres: genresFromTmdbIds(p.genreIds) }, onSite) : null,
      circ);
  }), 30));

  return [el("div", { class: "slidein" },
    el("a", { href: "#", class: "btn", style: "margin-bottom:12px", textContent: "← My library" }),
    el("div", { class: "shero edge" }, bannerEl(c, 190),
      el("div", { class: "over" }, el("div", { class: "nm tglow", textContent: sr.name }),
        el("div", { class: "small muted", textContent: ["Movie series", `${sr.parts.length} films`, yearSpan(sr.parts)].filter(Boolean).join(" · ") }))),
    el("div", { class: "stats3" },
      statBox("Watched", `${sr.watched} of ${sr.total}`),
      statBox("Your average", avg ? `★ ${avg.toFixed(1)}` : "—"),
      statBox("Time watched", hours(mins))),
    films)];
}

// ------------------------------------------------------------------ stats page
function minutesOf(t) {
  const per = t.meta?.runtime || DEFAULT_RUNTIME[t.kind] || 40;
  if (t.kind === "movie") return t.status === "finished" ? per : 0;
  return episodesSeen(t) * per;
}

const dayKey = d => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
function streaks(log) {
  const days = new Set(log.map(e => dayKey(new Date(e.at))));
  let cur = 0;
  const d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);     // a streak still counts until tonight
  while (days.has(dayKey(d))) { cur++; d.setDate(d.getDate() - 1); }
  const sorted = [...new Set(log.map(e => { const x = new Date(e.at); return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); }))].sort((x, y) => x - y);
  let best = 0, run = 0, prev = null;
  for (const t of sorted) { run = prev != null && Math.round((t - prev) / 864e5) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = t; }
  return { cur, best };
}

const PALETTE = ["#FF2E88", "#B98CFF", "#5EEAD4", "#FFC93C", "#5B8CFF", "#FF7A59", "#7CF29C"];
const SVGNS = "http://www.w3.org/2000/svg";
const svg = (tag, attrs = {}, ...kids) => { const n = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); n.append(...kids); return n; };

function donut(parts, centerTop, centerSub) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  const R = 54, C = 2 * Math.PI * R;
  const g = svg("g", { transform: "rotate(-90 70 70)" });
  g.append(svg("circle", { cx: 70, cy: 70, r: R, fill: "none", stroke: "rgba(255,255,255,.06)", "stroke-width": 16 }));
  let off = 0;
  parts.forEach((p, i) => {
    const len = p.value / total * C;
    const arc = svg("circle", { cx: 70, cy: 70, r: R, fill: "none", stroke: p.color, "stroke-width": 16, "stroke-linecap": "butt",
      "stroke-dasharray": `0 ${C}`, "stroke-dashoffset": -off, class: "arc" });
    arc.append(svg("title", {}, `${p.label}: ${Math.round(p.value / total * 100)}%`));
    g.append(arc);
    const target = `${Math.max(0, len - 2)} ${C}`;
    setTimeout(() => arc.setAttribute("stroke-dasharray", target), 120 + i * 90);
    off += len;
  });
  const text = [svg("text", { x: 70, y: 68, "text-anchor": "middle", class: "dn-top" }, centerTop), svg("text", { x: 70, y: 88, "text-anchor": "middle", class: "dn-sub" }, centerSub)];
  return svg("svg", { viewBox: "0 0 140 140", class: "donut", role: "img", "aria-label": parts.map(p => `${p.label} ${Math.round(p.value / total * 100)}%`).join(", ") }, g, ...text);
}

function legend(parts, fmt) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  return el("ul", { class: "legend" }, ...parts.map(p => el("li", {},
    el("span", { class: "dot", style: `background:${p.color};box-shadow:0 0 8px ${p.color}` }),
    el("span", { class: "lg-name", textContent: p.label }),
    el("span", { class: "lg-val", textContent: fmt ? fmt(p.value) : `${Math.round(p.value / total * 100)}%` }))));
}

function heatmap(log, weeks = 26) {
  const counts = {};
  for (const e of log) { const k = dayKey(new Date(e.at)); counts[k] = (counts[k] || 0) + 1; }
  const max = Math.max(1, ...Object.values(counts));
  const end = new Date(); end.setHours(0, 0, 0, 0);
  const start = new Date(end); start.setDate(end.getDate() - (weeks - 1) * 7 - end.getDay());   // a Sunday
  const cols = [];
  const d = new Date(start);
  let col = null, monthRow = [];
  while (d <= end) {
    if (d.getDay() === 0) { col = el("div", { class: "hm-col" }); cols.push(col); monthRow.push(d.getDate() <= 7 ? d.toLocaleDateString(undefined, { month: "short" }) : ""); }
    const n = counts[dayKey(d)] || 0;
    const lvl = n === 0 ? 0 : Math.min(4, Math.ceil(n / max * 4));
    col.append(el("span", { class: `hm-cell l${lvl}`, title: `${d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}: ${n || "nothing"}${n ? " watched" : ""}` }));
    d.setDate(d.getDate() + 1);
  }
  return el("div", { class: "hm-wrap" },
    el("div", { class: "hm-months" }, ...monthRow.map(m => el("span", { textContent: m }))),
    el("div", { class: "heatmap" }, ...cols),
    el("div", { class: "hm-key small muted" }, "Less ", ...[0, 1, 2, 3, 4].map(l => el("span", { class: `hm-cell l${l}` })), " More"));
}

function hourBars(log) {
  const h = Array(24).fill(0);
  for (const e of log) h[new Date(e.at).getHours()]++;
  const max = Math.max(1, ...h);
  const bars = h.map((n, i) => {
    const b = el("div", { class: "hb", title: `${String(i).padStart(2, "0")}:00 · ${n}` });
    requestAnimationFrame(() => requestAnimationFrame(() => { b.style.height = `${Math.max(3, n / max * 100)}%`; }));
    if (i >= 22 || i < 5) b.classList.add("night");
    return b;
  });
  return el("div", { class: "hours" }, el("div", { class: "hbars" }, ...bars),
    el("div", { class: "hlabels small muted" }, ...["12 AM", "6 AM", "12 PM", "6 PM", ""].map(x => el("span", { textContent: x }))));
}

function badge(icon, name, got, have, need, desc) {
  const pct = Math.min(100, have / need * 100);
  return el("div", { class: "badge" + (got ? " got" : ""), title: desc },
    el("div", { class: "bicon", textContent: icon }),
    el("div", { class: "binfo" },
      el("div", { class: "bname", textContent: name }),
      el("div", { class: "small muted", textContent: got ? desc : `${Math.min(have, need)} / ${need} · ${desc}` }),
      got ? null : barEl(pct)));
}

function countUp(node, to, fmt = v => Math.round(v).toLocaleString()) {
  const t0 = performance.now(), dur = 900;
  const step = () => { const k = Math.max(0, Math.min(1, (performance.now() - t0) / dur)); node.textContent = fmt(to * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
  node.textContent = fmt(0);
  requestAnimationFrame(step);
  return node;
}

async function statsPage(all) {
  const { log = [], collections = {} } = await chrome.storage.local.get(["log", "collections"]);
  const watched = all.filter(t => t.status !== "plan");
  const mins = watched.reduce((s, t) => s + minutesOf(t), 0);
  const eps = watched.filter(isShow).reduce((s, t) => s + episodesSeen(t), 0);
  const films = watched.filter(t => t.kind === "movie" && t.status === "finished").length;
  const finishedShows = watched.filter(t => isShow(t) && t.status === "finished").length;
  const { cur, best } = streaks(log);

  // time by kind
  const byKind = { series: 0, anime: 0, movie: 0 };
  for (const t of watched) byKind[t.kind === "anime" ? "anime" : t.kind === "movie" ? "movie" : "series"] += minutesOf(t);
  const kindParts = [["Shows", byKind.series, PALETTE[0]], ["Anime", byKind.anime, PALETTE[1]], ["Movies", byKind.movie, PALETTE[2]]]
    .filter(p => p[1] > 0).map(([label, value, color]) => ({ label, value, color }));

  // genres by time
  const g = {};
  for (const t of watched) for (const name of normGenres(t.meta?.genres)) g[name] = (g[name] || 0) + minutesOf(t);
  const gs = Object.entries(g).sort((a, b) => b[1] - a[1]);
  const genreParts = gs.slice(0, 6).map(([label, value], i) => ({ label, value, color: PALETTE[i] }));
  const rest = gs.slice(6).reduce((a, x) => a + x[1], 0);
  if (rest) genreParts.push({ label: "Other", value: rest, color: "#3B3875" });

  // a title for you, from your top genre and what you watch most
  const topKind = Object.entries(byKind).sort((a, b) => b[1] - a[1])[0]?.[0];
  const nightShare = log.length ? log.filter(e => { const h = new Date(e.at).getHours(); return h >= 22 || h < 5; }).length / log.length : 0;
  const persona = `${nightShare > .5 ? "Night-owl " : ""}${gs[0]?.[0] ? gs[0][0].toLowerCase() + " " : ""}${topKind === "anime" ? "anime fan" : topKind === "movie" ? "film buff" : "binge-watcher"}`;

  // per-day record
  const perDay = {};
  for (const e of log) { const k = dayKey(new Date(e.at)); perDay[k] = (perDay[k] || 0) + 1; }
  const bestDay = Object.entries(perDay).sort((a, b) => b[1] - a[1])[0];
  const bestDayLabel = bestDay ? (() => { const [y, m, d] = bestDay[0].split("-").map(Number); return new Date(y, m, d).toLocaleDateString(undefined, { day: "numeric", month: "short" }); })() : "";

  // hero
  const days = mins / 60 / 24;
  const heroNum = el("span", { class: "hero-num tglow" });
  countUp(heroNum, mins / 60, v => v >= 100 ? Math.round(v).toLocaleString() : (Math.round(v * 10) / 10).toString());
  const hero = el("div", { class: "hero edge" },
    el("div", { class: "hero-left" },
      el("div", { class: "label", textContent: "Time watched" }),
      el("div", { class: "hero-line" }, heroNum, el("span", { class: "hero-unit", textContent: "hours" })),
      el("div", { class: "muted", textContent: days >= 1 ? `That's ${days.toFixed(1)} full days of watching.` : "Estimated from episode and film runtimes." }),
      el("div", { class: "persona" }, el("span", { class: "small muted", textContent: "You're a " }), el("span", { class: "persona-name", textContent: persona }))),
    kindParts.length ? el("div", { class: "hero-right" }, donut(kindParts, hours(mins), "watched"), legend(kindParts)) : null);

  const tile = (label, value, sub, accent) => {
    const v = el("div", { class: "v" });
    typeof value === "number" ? countUp(v, value) : (v.textContent = value);
    return el("div", { class: "kpi", style: accent ? `--kc:${accent}` : "" }, el("div", { class: "label", textContent: label }), v, sub ? el("div", { class: "small muted", textContent: sub }) : null);
  };
  const kpis = el("div", { class: "kpis" }, ...stagger([
    tile("Episodes", eps, null, PALETTE[0]),
    tile("Films", films, null, PALETTE[2]),
    tile("Shows finished", finishedShows, null, PALETTE[1]),
    tile("Day streak", cur, best > cur ? `best ${best} days` : "days in a row", PALETTE[3]),
    tile("Best day", bestDay ? bestDay[1] : 0, bestDay ? `on ${bestDayLabel}` : "nothing logged yet", PALETTE[5]),
  ]));

  const activity = el("div", { class: "spanel wide-panel" }, el("div", { class: "sec-head" }, el("h3", { textContent: "Your last 6 months" }),
      el("span", { class: "small muted", textContent: "From episodes logged as you watch. Imports and bulk ticks aren't dated, so they're not here." })),
    heatmap(log));

  const genres = el("div", { class: "spanel" }, el("h3", { textContent: "Top genres" }),
    genreParts.length ? el("div", { class: "donut-row" }, donut(genreParts, gs[0][0], `${Math.round(gs[0][1] / (gs.reduce((a, x) => a + x[1], 0) || 1) * 100)}% of time`), legend(genreParts, hours))
      : el("p", { class: "small muted", textContent: "Genres show up once titles have details." }));

  const when = el("div", { class: "spanel" }, el("h3", { textContent: "When you watch" }),
    log.length ? hourBars(log) : el("p", { class: "small muted", textContent: "Shows up once a few episodes are logged." }),
    log.length ? el("p", { class: "small", textContent: nightShare > .5 ? `${Math.round(nightShare * 100)}% after 10 PM. Night owl confirmed.` : `${Math.round(nightShare * 100)}% of your watching is after 10 PM.` }) : null);

  // ratings in half steps
  const steps = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
  const rc = steps.map(v => watched.filter(t => t.rating === v).length);
  const maxR = Math.max(1, ...rc);
  const rated = watched.filter(t => t.rating);
  const avgR = rated.length ? rated.reduce((a, t) => a + t.rating, 0) / rated.length : 0;
  const rbars = steps.map((v, i) => {
    const b = el("div", { class: "b" });
    requestAnimationFrame(() => requestAnimationFrame(() => { b.style.height = `${rc[i] / maxR * 100}%`; }));
    return el("div", { class: "col", title: `${fmtRating(v)} stars: ${rc[i]}` }, el("span", { class: "n", textContent: rc[i] || "" }), b, el("span", { class: "m", textContent: Number.isInteger(v) ? `${v}★` : "" }));
  });
  const unrated = watched.filter(t => !t.rating && t.status !== "dropped").length;
  const ratings = el("div", { class: "spanel" }, el("div", { class: "sec-head" }, el("h3", { textContent: "How you rate" }),
      avgR ? el("span", { class: "vote", textContent: `average ★ ${avgR.toFixed(1)}` }) : null),
    el("div", { class: "vbars ten" }, ...rbars),
    unrated ? el("p", { class: "small muted", textContent: `${unrated} not rated yet` }) : null);

  // badges
  const genresSeen = Object.keys(g).length;
  const animeCount = watched.filter(t => t.kind === "anime").length;
  const lateLogs = log.filter(e => { const h = new Date(e.at).getHours(); return h < 4; }).length;
  const seriesDone = seriesProgress(all, collections).filter(x => x.done).length;
  const badges = [
    badge("▶", "First steps", watched.length >= 1, watched.length, 1, "log your first title"),
    badge("💯", "Century", eps >= 100, eps, 100, "100 episodes"),
    badge("⚡", "Marathon", (bestDay?.[1] || 0) >= 8, bestDay?.[1] || 0, 8, "8 episodes in one day"),
    badge("🎬", "Film buff", films >= 25, films, 25, "25 films"),
    badge("🏁", "Completionist", finishedShows >= 10, finishedShows, 10, "finish 10 shows"),
    badge("🌙", "Night owl", lateLogs >= 20, lateLogs, 20, "20 episodes after midnight"),
    badge("⭐", "Critic", rated.length >= 25, rated.length, 25, "rate 25 titles"),
    badge("🗡️", "Anime arc", animeCount >= 10, animeCount, 10, "10 anime"),
    badge("🧭", "Explorer", genresSeen >= 10, genresSeen, 10, "10 different genres"),
    badge("🔥", "On fire", best >= 7, best, 7, "a 7-day streak"),
    badge("🎞️", "Saga complete", seriesDone >= 1, seriesDone, 1, "finish a whole movie series"),
    badge("⏳", "1,000 hours", mins / 60 >= 1000, Math.floor(mins / 60), 1000, "1,000 hours watched"),
  ];
  const gotN = badges.filter(b => b.classList.contains("got")).length;
  const badgePanel = el("div", { class: "spanel wide-panel" }, el("div", { class: "sec-head" }, el("h3", { textContent: "Badges" }),
      el("span", { class: "small muted", textContent: `${gotN} of ${badges.length} unlocked` })),
    el("div", { class: "badges" }, ...badges.sort((a, b) => b.classList.contains("got") - a.classList.contains("got"))));

  // top rated wall
  const best6 = rated.sort((a, b) => b.rating - a.rating || (b.lastAt || 0) - (a.lastAt || 0)).slice(0, 8);
  const wall = el("div", { class: "spanel wide-panel" }, el("h3", { textContent: "Your top rated" }),
    best6.length ? el("div", { class: "wall" }, ...stagger(best6.map((t, i) => el("div", { class: "wall-item lift", role: "link", tabIndex: 0,
        onclick: () => { location.hash = `title=${encodeURIComponent(t.key)}`; } },
      posterEl(t.meta?.poster, 120, 180), el("span", { class: "rank", textContent: `#${i + 1}` }),
      el("span", { class: "wall-rating", textContent: `★ ${fmtRating(t.rating)}` }),
      el("div", { class: "nm small", textContent: nameOf(t) }))), 40))
      : el("p", { class: "small muted", textContent: "Rate a few titles and your favourites show here." }));

  return [el("div", { class: "slidein stats" },
    el("div", { class: "sec-head" }, el("h2", { class: "tglow", textContent: "Your stats" }), el("a", { href: "#", class: "btn", textContent: "← My library" })),
    hero, kpis, activity,
    el("div", { class: "panels" }, ...stagger([genres, when, ratings], 60)),
    badgePanel, wall)];
}

// ------------------------------------------------------------------ calendar page
let calYM = null, calFilter = "all", calFit = false, calDay = null;
const KIND_LABEL = { episode: "Your episode", movie: "Movie", tv: "Show", anime: "Anime" };

async function calendarPage(all) {
  const now = new Date();
  if (!calYM) calYM = { y: now.getFullYear(), m: now.getMonth() };
  const { y, m } = calYM;
  const today = iso(now);
  if (!calDay || !calDay.startsWith(`${y}-${String(m + 1).padStart(2, "0")}`)) calDay = (y === now.getFullYear() && m === now.getMonth()) ? today : iso(new Date(y, m, 1));
  const { hiddenRecs = [] } = await chrome.storage.local.get("hiddenRecs");
  const monthName = new Date(y, m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const status = el("span", { class: "small muted", textContent: "Loading…" });
  const grid = el("div", { class: "cal" });
  const dayPanel = el("div", { class: "spanel cal-day" });
  const agenda = el("div", { class: "spanel cal-agenda" });
  let events = [];

  const go = d => { calYM = { y: new Date(y, m + d, 1).getFullYear(), m: new Date(y, m + d, 1).getMonth() }; calDay = null; render(true); };
  const shown = () => events.filter(e => (calFilter === "all" || (calFilter === "mine" ? e.kind === "episode" : e.kind === calFilter)) && (!calFit || e.fit || e.kind === "episode"));
  const byDay = list => { const o = {}; for (const e of list) (o[e.date] ||= []).push(e); for (const k in o) o[k].sort((a, b) => (b.kind === "episode") - (a.kind === "episode") || (b.fit - a.fit) || ((b.rec?.popularity || 0) - (a.rec?.popularity || 0))); return o; };

  const chip = e => el("div", { class: `cal-chip k-${e.kind}${e.fit && e.kind !== "episode" ? " fit" : ""}`, title: `${e.name}${e.tag ? ` · ${epLabel(e.tag)}` : ""}` },
    e.poster ? el("img", { src: e.poster, alt: "", loading: "lazy" }) : el("span", { class: "ph" }),
    el("span", { class: "cn", textContent: e.tag ? `${e.name} ${epLabel(e.tag)}` : e.name }));

  function item(e) {
    const acts = [];
    if (e.key) acts.push(el("a", { class: "btn small", href: `#title=${encodeURIComponent(e.key)}`, textContent: "Open" }));
    else if (e.rec) {
      const b = el("button", { type: "button", class: "btn small", textContent: e.onList ? "✓ On your list" : "+ Plan to watch", disabled: e.onList,
        onclick: async () => {
          await quietly(() => addPlanned({ name: e.name, type: e.rec.type, source: e.rec.source, id: e.rec.id, poster: e.poster, genres: e.rec.genres || [] }));
          e.onList = true; b.textContent = "✓ On your list"; b.disabled = true; showToast(`Added ${e.name} to Plan to watch`);
          chrome.runtime.sendMessage({ type: "enrichAll" }).catch(() => {});
        } });
      acts.push(b);
    }
    const when = e.at ? new Date(e.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : null;
    return el("div", { class: "cal-item" },
      posterEl(e.poster, 46, 69),
      el("div", { class: "ci-txt" },
        el("div", { class: "nm", textContent: e.name }),
        el("div", { class: "small muted", textContent: [e.tag ? epLabel(e.tag) : KIND_LABEL[e.kind], e.epName && !/^episode \d+$/i.test(e.epName) ? e.epName : null, when].filter(Boolean).join(" · ") }),
        e.fit && e.kind !== "episode" ? el("span", { class: "fit-tag", textContent: "Fits your taste" }) : null),
      ...acts);
  }

  function drawDay(list) {
    const d = new Date(calDay + "T00:00");
    const items = byDay(list)[calDay] || [];
    dayPanel.replaceChildren(el("h3", { textContent: d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }) }),
      items.length ? el("div", { class: "cal-items" }, ...stagger(items.map(item), 25)) : el("p", { class: "small muted", textContent: "Nothing on this day." }));
  }

  function drawAgenda() {
    const soon = events.filter(e => e.kind === "episode" && e.date >= today).sort((a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0)).slice(0, 10);
    const picks = events.filter(e => e.kind !== "episode" && e.fit && !e.onList).sort((a, b) => (b.rec?.popularity || 0) - (a.rec?.popularity || 0)).slice(0, 6);
    agenda.replaceChildren(
      el("h3", { textContent: "Your next episodes" }),
      soon.length ? el("ul", { class: "agenda" }, ...soon.map(e => el("li", { onclick: () => { location.hash = `title=${encodeURIComponent(e.key)}`; } },
        el("span", { class: "ad" }, el("b", { textContent: new Date(e.date + "T00:00").toLocaleDateString(undefined, { day: "numeric" }) }),
          el("span", { textContent: new Date(e.date + "T00:00").toLocaleDateString(undefined, { month: "short" }) })),
        posterEl(e.poster, 30, 45),
        el("span", { class: "an", textContent: e.name }), el("span", { class: "chip", textContent: epLabel(e.tag) }))))
        : el("p", { class: "small muted", textContent: "No dates yet for the shows you're watching. Ongoing shows and airing anime show up here." }),
      el("h3", { style: "margin-top:18px", textContent: `New in ${new Date(y, m, 1).toLocaleDateString(undefined, { month: "long" })} for you` }),
      picks.length ? el("div", { class: "cal-items" }, ...picks.map(item)) : el("p", { class: "small muted", textContent: "Nothing new this month matches your genres yet." }));
  }

  function drawGrid() {
    const list = shown();
    const days = byDay(list);
    const first = new Date(y, m, 1);
    const lead = (first.getDay() + 6) % 7;            // weeks start on Monday
    const count = new Date(y, m + 1, 0).getDate();
    const cells = [];
    for (const w of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) cells.push(el("div", { class: "cal-wd", textContent: w }));
    for (let i = 0; i < lead; i++) cells.push(el("div", { class: "cal-cell empty" }));
    for (let d = 1; d <= count; d++) {
      const key = iso(new Date(y, m, d));
      const items = days[key] || [];
      const cell = el("button", { type: "button", class: "cal-cell" + (key === today ? " today" : "") + (key === calDay ? " sel" : "") + (key < today ? " past" : ""),
          ariaLabel: `${d}: ${items.length} item${items.length === 1 ? "" : "s"}`,
          onclick: () => { calDay = key; grid.querySelectorAll(".cal-cell.sel").forEach(c => c.classList.remove("sel")); cell.classList.add("sel"); drawDay(shown()); } },
        el("span", { class: "dn", textContent: d }),
        ...items.slice(0, 3).map(chip),
        items.length > 3 ? el("span", { class: "more small", textContent: `+${items.length - 3} more` }) : null);
      cells.push(cell);
    }
    grid.replaceChildren(...cells);
    drawDay(list);
    drawAgenda();
  }

  const filters = segmented([["all", "All"], ["mine", "My episodes"], ["movie", "Movies"], ["tv", "Shows"], ["anime", "Anime"]], calFilter, v => { calFilter = v; drawGrid(); });
  const fitToggle = el("label", { class: "small muted" }, el("input", { type: "checkbox", checked: calFit, onchange: e => { calFit = e.target.checked; drawGrid(); } }), " Only what fits my taste");
  drawGrid();

  let pendingDraw = null;
  const myHash = location.hash;
  loadCalendar(all, { year: y, month: m, hidden: hiddenRecs }, list => {
    if (location.hash !== myHash) return;
    events = list;
    clearTimeout(pendingDraw); pendingDraw = setTimeout(drawGrid, 250);
  }).then(list => { if (location.hash !== myHash) return; events = list; drawGrid();
    status.textContent = `${list.filter(e => e.kind === "episode").length} of your episodes, ${list.filter(e => e.kind !== "episode").length} new releases`; })
    .catch(e => { status.textContent = `Couldn't load everything: ${e.message}`; });

  return [el("div", { class: "slidein calendar" },
    el("div", { class: "sec-head" },
      el("div", { class: "cal-title" },
        el("button", { type: "button", class: "btn small", textContent: "‹", ariaLabel: "Previous month", onclick: () => go(-1) }),
        el("h2", { class: "tglow", textContent: monthName }),
        el("button", { type: "button", class: "btn small", textContent: "›", ariaLabel: "Next month", onclick: () => go(1) }),
        status),
      el("a", { href: "#", class: "btn", textContent: "← My library" })),
    el("div", { class: "cal-tools" }, filters, fitToggle),
    el("div", { class: "cal-layout" }, el("div", {}, grid, dayPanel), agenda))];
}

// ------------------------------------------------------------------ router
async function render(soft = false) {
  const h = decodeURIComponent(location.hash.slice(1));
  const all = await getAll();
  let nodes;
  if (h.startsWith("title=")) nodes = await titlePage(h.slice(6));
  else if (h.startsWith("series=")) nodes = await seriesPage(h.slice(7));
  else if (h === "stats") nodes = await statsPage(all);
  else if (h === "calendar") nodes = await calendarPage(all);
  else nodes = await home(all);
  if (soft) for (const n of nodes) n.classList?.remove("slidein");
  view.replaceChildren(...nodes);
}

window.addEventListener("hashchange", () => {
  view.classList.add("fadeout");
  setTimeout(() => { view.classList.remove("fadeout"); window.scrollTo(0, 0); render(); }, 150);
});

// Redraw when something changes while the page is open; show a toast when an episode is logged.
let pending = null;
let lastLog = null;
chrome.storage.local.get("log").then(({ log = [] }) => { lastLog = log.at(-1)?.at || 0; });
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local") return;
  if (changes.log) {
    const e = (changes.log.newValue || []).at(-1);
    if (e && e.at > (lastLog || 0) && !e.byHand) {
      const t = await getTitle(e.key);
      if (t) showToast(`Logged ${nameOf(t)}${e.season ? ` S${e.season} E${e.episode}` : ""}`);
    }
    lastLog = e?.at || lastLog;
  }
  if (Date.now() < quietUntil || pending) return;
  pending = setTimeout(() => { pending = null; render(true); }, 1000);
});

render();
chrome.runtime.sendMessage({ type: "enrichAll" }).catch(() => {});
