import { getTitle, getAll, ensureTitle, patchTitle, setSeen, nextEpisodeTag, parseTag } from "../db.js";
import { el, starsEl, posterEl, backdropEl, bannerEl, barEl, segmented, tickSvg, pop, epLabel, agoLabel, dayLabel, KIND } from "../ui.js";
import { seriesProgress } from "../recs/series.js";
import { openOnSite, openWhat } from "../recs/availability.js";

const main = document.getElementById("main");
const SITE_RE = /^https:\/\/([\w-]+\.)*faselplus\.ac\//i;
let fetchedOnce = false;

document.getElementById("open-library").addEventListener("click", e => {
  e.preventDefault();
  chrome.tabs.create({ url: chrome.runtime.getURL("src/library/library.html") });
});

function libraryLink(hash) {
  chrome.tabs.create({ url: chrome.runtime.getURL("src/library/library.html") + hash });
}

// Episode after a given one, using season sizes when known.
function after(t, tag) {
  return nextEpisodeTag({ ...t, lastSeen: tag });
}

async function currentPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !SITE_RE.test(tab.url)) return { onSite: false };
  try {
    const answer = await chrome.tabs.sendMessage(tab.id, { type: "whatsPlaying" }, { frameId: 0 });
    return { onSite: true, ...answer };
  } catch {
    return { onSite: true, notReady: true };
  }
}

function header(t, info) {
  const meta = t?.meta;
  const kind = KIND[(t || info).kind] || "Title";
  const years = meta?.year ? (meta.yearEnd && meta.yearEnd !== meta.year && (t || info).kind !== "movie" ? `${meta.year}–${meta.yearEnd}` : `${meta.year}`) : (info?.year || "");
  const seasons = meta?.numberOfSeasons > 1 ? `${meta.numberOfSeasons} seasons` : "";
  return [
    bannerEl(meta, 104),
    el("div", { class: "who" },
      posterEl(meta?.poster, 72, 108),
      el("div", { class: "names" },
        el("span", { class: "name tglow", textContent: (t || info).rawTitle }),
        el("span", { class: "small muted", textContent: [kind, years, seasons].filter(Boolean).join(" · ") }))),
  ];
}

function chips(t) {
  const meta = t?.meta;
  const g = (meta?.genres || []).slice(0, 3).map(x => el("span", { class: "chip", textContent: x }));
  const src = t?.match?.source === "anilist" ? "AniList" : "TMDB";
  const vote = meta?.vote ? el("span", { class: "vote", textContent: `★ ${meta.vote} on ${src}` }) : null;
  return (g.length || vote) ? el("div", { class: "chips" }, g, vote) : null;
}

