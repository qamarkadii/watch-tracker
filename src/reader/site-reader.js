// site-reader.js
// The ONLY file that knows how FaselPlus pages look (plus recs/availability.js later).
// If the site changes, fix the SITE block below, add the page to tests/fixtures/pages.json,
// and run: node tests/reader.test.mjs
(() => {
  const SITE = {
    // --- Fill these from notes/site-notes.md (step 0). null = use the generic patterns below. ---
    titleSelector: null,          // CSS selector for the show name, if you find a stable one
    // Seen Dec 21 on /watch/<id>?season_id=..&episode_id=.. pages: the player's top bar shows the
    // show name ("Modern Family") with a small line under it ("الموسم 4 الحلقة 14").
    // The ids in the address are database ids, NOT season/episode numbers, so they're not used.
    seasonFromUrl: null,          // e.g. /season[-_/](\d+)/i   if the address holds the season
    episodeFromUrl: null,         // e.g. /episode[-_/](\d+)/i  if the address holds the episode
    animeFromUrl: null,           // e.g. /\/anime\//i          if anime pages have their own path
    movieFromUrl: null,           // e.g. /\/movies?\//i
    // --- Words that hint at the kind of title (checked in the address, tab title and heading). ---
    animeHint: /انمي|أنمي|إنمي|\banime\b/i,
    movieHint: /فيلم|\bmovie\b|\bfilm\b/i,
    seriesHint: /مسلسل|\bseries\b/i,
    // --- The site's own name, removed from titles. ---
    siteNames: [/فاصل\s*بلس/gi, /fasel\s*plus/gi, /faselplus(\.\w+)?/gi, /fasel\s*\+/gi, /fasel\s*hd/gi],
  };

  // Arabic ordinal words used for seasons: "الموسم الثاني" = season 2
  const ORDINALS = {
    "الاول": 1, "الأول": 1, "الثاني": 2, "الثالث": 3, "الرابع": 4, "الخامس": 5,
    "السادس": 6, "السابع": 7, "الثامن": 8, "التاسع": 9, "العاشر": 10,
  };
  const ORDINAL_RE = Object.keys(ORDINALS).join("|");

  const SEASON_PATTERNS = [
    new RegExp(`الموسم\\s*(${ORDINAL_RE})`),
    /الموسم\s*(\d+)/,
    /\bseason\s*(\d+)/i,
    /\bS(\d{1,2})\s*E\d{1,4}\b/i,
  ];
  const EPISODE_PATTERNS = [
    /الحلقة\s*(\d+)/,
    /\bepisode\s*(\d+)/i,
    /\bS\d{1,2}\s*E(\d{1,4})\b/i,
    /\bep\.?\s*(\d+)/i,
  ];
  // Phrases cut out of the title once season/episode are read.
  const CUT_PATTERNS = [
    new RegExp(`الموسم\\s*(?:${ORDINAL_RE}|\\d+)`, "g"),
    /الحلقة\s*\d+(\s*(والأخيرة|والاخيرة|الأخيرة|الاخيرة))?/g,
    /\bseason\s*\d+/gi,
    /\bepisode\s*\d+/gi,
    /\bS\d{1,2}\s*E\d{1,4}\b/gi,
    /\bep\.?\s*\d+/gi,
  ];
  const NOISE = [
    /مسلسل|فيلم|انمي|أنمي|إنمي/g,
    /مترجمة|مترجم|مدبلجة|مدبلج|اون\s*لاين|أون\s*لاين|مشاهدة|كاملة|كامل|بجودة\s*\S+|اونلاين/g,
    /\b(watch|online|full|hd|1080p|720p|480p|subbed|dubbed)\b/gi,
  ];
  const FINAL_RE = /والأخيرة|والاخيرة|الحلقة\s*الأخيرة|الحلقة\s*الاخيرة|\bfinale\b/i;

  // Turn Arabic-Indic digits (٠١٢…) into 0-9.
  function normDigits(s) {
    return (s || "").replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
                    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0));
  }

  function firstMatch(patterns, texts) {
    for (const re of patterns) {
      for (const t of texts) {
        const m = t && t.match(re);
        if (m) return ORDINALS[m[1]] || parseInt(m[1], 10);
      }
    }
    return null;
  }

  function slug(s) {
    return (s || "").normalize("NFKC").toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "unknown";
  }

  function cleanTitle(raw) {
    let t = normDigits(raw);
    for (const re of SITE.siteNames) t = t.replace(re, " ");
    for (const re of CUT_PATTERNS) t = t.replace(re, " ");
    for (const re of NOISE) t = t.replace(re, " ");
    t = t.replace(/[|–—]/g, " - ").replace(/\s*-\s*(-\s*)*/g, " - ");
    t = t.split(" - ").map(x => x.trim()).filter(Boolean)[0] || "";
    t = t.replace(/[()[\]]/g, " ").replace(/\s+/g, " ").trim();
    return t;
  }

  // Find the player's title bar in the page: the short line with season + episode,
  // and the show name next to it. Returns "Show name الموسم 4 الحلقة 14" or "".
  const LABEL_BOTH = /(الموسم\s*(\d+|[\u0600-\u06FF]+)\s*الحلقة\s*\d+)|(season\s*\d+\D{0,6}episode\s*\d+)|(\bS\d{1,2}\s*E\d{1,4}\b)/i;
  const LABEL_ONE = /(الحلقة|episode)\s*\d+/i;
  function findHeading(doc) {
    const fromSelector = SITE.titleSelector ? (doc.querySelector(SITE.titleSelector)?.textContent || "").trim() : "";
    const label = findLabel(doc, LABEL_BOTH) || findLabel(doc, LABEL_ONE);
    if (!label) return fromSelector || guessTitle(doc);
    const labelText = label.textContent.replace(/\s+/g, " ").trim();
    let name = fromSelector;
    // Walk up a few levels and take the text around the label as the show name.
    for (let box = label.parentElement, i = 0; !name && box && box !== doc.body && i < 3; box = box.parentElement, i++) {
      const rest = box.textContent.replace(label.textContent, " ").replace(/\s+/g, " ").trim();
      if (rest && rest.length <= 80) name = rest;
    }
    return `${name} ${labelText}`.trim();
  }
  // No season/episode label (probably a movie): try og:title, then short "title"-ish elements.
  function guessTitle(doc) {
    const og = doc.querySelector('meta[property="og:title"]')?.content || "";
    if (cleanTitle(og)) return og.trim();
    for (const c of titleCandidates(doc)) if (cleanTitle(c.text)) return c.text;
    return "";
  }
  // Short texts in elements whose class/id mentions title/name. Also shown by the popup's
  // "Copy page info", so a page that isn't read can be fixed from what's copied.
  function titleCandidates(doc, max = 15) {
    const out = [];
    for (const el of doc.querySelectorAll('h1, h2, [class*="title" i], [class*="name" i], [id*="title" i]')) {
      const text = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (!text || text.length > 80 || out.some(o => o.text === text)) continue;
      const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
      out.push({ where: el.tagName.toLowerCase() + (cls ? "." + cls : ""), text });
      if (out.length >= max) break;
    }
    return out;
  }

  function findLabel(doc, re) {
    if (!doc.body) return null;
    // The smallest element whose short text matches (works even if the label is split over spans).
    for (const el of doc.body.querySelectorAll("*")) {
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.tagName)) continue;
      const t = normDigits(el.textContent || "").replace(/\s+/g, " ").trim();
      if (!t || t.length > 60 || !re.test(t)) continue;
      const inner = [...el.children].some(c => re.test(normDigits(c.textContent || "")));
      if (!inner) return el;
    }
    return null;
  }

  /**
   * Read one page.
   * @param {string} url       full address
   * @param {string} tabTitle  document.title
   * @param {string} heading   text of SITE.titleSelector ("" if none)
   * @returns {{rawTitle,key,kind,season,episode,year,isFinal,url}|null}
   */
  function readPage(url, tabTitle, heading) {
    url = normDigits(decodeURIComponentSafe(url || ""));
    tabTitle = normDigits(tabTitle || "");
    heading = normDigits(heading || "");
    const texts = [heading, tabTitle];
    const all = [url, heading, tabTitle];

    let season = SITE.seasonFromUrl ? firstMatch([SITE.seasonFromUrl], [url]) : null;
    let episode = SITE.episodeFromUrl ? firstMatch([SITE.episodeFromUrl], [url]) : null;
    if (season == null) season = firstMatch(SEASON_PATTERNS, texts);
    if (episode == null) episode = firstMatch(EPISODE_PATTERNS, texts);

    let rawTitle = cleanTitle(heading) || cleanTitle(tabTitle);
    let year = null;
    const ym = rawTitle.match(/\s((19|20)\d{2})$/);
    if (ym) { year = parseInt(ym[1], 10); rawTitle = rawTitle.slice(0, ym.index).trim(); }
    if (!rawTitle) return null;

    let kind;
    if ((SITE.animeFromUrl && SITE.animeFromUrl.test(url)) || all.some(t => SITE.animeHint.test(t))) kind = "anime";
    else if ((SITE.movieFromUrl && SITE.movieFromUrl.test(url)) || (episode == null && all.some(t => SITE.movieHint.test(t)))) kind = "movie";
    else if (episode != null || all.some(t => SITE.seriesHint.test(t))) kind = "series";
    else kind = "movie";

    if (kind !== "movie" && episode != null && season == null) season = 1;
    if (kind === "movie") { season = null; episode = null; }

    return {
      rawTitle, key: slug(rawTitle), kind, season, episode, year,
      isFinal: texts.some(t => FINAL_RE.test(t)),
      url,
    };
  }

  function decodeURIComponentSafe(s) {
    try { return decodeURIComponent(s); } catch { return s; }
  }

  globalThis.WTReader = { SITE, readPage, findHeading, titleCandidates, slug, cleanTitle };
})();
