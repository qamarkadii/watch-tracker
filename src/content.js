// content.js — runs inside FaselPlus pages (and their frames, if listed in the manifest).
// Top frame: reads what the page is (title, season, episode) and answers the popup.
// Any frame with a <video>: tells the background when 90% of the video has played.
(() => {
  const isTop = window === window.top;
  const MIN_LENGTH_SEC = 60;   // ignore clips shorter than this (ads, trailers)
  const DONE_AT = 0.9;         // 90% watched counts as watched
  let epoch = 0;               // goes up when the page address changes

  function headingText() {
    try { return WTReader.findHeading(document); } catch { return ""; }
  }

  function pageInfo() {
    return {
      info: WTReader.readPage(location.href, document.title, headingText()),
      debug: {
        url: location.href, tabTitle: document.title, heading: headingText(),
        candidates: (() => { try { return WTReader.titleCandidates(document); } catch { return []; } })(),
        videos: document.querySelectorAll("video").length,
        iframes: [...document.querySelectorAll("iframe")].map(f => f.src).filter(Boolean).slice(0, 5),
      },
    };
  }

  function send(msg) {
    try { chrome.runtime.sendMessage(msg).catch(() => {}); } catch { /* extension reloaded */ }
  }

  // --- Learn what's on the site from pages you browse (no extra requests to the site) ---
  const NAV_WORDS = /^(home|login|sign ?in|sign ?up|search|more|next|previous|الرئيسية|تسجيل|دخول|بحث|المزيد|التالي|السابق|اشترك)$/i;
  function harvest() {
    const seen = {};
    for (const a of document.querySelectorAll("a[href]")) {
      let url;
      try { url = new URL(a.href, location.href); } catch { continue; }
      if (url.origin !== location.origin || !/\d/.test(url.pathname)) continue; // content links carry an id
      const named = a.querySelector('[class*="title" i], [class*="name" i], h2, h3, h4');
      const names = [a.getAttribute("title"), a.querySelector("img[alt]")?.alt, named?.textContent, a.textContent]
        .map(x => (x || "").replace(/\s+/g, " ").trim())
        .filter(x => x.length >= 2 && x.length <= 80 && !NAV_WORDS.test(x) && !/^\d+$/.test(x));
      for (const n of names.slice(0, 1)) {
        const clean = WTReader.cleanTitle(n).replace(/\s+(19|20)\d{2}$/, "").replace(/\s*\d+\.\d$/, "").trim();
        if (clean && clean.length >= 2) seen[clean.toLowerCase()] = { name: clean, url: url.href };
      }
    }
    const info = WTReader.readPage(location.href, document.title, headingText());
    // The page itself only counts when it's a watch page.
    if (info && (info.episode != null || document.querySelector("video"))) seen[info.rawTitle.toLowerCase()] = { name: info.rawTitle, url: location.href };
    return seen;
  }
  // If the address carries a search word (…?q=dark), remember how to search the site.
  function searchTemplate() {
    const u = new URL(location.href);
    for (const p of ["q", "s", "search", "query", "keyword", "term", "title"]) {
      if (u.searchParams.get(p)) { u.searchParams.set(p, "{q}"); return decodeURI(u.href); }
    }
    return null;
  }

  if (isTop) {
    let lastHref = null;
    setInterval(() => {
      if (location.href !== lastHref) {
        lastHref = location.href;
        epoch++;
        // Give the page a moment to fill in its title and heading.
        setTimeout(() => send({ type: "page", ...pageInfo() }), 1500);
        setTimeout(() => {
          try { send({ type: "siteSeen", origin: location.origin, titles: harvest(), search: searchTemplate() }); } catch {}
        }, 3000);
      }
    }, 1000);

    chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
      if (msg.type === "whatsPlaying") reply({ ...pageInfo(), hasVideo: !!document.querySelector("video") });
      if (msg.type === "rateNow") showRateCard(msg);
    });
  }

  // --- Open a title for the extension ---------------------------------------------------------
  // Only does something in a tab the extension opened to find a title (background "openOnSite").
  // It reads the site's own Browse lists for the title's year, several pages at once, and opens the
  // link with that exact name. Without a year it tries the site's search box instead.
  // Any click or key press by you stops it.
  if (isTop) findForExtension().catch(() => {});

  async function findForExtension() {
    const step = (name, more = {}) => chrome.runtime.sendMessage({ type: "openStep", step: name, ...more });
    const task = (await step("start"))?.task;
    if (!task) return;
    const name = task.names[0];
    const pause = ms => new Promise(r => setTimeout(r, ms));
    if (/\/(signin|signup|onboarding|login)/i.test(location.pathname)) { step("stop").catch(() => {}); return note(`Sign in, then press ▶ on "${name}" again.`, 12000); }

    let stopped = false;
    const stop = e => { if (e.isTrusted && !stopped) { stopped = true; note(null); step("stop").catch(() => {}); } };
    addEventListener("pointerdown", stop, true);
    addEventListener("keydown", stop, true);

    // --- on the title's own page: follow its play button ---
    if (task.play) {
      const { id, episode } = task.play;
      const film = task.kind === "movie";
      const link = () => [...document.querySelectorAll(`a[href*="/watch/${id}"]`)].map(a => new URL(a.href, location.href))
        .find(u => u.origin === location.origin && u.pathname === `/watch/${id}` && (film || u.searchParams.get("episode_id") === episode));
      let to = null;
      if (location.pathname.startsWith(`/title/${id}`) && (film || episode)) {
        note(`Opening "${name}"…`);
        for (let i = 0; i < 20 && !stopped && !(to = link()); i++) await pause(250);
      }
      if (stopped) return;
      stopped = true;
      await step("stop");
      if (to) location.assign(to.href);
      else if (!location.pathname.startsWith(`/title/${id}`)) note(`FaselPlus didn't open the page of "${name}".`, 12000);
      else note(film ? "Press the yellow play button to start." : "Pick the episode you want.", 5000);
      return;
    }
    note(`Finding "${name}"…`);

    // --- Browse lists ---
    if (task.year && !task.searched) {
      const lists = await browseLists(task, pause);
      let failed = 0, read = 0;
      for (const filters of lists) {
        for (let page = 1, end = false; !end && page < 200; page += 6) {
          const got = await Promise.all([0, 1, 2, 3, 4, 5].map(i => browsePage(filters, page + i)));
          if (stopped) return;
          const ok = got.filter(Boolean);
          failed += got.length - ok.length; read += ok.length;
          const r = await step("links", { links: ok.flatMap(g => g.links) });
          if (stopped) return;
          if (r?.url) { note(`Opening "${name}"…`); location.assign(r.url); return; }
          end = !ok.length || ok.some(g => g.last);
        }
        if (failed > 11) break;                            // the site is down: don't keep you waiting
      }
      if (read || failed) {
        stopped = true;
        step("stop").catch(() => {});
        return note(failed ? `FaselPlus isn't loading its lists properly right now, so I may have missed "${name}". Try again in a bit.`
          : `Couldn't find "${name}" on FaselPlus. If it's there, open it once and I'll remember it.`, 12000);
      }
    }

    // --- the site's search box ---
    let sentLinks = "", searchedAt = 0, submitted = false, revealed = false, box = null;
    const start = Date.now();
    while (!stopped && Date.now() - start < 20000) {
      const links = pageLinks();
      const sig = links.map(l => l.url).join();
      if (sig !== sentLinks) {
        sentLinks = sig;
        const r = await step("links", { links });
        if (stopped) return;
        if (r?.url) { note(`Opening "${name}"…`); location.assign(r.url); return; }
      }
      const waited = Date.now() - start;
      if (!task.searched && !searchedAt && waited > 1500) {
        box = searchBox();
        if (box) {
          searchedAt = Date.now();
          await step("searched");
          if (stopped) return;
          typeInto(box, name);
        } else if (!revealed) { revealed = true; searchIcon()?.click(); }
        else if (waited > 6000) break;
      } else if (searchedAt && !submitted && Date.now() - searchedAt > 2000) {
        submitted = true;                    // no live results showed up: press Enter for real
        submit(box);
      } else if (task.searched && waited > 10000) break;
      await pause(400);
    }
    if (stopped) return;
    stopped = true;
    step("stop").catch(() => {});
    note(`Couldn't find "${name}" on FaselPlus. If it's there, open it once and I'll remember it.`, 12000);
  }

  // Which Browse lists to read: the title's year first, then the years beside it (the site and TMDB
  // sometimes disagree), then that year with every type. Years are the site's own numbers, so they're
  // read from the page's drop-down.
  const SITE_KINDS = { movie: "foreign_movies", series: "series", anime: "anime_series" };
  async function browseLists(task, pause) {
    if (location.pathname.replace(/\/$/, "") !== "/explore") return [];
    for (let i = 0; i < 20 && !document.querySelector('select[name="years"]'); i++) await pause(250);
    const year = d => [...document.querySelectorAll('select[name="years"] option')].find(o => o.textContent.trim() === String(task.year + d))?.value;
    const kind = SITE_KINDS[task.kind];
    return [[kind, 0], [kind, 1], [kind, -1], [null, 0]].filter(([k, d]) => year(d) && (k || !d))
      .map(([k, d]) => ({ ...(k && { title_type: k }), years: year(d) }));
  }

  // One page (24 titles) of a Browse list, the same way the site's own page asks for it. Null if it failed twice.
  async function browsePage(filters, page) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch("/api/explore", { method: "POST", headers: { "X-Requested-With": "XMLHttpRequest" },
          body: new URLSearchParams({ ...filters, page_number: page }), signal: AbortSignal.timeout(12000) });
        if (!res.ok) continue;
        const data = await res.json();
        const cards = new DOMParser().parseFromString(data.html || "", "text/html").querySelectorAll(".card-visible a[href]");
        return { links: pageLinks(cards), last: cards.length < 24 || !data.nextPage };
      } catch { /* slow or broken answer: once more */ }
    }
    return null;
  }

  function pageLinks(anchors = document.querySelectorAll("a[href]")) {
    const out = [];
    const short = x => (x || "").replace(/\s+/g, " ").trim().slice(0, 160);
    for (const a of anchors) {
      let url; try { url = new URL(a.href, location.href); } catch { continue; }
      if (url.origin !== location.origin || url.pathname === "/" || url.href.split("#")[0] === location.href.split("#")[0]) continue;
      // The name is sometimes next to the poster link, inside the same card.
      let card = a;
      while (card.parentElement && card.parentElement !== document.body
        && new Set([...card.parentElement.querySelectorAll("a[href]")].map(x => x.href)).size === 1) card = card.parentElement;
      const raw = [a.getAttribute("title"), a.getAttribute("aria-label"), ...[...card.querySelectorAll("img[alt]")].map(i => i.alt),
        ...[...card.querySelectorAll('[class*="title" i], [class*="name" i], h1, h2, h3, h4, h5, h6')].slice(0, 6).map(n => n.textContent), a.textContent, card.textContent]
        .map(short).filter(Boolean);
      const names = new Set();
      for (const r of raw) {
        const clean = WTReader.cleanTitle(r).replace(/\s*\d+\.\d$/, "").trim();
        for (const n of [r, clean, clean.replace(/\s+(19|20)\d{2}$/, "")]) {
          if (!n) continue;
          names.add(n);
          if (/[\u0600-\u06ff]/.test(n) && /[a-z]/i.test(n)) names.add(short(n.replace(/[\u0600-\u06ff]+/g, " ")));
        }
      }
      if (names.size) out.push({ url: url.href, names: [...names], text: raw.join(" ") });
      if (out.length >= 600) break;
    }
    return out;
  }

  const SEARCH_WORD = /search|بحث|ابحث/i;
  const visible = n => !!n.getClientRects().length && getComputedStyle(n).visibility !== "hidden";
  function searchBox() {
    const boxes = [...document.querySelectorAll("input")].filter(i => /^(text|search)$/.test(i.type) && !i.disabled && !i.readOnly && visible(i));
    return boxes.find(i => i.type === "search")
      || boxes.find(i => SEARCH_WORD.test([i.name, i.id, i.className, i.placeholder, i.getAttribute("aria-label"), i.form?.action, i.form?.className, i.form?.id].join(" ")))
      || boxes.find(i => /^(q|s|query|keyword|term)$/i.test(i.name)) || null;
  }
  function searchIcon() {
    return [...document.querySelectorAll('a, button, [role="button"], [class*="search" i]')].find(n => visible(n)
      && !/^(INPUT|FORM)$/.test(n.tagName) && n.textContent.trim().length < 30
      && SEARCH_WORD.test([n.className?.baseVal ?? n.className, n.id, n.title, n.getAttribute("aria-label"), n.getAttribute("href"), n.textContent,
        n.querySelector("i, svg, img")?.getAttribute("class")].join(" ")));
  }
  function typeInto(input, text) {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, text);
    for (const type of ["input", "change"]) input.dispatchEvent(new Event(type, { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent("keyup", { key: text.slice(-1), bubbles: true }));
  }
  function submit(input) {
    const enter = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
    const go = input.dispatchEvent(new KeyboardEvent("keydown", enter));
    input.dispatchEvent(new KeyboardEvent("keyup", enter));
    if (go && input.form) input.form.requestSubmit();
  }

  let noteHost = null;
  function note(text, hideAfter = 0) {
    noteHost?.remove(); noteHost = null;
    if (!text) return;
    const host = noteHost = document.createElement("div");
    host.style.cssText = "position:fixed;right:24px;bottom:24px;z-index:2147483647;";
    const div = document.createElement("div");
    div.dir = "ltr"; div.textContent = text;
    div.style.cssText = "max-width:330px;padding:12px 16px;border-radius:14px;font:600 14px Inter,'Segoe UI',system-ui,sans-serif;color:#F2F0FF;background:rgba(23,22,58,.94);border:1px solid rgba(185,140,255,.45);box-shadow:0 0 30px rgba(124,92,255,.35)";
    host.attachShadow({ mode: "open" }).append(div);
    document.documentElement.append(host);
    if (hideAfter) setTimeout(() => host.remove(), hideAfter);
  }

  // --- Rate it when it ends ------------------------------------------------------------------
  let rateHost = null;
  function placeRateHost() {
    if (!rateHost) return;
    const fs = document.fullscreenElement;
    const parent = fs && fs.tagName !== "VIDEO" && fs.tagName !== "IFRAME" ? fs : document.documentElement;
    if (rateHost.parentNode !== parent) parent.append(rateHost);
  }
  document.addEventListener("fullscreenchange", placeRateHost);
  function showRateCard(m) {
    rateHost?.remove();
    rateHost = document.createElement("div");
    rateHost.style.cssText = "position:fixed;right:24px;bottom:24px;z-index:2147483647;";
    const root = rateHost.attachShadow({ mode: "open" });
    const esc = x => String(x ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    root.innerHTML = `<style>
      * { box-sizing: border-box; font-family: Inter, "Segoe UI", system-ui, sans-serif; }
      .card { display:flex; gap:12px; width:330px; padding:14px; border-radius:18px; color:#F2F0FF; background:rgba(23,22,58,.94);
        border:1px solid rgba(185,140,255,.45); box-shadow:0 0 30px rgba(124,92,255,.35),0 12px 40px rgba(0,0,0,.5);
        backdrop-filter:blur(8px); animation:in .32s cubic-bezier(.2,.8,.2,1) both; }
      .card.out { animation:out .22s ease both; }
      @keyframes in { from { opacity:0; transform:translateY(16px) scale(.97); } }
      @keyframes out { to { opacity:0; transform:translateY(16px); } }
      img, .ph { width:56px; height:84px; border-radius:8px; object-fit:cover; flex:none; background:linear-gradient(160deg,#2B4C9B,#3A2F7A); }
      .body { flex:1; min-width:0; display:flex; flex-direction:column; gap:4px; }
      .top { display:flex; align-items:center; gap:6px; font-size:12px; color:#5EEAD4; font-weight:600; }
      .x { margin-left:auto; background:none; border:none; color:#ABA7D6; font-size:16px; cursor:pointer; padding:0 2px; }
      .nm { font-weight:700; font-size:15px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
      .ask { font-size:12px; color:#ABA7D6; }
      .stars { display:inline-flex; gap:3px; margin-top:2px; }
      .star { position:relative; width:26px; height:26px; font-size:26px; line-height:1; }
      .star span { position:absolute; inset:0; text-align:center; }
      .bg { color:#3B3875; } .fg { color:#FFC93C; text-shadow:0 0 10px rgba(255,201,60,.5); overflow:hidden; width:0; }
      .star[data-f="h"] .fg { width:50%; } .star[data-f="f"] .fg { width:100%; }
      .star button { position:absolute; top:0; bottom:0; width:50%; border:none; background:none; padding:0; cursor:pointer; z-index:1; }
      .star .l { left:0; } .star .r { right:0; }
      .star.pop { animation:pop .28s ease; } @keyframes pop { 50% { transform:scale(1.3); } }
      .done { font-size:12px; color:#5EEAD4; min-height:16px; }
      button:focus-visible { outline:2px solid #B98CFF; outline-offset:2px; border-radius:4px; }
    </style>
    <div class="card" role="dialog" aria-label="Rate ${esc(m.name)}">
      ${m.poster ? `<img src="${esc(m.poster)}" alt="">` : `<div class="ph"></div>`}
      <div class="body">
        <div class="top">✓ ${esc(m.label)}<button class="x" aria-label="Not now" title="Not now">✕</button></div>
        <div class="nm" title="${esc(m.name)}">${esc(m.name)}</div>
        <div class="ask">${esc(m.ask)}</div>
        <div class="stars" role="group" aria-label="Your rating"></div>
        <div class="done" aria-live="polite"></div>
      </div></div>`;
    const card = root.querySelector(".card");
    const box = root.querySelector(".stars");
    let value = m.rating;
    const stars = [];
    const paint = v => stars.forEach((st, i) => { const f = (v || 0) - i; st.dataset.f = f >= 1 ? "f" : f >= .5 ? "h" : "n"; });
    for (let i = 1; i <= 5; i++) {
      const st = document.createElement("span");
      st.className = "star";
      st.innerHTML = `<span class="bg">★</span><span class="fg">★</span>`;
      for (const v of [i - .5, i]) {
        const b = document.createElement("button");
        b.className = v % 1 ? "l" : "r";
        b.setAttribute("aria-label", `${v} stars`); b.title = `${v} stars`;
        b.onmouseenter = b.onfocus = () => paint(v);
        b.onclick = async () => {
          value = v; paint(v);
          st.classList.remove("pop"); void st.offsetWidth; st.classList.add("pop");
          let r = null;
          try { r = await chrome.runtime.sendMessage({ type: "rate", key: m.key, rating: v }); } catch {}
          root.querySelector(".done").textContent = r?.ok ? `Saved: ${v} stars` : "Couldn't save. Rate it in the popup.";
          clearTimeout(timer); timer = setTimeout(close, 1800);
        };
        st.append(b);
      }
      stars.push(st); box.append(st);
    }
    box.onmouseleave = () => paint(value);
    paint(value);
    const close = () => { card.classList.add("out"); setTimeout(() => { rateHost?.remove(); rateHost = null; }, 230); };
    root.querySelector(".x").onclick = close;
    let timer = setTimeout(close, 25000);
    card.onmouseenter = () => clearTimeout(timer);
    card.onmouseleave = () => { clearTimeout(timer); timer = setTimeout(close, 8000); };
    placeRateHost();
  }

  // --- Import from the site's own watch history page (/watch-history) ----------------------
  // Reads the cards already on the page (no extra requests) and offers to add them.
  if (isTop) {
    let panelHost = null, catalogueById = null, debounce = null;
    const showId = href => { try { return (new URL(href, location.href).pathname.match(/\d+/) || [])[0] || null; } catch { return null; } };
    async function loadCatalogue() {
      if (catalogueById) return catalogueById;
      catalogueById = {};
      try {
        const { catalogue = {} } = await chrome.storage.local.get("catalogue");
        for (const v of Object.values(catalogue)) { const id = showId(v.url); if (id && !catalogueById[id]) catalogueById[id] = v.name; }
      } catch {}
      return catalogueById;
    }
    function cardName(a) {
      const named = a.querySelector('[class*="title" i], [class*="name" i], h2, h3, h4');
      const box = a.closest("li, article, [class*='card' i], [class*='item' i]") || a;
      const tries = [a.getAttribute("title"), a.getAttribute("aria-label"), a.querySelector("img[alt]")?.alt, named?.textContent,
        box.querySelector('[class*="title" i], h2, h3, h4')?.textContent, a.textContent];
      for (const x of tries) {
        const n = WTReader.cleanTitle((x || "").replace(/\s+/g, " ").trim()).replace(/\s+(19|20)\d{2}$/, "").trim();
        if (n.length >= 2 && n.length <= 80 && !NAV_WORDS.test(n) && !/^\d+$/.test(n) && !/^(poster|image|صورة)$/i.test(n)) return n;
      }
      return null;
    }
    async function scanHistory() {
      const type = new URL(location.href).searchParams.get("type") || "";
      const kind = /movie|film|فيلم/i.test(type) ? "movie" : "series";
      const byId = await loadCatalogue();
      const groups = new Map();
      let unnamed = 0;
      const seenHref = new Set();
      for (const a of document.querySelectorAll("a[href]")) {
        if (!a.querySelector("img") && !a.closest("[class*='card' i]")) continue;
        let url; try { url = new URL(a.href, location.href); } catch { continue; }
        if (url.origin !== location.origin || !/\d/.test(url.pathname) || /watch-history/.test(url.pathname)) continue;
        if (seenHref.has(url.href)) continue;
        seenHref.add(url.href);
        const id = showId(url.href);
        let name = cardName(a) || (id && byId[id]) || null;
        if (!name) { unnamed++; continue; }
        const box = a.closest("li, article, [class*='card' i], [class*='item' i]") || a;
        const info = WTReader.readPage(url.href, "", `${name} ${box.textContent || ""} ${a.querySelector("img[alt]")?.alt || ""}`.replace(/\s+/g, " "));
        const k = WTReader.slug(name);
        const g = groups.get(k) || { key: k, name, kind: info?.kind === "anime" ? "anime" : kind, url: url.href, tags: [], count: 0 };
        g.count++;
        if (kind !== "movie" && info?.episode != null) { const tag = `${info.season ?? 1}x${info.episode}`; if (!g.tags.includes(tag)) g.tags.push(tag); }
        groups.set(k, g);
      }
      return { items: [...groups.values()], unnamed, kind };
    }
    function drawPanel(state) {
      if (!panelHost) {
        panelHost = document.createElement("div");
        panelHost.style.cssText = "position:fixed;left:20px;bottom:20px;z-index:2147483647;";
        panelHost.attachShadow({ mode: "open" });
        document.documentElement.append(panelHost);
      }
      const root = panelHost.shadowRoot;
      const css = `<style>
        :host, * { box-sizing: border-box; font-family: Inter, "Segoe UI", system-ui, sans-serif; }
        .pill { background:#FF2E88; color:#fff; border:none; border-radius:999px; padding:10px 18px; font-weight:700; font-size:14px; cursor:pointer;
          box-shadow:0 0 0 1px rgba(255,46,136,.6),0 0 18px rgba(255,46,136,.55); }
        .card { width:360px; max-height:70vh; display:flex; flex-direction:column; background:#17163A; color:#F2F0FF; border:1px solid #2C2A5E;
          border-radius:18px; box-shadow:0 0 0 1px rgba(185,140,255,.35),0 0 30px rgba(124,92,255,.25),0 12px 40px rgba(0,0,0,.4); overflow:hidden; }
        .head { padding:14px 16px 8px; font-weight:700; font-size:16px; display:flex; justify-content:space-between; align-items:center; }
        .x { background:none; border:none; color:#ABA7D6; font-size:18px; cursor:pointer; }
        .note { padding:0 16px 8px; font-size:12px; color:#ABA7D6; line-height:1.4; }
        ul { list-style:none; margin:0; padding:0 8px; overflow:auto; flex:1; }
        li { display:flex; gap:10px; align-items:center; padding:7px 8px; border-radius:10px; font-size:13px; }
        li:hover { background:#201E4A; }
        li span.n { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        li span.s { color:#ABA7D6; font-size:12px; }
        input { accent-color:#FF2E88; width:16px; height:16px; }
        .foot { padding:12px 16px; display:flex; gap:10px; align-items:center; border-top:1px solid #2C2A5E; }
        .go { background:#FF2E88; color:#fff; border:none; border-radius:10px; padding:8px 14px; font-weight:700; cursor:pointer; }
        .go:disabled { opacity:.5; cursor:default; }
        .msg { font-size:12px; color:#5EEAD4; }
        .bad { color:#FFB547; }
      </style>`;
      if (state.mode === "button") {
        if (!state.items.length) { root.innerHTML = state.unnamed ? `${css}<button class="pill" id="dbg">Watch Tracker can't read this list</button>` : ""; }
        else root.innerHTML = `${css}<button class="pill" id="open">Import ${state.items.length} to Watch Tracker</button>`;
        root.getElementById("open")?.addEventListener("click", () => drawPanel({ ...state, mode: "panel" }));
        root.getElementById("dbg")?.addEventListener("click", async () => {
          const sample = [...document.querySelectorAll("a[href] img")].slice(0, 6).map(i => i.closest("a").outerHTML.slice(0, 600));
          try { await navigator.clipboard.writeText(JSON.stringify({ url: location.href, sample }, null, 1)); alert("Page info copied. Paste it to Claude so the importer can learn this page."); } catch {}
        });
        return;
      }
      const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
      const label = it => it.kind === "movie" ? "Movie · Finished"
        : `${it.tags.length ? `${it.tags.length} episode${it.tags.length > 1 ? "s" : ""}` : `${it.count} episode${it.count > 1 ? "s" : ""}`} · Watching`;
      root.innerHTML = `${css}<div class="card">
        <div class="head">Import from your history <button class="x" id="close" aria-label="Close">✕</button></div>
        <div class="note">Movies go in as Finished, shows as Watching. Untick anything you didn't finish.
          This page loads more as you scroll, so scroll to the bottom first to include everything.
          ${state.unnamed ? `<br>${state.unnamed} card${state.unnamed > 1 ? "s" : ""} had no readable name and are left out.` : ""}</div>
        <ul>${state.items.map((it, i) => `<li><input type="checkbox" data-i="${i}" checked aria-label="${esc(it.name)}"><span class="n" title="${esc(it.name)}">${esc(it.name)}</span><span class="s">${label(it)}</span></li>`).join("")}</ul>
        <div class="foot"><button class="go" id="go">Import ${state.items.length}</button><span class="msg" id="msg"></span></div></div>`;
      const boxes = [...root.querySelectorAll("input[type=checkbox]")];
      const go = root.getElementById("go");
      const count = () => { const n = boxes.filter(b => b.checked).length; go.textContent = `Import ${n}`; go.disabled = !n; };
      boxes.forEach(b => b.addEventListener("change", count));
      root.getElementById("close").addEventListener("click", () => drawPanel({ ...state, mode: "button" }));
      go.addEventListener("click", async () => {
        const picked = boxes.filter(b => b.checked).map(b => state.items[+b.dataset.i]);
        go.disabled = true; go.textContent = "Importing…";
        let r = null;
        try { r = await chrome.runtime.sendMessage({ type: "importHistory", items: picked }); } catch {}
        const msg = root.getElementById("msg");
        if (r?.ok) { msg.className = "msg"; msg.textContent = `Done: ${r.added} added, ${r.updated} updated. Details and posters follow in the library.`; go.textContent = "Imported"; }
        else { msg.className = "msg bad"; msg.textContent = "Couldn't import. Reload the extension and try again."; go.disabled = false; go.textContent = "Try again"; }
      });
    }
    async function refreshImporter() {
      if (!/\/watch-history/.test(location.pathname)) { if (panelHost) { panelHost.remove(); panelHost = null; } return; }
      const open = panelHost?.shadowRoot?.querySelector(".card");
      if (open) return;               // don't redraw under the person while the list is open
      const state = await scanHistory();
      drawPanel({ ...state, mode: "button" });
    }
    new MutationObserver(() => { clearTimeout(debounce); debounce = setTimeout(refreshImporter, 1200); })
      .observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(refreshImporter, 2000);
  }

  const hooked = new WeakSet();
  function hook(video) {
    if (hooked.has(video)) return;
    hooked.add(video);
    let sentFor = null; // "epoch|src" we already reported

    const check = () => {
      const d = video.duration;
      if (!d || !isFinite(d) || d < MIN_LENGTH_SEC) return;
      const id = `${epoch}|${video.currentSrc}`;
      if (sentFor === id) return;
      if (video.ended || video.currentTime / d >= DONE_AT) {
        sentFor = id;
        send({ type: "watched", fromTop: isTop, ...(isTop ? pageInfo() : {}), progress: video.currentTime / d });
      }
    };
    video.addEventListener("timeupdate", check);
    video.addEventListener("ended", check);
  }

  setInterval(() => document.querySelectorAll("video").forEach(hook), 2000);
})();