async function render() {
  const page = await currentPage();
  const all = await getAll();
  document.getElementById("count").textContent = `${all.length} title${all.length === 1 ? "" : "s"}`;

  // --- not on FaselPlus: show the last thing you watched ---
  if (!page.onSite || page.notReady) {
    const last = all.filter(t => t.lastAt).sort((a, b) => b.lastAt - a.lastAt)[0];
    const note = page.notReady ? "Refresh this FaselPlus tab once, then open me again." : "Nothing playing on FaselPlus right now.";
    if (!last) return main.replaceChildren(el("p", { class: "pad muted", textContent: `${note} Play something there and it's logged by itself.` }));
    return main.replaceChildren(...header(last), el("div", { class: "body" },
      chips(last),
      el("div", { class: "panel" }, el("div", { class: "left" },
        el("span", { class: "status", textContent: note }),
        el("span", { class: "big", textContent: last.lastSeen ? epLabel(last.lastSeen) : (last.status === "finished" ? "Finished" : "—") }),
        el("span", { class: "small muted", textContent: `Last watched ${agoLabel(last.lastAt)}` }))),
      el("div", { class: "actions" },
        el("button", { type: "button", class: "primary", textContent: "▶ Open on FaselPlus", onclick: () => openOnSite(openWhat(last)) }),
        el("button", { type: "button", textContent: "Open its page", onclick: () => libraryLink(`#title=${encodeURIComponent(last.key)}`) }))));
  }

  // --- on FaselPlus but the page couldn't be read ---
  const { info, debug } = page;
  if (!info) {
    const copy = el("button", { type: "button", textContent: "Copy page info" });
    copy.onclick = async () => { await navigator.clipboard.writeText(JSON.stringify(debug, null, 2)); copy.textContent = "Copied"; };
    return main.replaceChildren(el("div", { class: "body" }, el("div", { class: "panel warn" },
      el("span", { class: "title", textContent: "Couldn't read this page" }),
      el("span", { class: "small muted", textContent: "Copy its info and send it to Claude to fix the reader." }),
      el("div", { class: "actions" }, copy))));
  }

  let t = await getTitle(info.key);
  const isMovie = info.kind === "movie";
  const tag = info.episode != null ? `${info.season ?? 1}x${info.episode}` : null;
  const logged = t && tag ? t.seen.includes(tag) : t?.status === "finished";

  // Round check: mark this episode watched (movie: finished).
  const check = el("button", { class: "check glow", type: "button", ariaLabel: isMovie ? "Mark as finished" : `Mark ${epLabel(tag)} as watched` }, tickSvg());
  check.onclick = async () => {
    pop(check);
    if (tag) {
      if (logged) { await ensureTitle(info); await setSeen(info.key, tag, false); }
      else await chrome.runtime.sendMessage({ type: "logNow", info });
    } else {
      await ensureTitle(info);
      await patchTitle(info.key, { status: logged ? "watching" : "finished", ...(logged ? {} : { lastAt: Date.now() }) });
    }
    setTimeout(render, 320);
  };
  if (logged) check.setAttribute("aria-pressed", "true");
  else { check.classList.remove("glow"); check.classList.add("outline"); }

  const hero = header(t, info);
  hero[1].append(check);

  // --- the middle panel ---
  let panel;
  if (t?.needsMatch) {
    const fix = el("button", { type: "button", textContent: "Fix match" });
    fix.onclick = async () => {
      const link = prompt(`Paste the themoviedb.org or anilist.co page for "${t.rawTitle}":`);
      if (!link) return;
      const r = await chrome.runtime.sendMessage({ type: "enrich", key: t.key, link });
      if (!r?.ok) alert(r?.error || "Couldn't use that link.");
      render();
    };
    panel = el("div", { class: "panel warn" },
      el("span", { class: "title", textContent: "Not sure which title this is" }),
      el("span", { class: "small muted", textContent: "Paste its TMDB or AniList page so posters and episode counts work." }),
      el("div", { class: "actions" }, fix));
  } else if (!isMovie) {
    const { s } = parseTag(tag || "1x1");
    const seasonSize = t?.meta?.seasons?.find(x => x.n === s)?.count || 0;
    const seenThisSeason = (t?.seen || []).filter(x => parseTag(x).s === s).length;
    const nxt = t ? after(t, tag) : null;
    panel = el("div", { class: "panel" },
      el("div", { class: "left" },
        el("span", { class: "status" }, logged ? el("span", { class: "pulse" }) : null,
          logged ? `Logged ${agoLabel(t.lastAt)}` : "Logs by itself at 90%"),
        el("span", { class: "big", textContent: tag ? tag.replace(/(\d+)x(\d+)/, "S$1 · E$2") : "" }),
        nxt ? el("span", { class: "small muted", textContent: `Next up: ${epLabel(nxt)}` }) : null),
      seasonSize ? el("div", { class: "right" },
        el("span", { class: "small muted", textContent: `${seenThisSeason} of ${seasonSize}` }),
        barEl(seenThisSeason / seasonSize * 100)) : null);
  } else {
    const { collections = {} } = await chrome.storage.local.get("collections");
    const sr = t?.meta?.collection ? seriesProgress(all, collections).find(x => x.id === t.meta.collection.id) : null;
    panel = el("div", { class: "panel" },
      el("div", { class: "left" },
        el("span", { class: "status" }, logged ? el("span", { class: "pulse" }) : null,
          logged ? `Watched ${dayLabel(t.lastAt)}` : "Marked finished by itself at 90%"),
        sr ? el("span", { class: "small", textContent: `Part of ${sr.name} · ${sr.watched} of ${sr.total} watched` })
           : el("span", { class: "big", textContent: "Movie" })),
      sr ? el("div", { class: "right" }, barEl(sr.watched / Math.max(1, sr.total) * 100)) : null);
  }

  const stars = starsEl(t?.rating ?? null, async value => {
    await ensureTitle(info);
    await patchTitle(info.key, { rating: value });
    render();
  });

  const status = segmented([["watching", "Watching"], ["finished", "Finished"], ["dropped", "Dropped"]], t?.status, async value => {
    await ensureTitle(info);
    await patchTitle(info.key, { status: value });
    render();
  });

  main.replaceChildren(...hero, el("div", { class: "body" },
    chips(t), panel,
    el("div", { class: "rate" }, el("span", { class: "label", textContent: "Your rating" }), stars),
    status));

  // Saved but no details yet: fetch them and redraw.
  if (t && !t.meta && !t.needsMatch && !fetchedOnce) {
    fetchedOnce = true;
    chrome.runtime.sendMessage({ type: "enrich", key: t.key }).then(r => { if (r?.ok) render(); }).catch(() => {});
  }
}

render();
