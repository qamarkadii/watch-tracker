// ui.js — small shared building blocks for the popup and the library.
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "style") n.setAttribute("style", v);
    else if (k.startsWith("on") && typeof v === "function") n.addEventListener(k.slice(2), v);
    else if (k.startsWith("aria") || k.startsWith("data") || k === "role" || k === "for") n.setAttribute(k.replace(/^aria(?=[A-Z])/, "aria-").replace(/^data(?=[A-Z])/, "data-").toLowerCase(), v);
    else n[k] = v;
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false && kid !== "") n.append(kid);
  return n;
}

const SVGNS = "http://www.w3.org/2000/svg";
export function tickSvg() {
  const s = document.createElementNS(SVGNS, "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(SVGNS, "path");
  p.setAttribute("d", "M5 12.5l4.5 4.5L19 7.5"); p.setAttribute("fill", "none");
  p.setAttribute("stroke", "currentColor"); p.setAttribute("stroke-width", "2.6");
  p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round");
  s.append(p);
  return s;
}

export function pop(node, cls = "pop") {
  node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls);
}

// Five stars with half steps (0.5 … 5). Click the left half of a star for x.5, the right half
// for a whole star; click the current value again to clear it. Pops the clicked star.
export function fmtRating(v) { return v == null ? "" : Number.isInteger(v) ? String(v) : v.toFixed(1); }
export function starsEl(value, onChange, { mini = false } = {}) {
  const wrap = el("span", { class: "stars" + (mini ? " mini" : ""), role: mini ? "img" : "group",
    ariaLabel: mini ? `${fmtRating(value) || 0} of 5 stars` : "Your rating", title: mini && value ? `${fmtRating(value)} / 5` : null });
  const stars = [];
  const paint = v => stars.forEach((st, i) => {
    const f = Math.max(0, Math.min(1, (v || 0) - i));
    st.dataset.fill = f >= 1 ? "full" : f >= .5 ? "half" : "none";
  });
  for (let i = 1; i <= 5; i++) {
    const st = el("span", { class: "star" }, el("span", { class: "bg", textContent: "★", ariaHidden: "true" }), el("span", { class: "fg", textContent: "★", ariaHidden: "true" }));
    if (!mini) for (const v of [i - .5, i]) {
      const b = el("button", { type: "button", class: v % 1 ? "half-l" : "half-r", title: `${fmtRating(v)} star${v === 1 ? "" : "s"}`, ariaLabel: `${fmtRating(v)} stars` });
      b.addEventListener("mouseenter", () => paint(v));
      b.addEventListener("focus", () => paint(v));
      b.addEventListener("click", () => { pop(st); paint(value === v ? null : v); setTimeout(() => onChange(value === v ? null : v), 120); });
      st.append(b);
    }
    stars.push(st); wrap.append(st);
  }
  if (!mini) {
    wrap.addEventListener("mouseleave", () => paint(value));
    wrap.addEventListener("focusout", e => { if (!wrap.contains(e.relatedTarget)) paint(value); });
  }
  paint(value);
  return wrap;
}

export function posterEl(src, w, h, cls = "") {
  return src ? el("img", { class: `poster ${cls}`, src, alt: "", loading: "lazy", style: `width:${w}px;height:${h}px` })
             : el("div", { class: `poster empty ${cls}`, textContent: "▶", style: `width:${w}px;height:${h}px` });
}

// Banner picture. TMDB backdrops are asked for at 1280px (older saved ones were 780px, which looked soft
// on a wide card). When only a poster exists, it's shown whole over a blurred copy of itself instead
// of being cropped to a strip of someone's waist.
export function sharp(src) { return src ? src.replace("/t/p/w780/", "/t/p/w1280/") : src; }
export function backdropEl(src, height, extra = "", { poster = false } = {}) {
  const box = el("div", { class: "backdrop" + (poster ? " blurfill" : ""), style: `height:${height}px;${extra}` });
  if (src) {
    const show = img => img.addEventListener("load", () => img.classList.add("loaded"));
    if (poster) {
      const fill = el("img", { src, alt: "", class: "fill" }); show(fill);
      const main = el("img", { src, alt: "", class: "main" }); show(main);
      box.append(fill, main);
    } else {
      const img = el("img", { src: sharp(src), alt: "" }); show(img);
      box.append(img);
    }
  }
  return box;
}
// Backdrop if there is one, else the poster shown whole over a blur.
export function bannerEl(meta, height, extra = "") {
  return meta?.backdrop ? backdropEl(meta.backdrop, height, extra) : backdropEl(meta?.poster, height, extra, { poster: !!meta?.poster });
}

// Progress bar that fills from 0 on first show.
export function barEl(pct, extraClass = "") {
  const fill = el("span");
  const bar = el("div", { class: `bar ${extraClass}`, role: "progressbar", ariaValuemin: "0", ariaValuemax: "100", ariaValuenow: String(Math.round(pct)) }, fill);
  requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = `${Math.max(0, Math.min(100, pct))}%`; }));
  return bar;
}

// Segmented control with a highlight that slides to the chosen option.
export function segmented(options, current, onPick) {
  const slider = el("span", { class: "slider", ariaHidden: "true" });
  const box = el("div", { class: "segmented", role: "group" }, slider);
  const buttons = options.map(([value, label]) => {
    const b = el("button", { type: "button", textContent: label, ariaPressed: String(current === value) });
    b.addEventListener("click", () => {
      buttons.forEach(x => x.setAttribute("aria-pressed", String(x === b)));
      place(b);
      setTimeout(() => onPick(value), 220);
    });
    box.append(b);
    return b;
  });
  function place(b) {
    if (!b) { slider.style.opacity = "0"; return; }
    slider.style.opacity = "1";
    slider.style.width = `${b.offsetWidth}px`;
    slider.style.transform = `translateX(${b.offsetLeft - 3}px)`;
  }
  requestAnimationFrame(() => place(buttons.find(b => b.getAttribute("aria-pressed") === "true")));
  return box;
}

export function epLabel(tag) {
  if (!tag) return "";
  const [s, e] = tag.split("x");
  return `S${s} E${e}`;
}

export function hours(min) {
  if (!min) return "0 h";
  return min < 60 ? `${Math.round(min)} min` : `${Math.round(min / 6) / 10} h`;
}

export function dayLabel(ms) {
  if (!ms) return "";
  return new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function agoLabel(ms) {
  if (!ms) return "";
  const s = (Date.now() - ms) / 1000;
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return dayLabel(ms);
}

export const KIND = { movie: "Movie", series: "Show", anime: "Anime", unknown: "Title" };
