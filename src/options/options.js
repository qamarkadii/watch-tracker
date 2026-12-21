import { testToken } from "../meta/tmdb.js";
import { exportAll, importAll } from "../db.js";
import { agoLabel } from "../ui.js";

const $ = id => document.getElementById(id);
const input = $("token");
const say = (node, text, ok) => { node.textContent = text; node.className = "msg" + (ok == null ? " muted" : ok ? " ok" : " bad"); };

chrome.storage.local.get(["tmdbToken", "alertsOn", "alertsCheckedAt", "askRating"]).then(({ tmdbToken, alertsOn = true, alertsCheckedAt, askRating = true }) => {
  $("askrating").checked = askRating;
  if (tmdbToken) { input.value = tmdbToken; say($("msg"), "A key is saved.", true); }
  $("alerts").checked = alertsOn;
  if (alertsCheckedAt) say($("check-msg"), `Last checked ${agoLabel(alertsCheckedAt)}.`);
});

$("show").onclick = e => {
  input.type = input.type === "password" ? "text" : "password";
  e.target.textContent = input.type === "password" ? "Show" : "Hide";
};

$("save").onclick = async () => {
  const token = input.value.trim();
  if (!token) return say($("msg"), "Paste the token first.", false);
  say($("msg"), "Testing…");
  try {
    if (await testToken(token)) {
      await chrome.storage.local.set({ tmdbToken: token });
      say($("msg"), "Key works and is saved.", true);
      chrome.runtime.sendMessage({ type: "enrichAll" }).catch(() => {});
    } else say($("msg"), "TMDB didn't accept that key.", false);
  } catch (e) { say($("msg"), e.message, false); }
};

$("clear").onclick = async () => {
  await chrome.storage.local.remove("tmdbToken");
  input.value = "";
  say($("msg"), "Key removed.", true);
};

$("askrating").onchange = e => chrome.storage.local.set({ askRating: e.target.checked });
$("alerts").onchange = e => chrome.storage.local.set({ alertsOn: e.target.checked });

$("check").onclick = async () => {
  say($("check-msg"), "Checking your shows…");
  const r = await chrome.runtime.sendMessage({ type: "checkEpisodes" });
  if (!r?.ok) return say($("check-msg"), `Couldn't check: ${r?.error}`, false);
  if (!$("alerts").checked) return say($("check-msg"), "Alerts are off, so nothing was checked.");
  say($("check-msg"), r.found.length ? `New: ${r.found.map(f => f.name).join(", ")}.` : `Checked ${r.checked} show${r.checked === 1 ? "" : "s"}, nothing new since last time.`, true);
};

$("match").onclick = async () => {
  const m = $("match-msg");
  say(m, "Working… anime are looked up one every few seconds, so a big library takes a while.");
  const r = await chrome.runtime.sendMessage({ type: "enrichAll", manual: true });
  if (!r?.ok) return say(m, `Stopped: ${r?.error}`, false);
  if (r.failed) return say(m, `${r.done} updated, ${r.failed} failed. First problem: ${r.firstError}`, false);
  if (!r.done && r.skipped) return say(m, "Nothing updated: save a working TMDB key above first.", false);
  say(m, r.done ? `${r.done} updated. Open your library to see them.` : "Everything already has details.", true);
};

$("export").onclick = async () => {
  const data = await exportAll();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `watch-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  say($("backup-msg"), "Backup saved to your Downloads.", true);
};

$("import-btn").onclick = () => $("import").click();
$("import").onchange = async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const n = await importAll(JSON.parse(await file.text()));
    say($("backup-msg"), `Restored ${n} titles.`, true);
  } catch (err) {
    say($("backup-msg"), `Couldn't restore: ${err.message}`, false);
  }
  e.target.value = "";
};
