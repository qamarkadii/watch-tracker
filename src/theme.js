// theme.js — clean light or anime neon. Saved choice: "light", "neon" or "auto" (follows Windows).
// Loaded as a plain script in every page's <head>, so the look is set before anything shows.
(() => {
  const DEFAULT = "neon";
  const dark = matchMedia("(prefers-color-scheme: dark)");
  let choice = DEFAULT;

  function apply() {
    const look = choice === "auto" ? (dark.matches ? "neon" : "light") : choice;
    document.documentElement.dataset.theme = look;
    for (const b of document.querySelectorAll(".theme-switch")) {
      b.textContent = look === "neon" ? "✦ Neon" : "☀ Light";
      b.title = choice === "auto" ? "Following Windows. Click to switch." : "Switch look";
    }
  }

  chrome.storage.local.get("theme").then(({ theme }) => { choice = theme || DEFAULT; apply(); });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === "local" && c.theme) { choice = c.theme.newValue || DEFAULT; apply(); }
  });
  dark.addEventListener("change", apply);

  // Any element with class "theme-switch" flips between the two looks.
  document.addEventListener("click", e => {
    const b = e.target.closest(".theme-switch");
    if (!b) return;
    const now = document.documentElement.dataset.theme;
    chrome.storage.local.set({ theme: now === "neon" ? "light" : "neon" });
  });
  document.addEventListener("DOMContentLoaded", apply);
})();
