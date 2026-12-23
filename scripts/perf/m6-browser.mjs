// M6.5, NFR-01 second half: "the first map can be used within 5 seconds", measured in a real browser.
// Chrome headless loads the page with its cache switched off (every trial is a first visit) and the clock
// stops when the map can be used: the map exists, its stations are drawn and the list beside it is filled.
// Map tiles come from the public tile server and are not waited for: the stations are usable without them.
//
//   node --env-file=.env.local scripts/perf/m6-browser.mjs [trials=100]
// Runs `next start` on the local performance database (port 3224). Writes var/perf/m6-browser.json.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buka } from "../../tests/peramban/cdp.mjs";
import { credentialFile, perfUrl } from "./prepare.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PORT = Number(process.env.PORT_PERF ?? 3224);
const ORIGIN = `http://localhost:${PORT}`;
const TRIALS = Number(process.argv[2] ?? 100);
const url = perfUrl();
const server = spawn(path.join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(PORT)], { cwd: ROOT, env: { ...process.env, DATABASE_URL: url, APP_BASE_URL: ORIGIN, LOG_LEVEL: "error", FILE_STORAGE_DIR: path.join(ROOT, "var/files-perf") }, stdio: ["ignore", "ignore", "inherit"] });
const stop = () => { try { server.kill(); } catch {} };
process.once("exit", stop);
let ready = false;
for (let i = 0; i < 100 && !ready; i++) {
  try { ready = (await fetch(ORIGIN + "/", { redirect: "manual" })).status === 200; } catch { /* not yet */ }
  if (!ready) await new Promise((r) => setTimeout(r, 300));
}
if (!ready) { stop(); throw new Error("server kinerja tidak menjawab"); }

const email = "tenant01@brightspace.test";
const line = fs.readFileSync(credentialFile, "utf-8").split("\n").find((l) => l.startsWith(email + " "));
const login = await fetch(`${ORIGIN}/api/v1/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: line.slice(email.length + 1).trim() }) });
const session = login.headers.getSetCookie().find((c) => c.startsWith("bs_session=")).split(";")[0].split("=");

const b = await buka({ lebar: 1366, tinggi: 768 });
await b.kirim("Network.enable");
await b.kirim("Network.setCacheDisabled", { cacheDisabled: true });
await b.kirim("Network.setCookie", { name: session[0], value: session[1], url: ORIGIN, httpOnly: true });
const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];

/** Loads `route` and returns the milliseconds from the start of navigation until `usable` holds in the page. */
async function untilUsable(route, usable) {
  // The check runs inside the page on every frame, so the time is the page's own clock, not the polling interval.
  const script = await b.kirim("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const check = () => { try { if (${usable}) { window.__usableAt = performance.now(); return; } } catch {} requestAnimationFrame(check); }; requestAnimationFrame(check); })();` });
  await b.kirim("Page.navigate", { url: ORIGIN + route });
  let at = null;
  for (let i = 0; i < 400 && at === null; i++) {
    await b.jeda(25);
    try { at = (await b.nilai("window.__usableAt ?? null")); } catch { /* navigating */ }
  }
  await b.kirim("Page.removeScriptToEvaluateOnNewDocument", { identifier: script.identifier });
  return at;
}
const paths = [
  { name: "Peta jelajah lahan (/map/lahan), publik", route: "/map/lahan", usable: `document.querySelector(".leaflet-container") && document.querySelectorAll(".leaflet-marker-pane > *").length > 0 && document.querySelectorAll("[data-spbu]").length > 0` },
  { name: "Peta analisis (/dashboard/geo), setelah login", route: "/dashboard/geo", usable: `document.querySelector("[data-geo-workspace]")?.dataset.mapMatched !== "" && document.querySelector("[data-geo-workspace] .leaflet-container") && document.querySelectorAll("[data-geo-list] > li").length > 0` },
  { name: "Dashboard Manager lengkap dengan angka (/dashboard)", route: "/dashboard", usable: `document.querySelector("[data-role-dashboard]") && !document.querySelector("[data-bi-loading]")`, as: "manager.uji@brightspace.test" },
];
const rows = [];
for (const p of paths) {
  if (p.as) {
    const l = fs.readFileSync(credentialFile, "utf-8").split("\n").find((x) => x.startsWith(p.as + " "));
    const r = await fetch(`${ORIGIN}/api/v1/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: p.as, password: l.slice(p.as.length + 1).trim() }) });
    const c = r.headers.getSetCookie().find((x) => x.startsWith("bs_session=")).split(";")[0].split("=");
    await b.kirim("Network.setCookie", { name: c[0], value: c[1], url: ORIGIN, httpOnly: true });
  }
  const ms = [];
  let failed = 0;
  for (let i = 0; i < TRIALS; i++) {
    const at = await untilUsable(p.route, p.usable);
    if (at === null) failed += 1; else ms.push(at);
  }
  const sorted = [...ms].sort((x, y) => x - y);
  const row = { name: p.name, trials: TRIALS, notUsableWithin10s: failed, firstTrialMs: Math.round(ms[0] ?? 0), p50Ms: Math.round(quantile(sorted, 0.5) ?? 0), p95Ms: Math.round(quantile(sorted, 0.95) ?? 0), maxMs: Math.round(sorted.at(-1) ?? 0) };
  rows.push(row);
  console.log(`  ${row.name}: p50 ${row.p50Ms} ms, p95 ${row.p95Ms} ms, maks ${row.maxMs} ms, pertama ${row.firstTrialMs} ms${failed ? `, ${failed} kali tidak siap dalam 10 detik` : ""}`);
}
fs.mkdirSync(path.join(ROOT, "var/perf"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "var/perf/m6-browser.json"), JSON.stringify({ at: new Date().toISOString(), machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, memoryGB: Math.round(os.totalmem() / 2 ** 30), browser: "Chrome headless, 1366 × 768, cache dimatikan", network: "loopback; ubin peta dari internet tidak ditunggu" }, rows, consoleErrors: b.galat.slice(0, 10) }, null, 2));
await b.tutup();
stop();
