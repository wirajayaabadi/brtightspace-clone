// M6.6 review of accessibility, responsive layout, localization and error handling, done by a browser
// and reported per page. It reads; it changes nothing. The pages are those of the M6 workspace and of the
// public marketplace, opened by each business role at 360 and 1366 px, in Indonesian and in English.
//
//   node --env-file=.env.local tests/peramban/tinjau-m6.mjs
// Needs a build and the local test database as the browser suite left it (npm run uji-peramban), so that
// contracts and outlets exist. Starts `next start` on port 3225. Writes var/perf/review-m6.json.
// A finding is reported as a finding: this script never fails the run to hide one, and never edits a page.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { buka } from "./cdp.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");
const PORT = Number(process.env.PORT_TINJAU ?? 3225);
const ORIGIN = `http://localhost:${PORT}`;
const url = new URL(process.env.DATABASE_URL_TEST ?? "");
if (url.pathname !== "/brightspace_test" || !["127.0.0.1", "localhost"].includes(url.hostname)) throw new Error("Tinjauan ini hanya untuk brightspace_test pada mesin ini.");
if (!fs.existsSync(path.join(ROOT, ".next/BUILD_ID"))) throw new Error("Belum ada build.");

const server = spawn(path.join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(PORT)], { cwd: ROOT, env: { ...process.env, DATABASE_URL: url.toString(), APP_BASE_URL: ORIGIN, LOG_LEVEL: "error", FILE_STORAGE_DIR: path.join(ROOT, "var/files-test") }, stdio: "ignore" });
const stop = () => { try { server.kill(); } catch {} };
process.once("exit", stop);
let ready = false;
for (let i = 0; i < 100 && !ready; i++) {
  try { ready = (await fetch(ORIGIN + "/", { redirect: "manual" })).status === 200; } catch { /* not yet */ }
  if (!ready) await new Promise((r) => setTimeout(r, 300));
}
if (!ready) { stop(); throw new Error("server tinjauan tidak menjawab"); }

const { dictionaries } = await import("../../src/shared/i18n/index.ts");
const KEYS = new Set(Object.keys(dictionaries.id));
const password = (email) => {
  const line = fs.readFileSync(path.join(ROOT, "var/akun-sintetis-uji.txt"), "utf-8").split("\n").find((l) => l.startsWith(email + " "));
  if (!line) throw new Error("akun uji tidak ada: " + email);
  return line.slice(email.length + 1).trim();
};
async function session(email) {
  const r = await fetch(`${ORIGIN}/api/v1/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: password(email) }) });
  const cookie = r.headers.getSetCookie().find((c) => c.startsWith("bs_session="));
  if (!cookie) throw new Error("login gagal: " + email + " (" + r.status + ")");
  return cookie.split(";")[0];
}
const api = async (cookie, p) => (await fetch(ORIGIN + p, { headers: { Cookie: cookie }, redirect: "manual" }));

/** Runs in the page. Returns what a reviewer would write down, as counts with a few examples each. */
const AUDIT = `(() => {
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !el.closest("[hidden], [inert], dialog:not([open])") && !el.closest("details:not([open]) > :not(summary)"); };
  const describe = (el) => (el.tagName.toLowerCase() + (el.id ? "#" + el.id : "") + (el.getAttribute("name") ? "[name=" + el.getAttribute("name") + "]" : "") + " " + (el.textContent || "").trim().slice(0, 30)).trim();
  const name = (el) => (el.getAttribute("aria-label") || (el.getAttribute("aria-labelledby") || "").split(" ").map((id) => document.getElementById(id)?.textContent || "").join(" ") || el.getAttribute("title") || el.textContent || [...el.querySelectorAll("img[alt]")].map((i) => i.alt).join(" ") || "").trim();
  const controls = [...document.querySelectorAll("input, select, textarea")].filter((el) => !["hidden", "submit", "button", "reset", "image"].includes(el.type) && visible(el));
  const labelled = (el) => !!(el.labels && el.labels.length) || !!el.getAttribute("aria-label") || !!el.getAttribute("aria-labelledby") || !!el.getAttribute("title");
  const unlabelled = controls.filter((el) => !labelled(el));
  const actions = [...document.querySelectorAll("button, a[href], summary, [role=button]")].filter(visible);
  const unnamed = actions.filter((el) => !name(el));
  const images = [...document.querySelectorAll("img")].filter(visible);
  const noAlt = images.filter((i) => !i.hasAttribute("alt"));
  const headings = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter(visible).map((h) => Number(h.tagName[1]));
  const skips = []; for (let i = 1; i < headings.length; i++) if (headings[i] > headings[i - 1] + 1) skips.push("h" + headings[i - 1] + " lalu h" + headings[i]);
  const ids = {}; for (const el of document.querySelectorAll("[id]")) ids[el.id] = (ids[el.id] || 0) + 1;
  const tables = [...document.querySelectorAll("table")].filter(visible);
  const wide = [...document.querySelectorAll("main *")].filter((el) => visible(el) && el.getBoundingClientRect().right > innerWidth + 1 && !el.closest(".overflow-x-auto, [class*=overflow-x-auto], [class*=overflow-auto], .leaflet-container"));
  const small = actions.filter((el) => { const r = el.getBoundingClientRect(); return r.width < 24 || r.height < 24; });
  return {
    title: document.title, lang: document.documentElement.lang, h1: headings.filter((h) => h === 1).length, headingSkips: skips.slice(0, 3),
    overflow: document.documentElement.scrollWidth > innerWidth + 1, scrollWidth: document.documentElement.scrollWidth, wideOutsideScroller: wide.slice(0, 3).map(describe),
    controls: controls.length, unlabelled: unlabelled.slice(0, 5).map(describe), unlabelledCount: unlabelled.length,
    actions: actions.length, unnamed: unnamed.slice(0, 5).map(describe), unnamedCount: unnamed.length,
    images: images.length, noAlt: noAlt.length,
    duplicateIds: Object.entries(ids).filter(([, n]) => n > 1).map(([id]) => id).slice(0, 5),
    tables: tables.length, tablesWithoutHeader: tables.filter((t) => !t.querySelector("th")).length,
    positiveTabindex: document.querySelectorAll("[tabindex]:not([tabindex='0']):not([tabindex='-1'])").length,
    smallTargets: small.length, smallInline: small.filter((el) => el.tagName === "A" && getComputedStyle(el).display.startsWith("inline") && !!el.parentElement && el.parentElement.textContent.trim().length > el.textContent.trim().length).length,
    smallExamples: small.slice(0, 4).map((el) => { const r = el.getBoundingClientRect(); return describe(el) + " " + Math.round(r.width) + "x" + Math.round(r.height); }), landmarks: { main: document.querySelectorAll("main").length, nav: document.querySelectorAll("nav").length },
    alerts: document.querySelectorAll("[role=alert]").length, text: (document.querySelector("main")?.innerText ?? document.body.innerText).slice(0, 60000),
  };
})()`;

/** Presses Tab `n` times and says where the focus went and whether it could be seen there. */
async function tabWalk(b, n = 20) {
  await b.nilai(`(document.activeElement && document.activeElement.blur(), window.scrollTo(0, 0), true)`);
  const stops = [];
  for (let i = 0; i < n; i++) {
    await b.kirim("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await b.kirim("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    stops.push(await b.nilai(`(() => { const el = document.activeElement; if (!el || el === document.body) return { tag: "body" }; const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
      const ring = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none";
      return { tag: el.tagName.toLowerCase(), text: (el.getAttribute("aria-label") || el.textContent || el.getAttribute("name") || "").trim().slice(0, 30), visible: r.width > 0 && r.height > 0 && s.visibility !== "hidden", ring }; })()`));
  }
  const onPage = stops.filter((s) => s.tag !== "body");
  return { stops: onPage.length, hidden: onPage.filter((s) => !s.visible).map((s) => s.tag + " " + s.text).slice(0, 3), noRing: onPage.filter((s) => s.visible && !s.ring).map((s) => s.tag + " " + s.text).slice(0, 5), noRingCount: onPage.filter((s) => s.visible && !s.ring).length, first: onPage[0] ? onPage[0].tag + " " + onPage[0].text : "" };
}

const rawKeys = (text) => [...new Set((text.match(/\b[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+\b/g) ?? []).filter((w) => KEYS.has(w)))];

const ROLES = [
  { role: "manager", email: "manager.uji@brightspace.test", pages: ["/dashboard", "/dashboard/reports", "/dashboard/outlets", "/dashboard/contracts", "/dashboard/pipeline"] },
  { role: "officer", email: "officer.uji@brightspace.test", pages: ["/dashboard", "/dashboard/outlets", "/dashboard/data"] },
  { role: "dealer", email: "dealer01@brightspace.test", pages: ["/dashboard", "/dashboard/outlets", "/dashboard/stations"] },
  { role: "tenant", email: "tenant01@brightspace.test", pages: ["/dashboard", "/dashboard/outlets", "/dashboard/contracts"] },
];
const PUBLIC = ["/", "/list/lahan", "/map/lahan"];
const VIEWPORTS = [{ name: "360", w: 360, h: 740, mobile: true }, { name: "1366", w: 1366, h: 768, mobile: false }];
const LOCALES = ["id", "en"];

const b = await buka({ lebar: 1366, tinggi: 768 });
await b.kirim("Network.enable");
const rows = [];
async function review(who, page, cookie) {
  for (const locale of LOCALES) {
    for (const vp of VIEWPORTS) {
      await b.kirim("Network.clearBrowserCookies");
      if (cookie) { const [n, v] = cookie.split("="); await b.kirim("Network.setCookie", { name: n, value: v, url: ORIGIN, httpOnly: true }); }
      await b.kirim("Network.setCookie", { name: "bs_locale", value: locale, url: ORIGIN });
      await b.ukuran(vp.w, vp.h, vp.mobile);
      await b.ke(ORIGIN + page, 900);
      // Role figures arrive through Suspense: wait until no streamed section is still pending or showing its placeholder.
      for (let i = 0; i < 80; i++) { if (!(await b.nilai(`!!document.querySelector("[aria-busy=true], [data-bi-loading], template[id^='B:']")`))) break; await b.jeda(150); }
      const a = await b.nilai(AUDIT);
      const walk = vp.name === "1366" ? await tabWalk(b) : null;
      const { text, ...facts } = a;
      rows.push({ who, page, locale, viewport: vp.name, path: await b.nilai("location.pathname"), ...facts, rawKeys: rawKeys(text), tab: walk });
    }
  }
}
for (const p of PUBLIC) await review("publik", p, null);
for (const r of ROLES) {
  const cookie = await session(r.email);
  const pages = [...r.pages];
  // One outlet and one contract of the reader's own scope, when the suite left any.
  const outlets = await (await api(cookie, "/dashboard/outlets")).text();
  const outlet = outlets.match(/\/dashboard\/outlets\/[0-9a-f-]{36}/)?.[0];
  const contracts = r.role === "dealer" ? "" : await (await api(cookie, "/dashboard/contracts")).text();
  const contract = (contracts || outlets).match(/\/dashboard\/contracts\/[0-9a-f-]{36}/)?.[0];
  if (outlet) pages.push(outlet);
  if (contract) pages.push(contract);
  for (const p of pages) await review(r.role, p, cookie);
}

// Error handling, as a visitor and as a signed-in reader meet it.
const tenant = await session("tenant01@brightspace.test");
const admin = await session("admin.uji@brightspace.test");
const errors = [];
const probe = async (label, cookie, p, expect) => {
  const r = await api(cookie ?? "", p);
  const body = await r.text();
  // What the reader is shown: the refusal notice (the same for "not yours" and "does not exist"), and none of the object's data.
  errors.push({ label, path: p, status: r.status, location: r.headers.get("location") ?? "", stack: /at .*\(.*:\d+:\d+\)|node_modules|Error: /.test(body), noAccess: body.includes("data-no-access"), data: /data-portfolio=|data-outlet-state=|data-contract-state=|data-pipeline-report/.test(body), json: (r.headers.get("content-type") ?? "").includes("json") ? body.slice(0, 160) : "", expect });
};
await probe("halaman tak dikenal (publik)", null, "/halaman-yang-tidak-ada", "404 dengan halaman bantuan");
await probe("workspace tanpa sesi", null, "/dashboard/reports", "dialihkan ke login");
await probe("laporan NFR dibuka tenant", tenant, "/dashboard/reports", "ditolak tanpa data");
await probe("gerai tak dikenal", tenant, "/dashboard/outlets/00000000-0000-4000-8000-000000000000", "tidak ditemukan");
await probe("kontrak tak dikenal", tenant, "/dashboard/contracts/00000000-0000-4000-8000-000000000000", "tidak ditemukan");
await probe("id bukan UUID", tenant, "/dashboard/outlets/bukan-id", "tidak ditemukan, tanpa jejak galat");
await probe("laporan dibuka admin", admin, "/dashboard/reports", "ditolak tanpa data");
await probe("API laporan, tanggal salah", await session("officer.uji@brightspace.test"), "/api/v1/reports/portfolio?asOf=kemarin", "422 dengan pesan");
await probe("API tak dikenal", tenant, "/api/v1/tidak-ada", "404 berbentuk Error");
await probe("halaman daftar, nomor halaman di luar jangkauan", tenant, "/dashboard/outlets?gerai=9999&kontrak=abc", "halaman terakhir yang ada, tanpa galat");

await b.tutup();
stop();

const total = rows.length;
const count = (f) => rows.filter(f).length;
const summary = {
  pagesReviewed: total, distinctPages: new Set(rows.map((r) => r.who + " " + r.page)).size,
  overflow: rows.filter((r) => r.overflow).map((r) => `${r.who} ${r.page} ${r.locale} ${r.viewport} (${r.scrollWidth}px)`),
  unlabelledControls: rows.filter((r) => r.unlabelledCount).map((r) => `${r.who} ${r.page} ${r.locale} ${r.viewport}: ${r.unlabelledCount} (${r.unlabelled.join("; ")})`),
  unnamedActions: rows.filter((r) => r.unnamedCount).map((r) => `${r.who} ${r.page} ${r.locale} ${r.viewport}: ${r.unnamedCount} (${r.unnamed.join("; ")})`),
  imagesWithoutAlt: count((r) => r.noAlt > 0), notOneH1: rows.filter((r) => r.h1 !== 1).map((r) => `${r.who} ${r.page} ${r.viewport}: ${r.h1}`),
  headingSkips: [...new Set(rows.filter((r) => r.headingSkips.length).map((r) => `${r.who} ${r.page}: ${r.headingSkips.join(", ")}`))],
  duplicateIds: [...new Set(rows.filter((r) => r.duplicateIds.length).map((r) => `${r.who} ${r.page}: ${r.duplicateIds.join(", ")}`))],
  tablesWithoutHeader: count((r) => r.tablesWithoutHeader > 0), positiveTabindex: count((r) => r.positiveTabindex > 0),
  langFollowsLocale: { ok: count((r) => r.lang === r.locale), not: [...new Set(rows.filter((r) => r.lang !== r.locale).map((r) => `${r.who} ${r.page} ${r.locale}: lang=${r.lang}`))].slice(0, 8), notCount: count((r) => r.lang !== r.locale) },
  rawKeys: [...new Set(rows.filter((r) => r.rawKeys.length).map((r) => `${r.who} ${r.page} ${r.locale}: ${r.rawKeys.slice(0, 4).join(", ")}`))],
  noMain: count((r) => r.landmarks.main !== 1),
  smallTargets360: rows.filter((r) => r.viewport === "360" && r.smallTargets > 0).map((r) => `${r.who} ${r.page} ${r.locale}: ${r.smallTargets} (dalam kalimat ${r.smallInline}; mis. ${r.smallExamples.join(" | ")})`),
  keyboard: { walked: count((r) => r.tab), noStops: rows.filter((r) => r.tab && r.tab.stops === 0).map((r) => `${r.who} ${r.page}`), focusOnHidden: rows.filter((r) => r.tab && r.tab.hidden.length).map((r) => `${r.who} ${r.page} ${r.locale}: ${r.tab.hidden.join("; ")}`), noVisibleRing: rows.filter((r) => r.tab && r.tab.noRingCount).map((r) => `${r.who} ${r.page} ${r.locale}: ${r.tab.noRingCount} (${r.tab.noRing.join("; ")})`) },
  consoleErrors: b.galat.slice(0, 10),
};
fs.mkdirSync(path.join(ROOT, "var/perf"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "var/perf/review-m6.json"), JSON.stringify({ at: new Date().toISOString(), viewports: VIEWPORTS, locales: LOCALES, summary, errors, rows }, null, 1));
console.log(`Tinjauan M6.6: ${summary.pagesReviewed} pemuatan dari ${summary.distinctPages} halaman (2 bahasa × 2 lebar)`);
for (const [k, v] of Object.entries(summary)) console.log(" ", k + ":", typeof v === "object" ? JSON.stringify(v).slice(0, 1400) : v);
console.log("Penanganan galat:");
for (const e of errors) console.log(`  ${e.label}: ${e.status}${e.location ? " → " + e.location : ""}${e.stack ? " [JEJAK GALAT TAMPIL]" : ""}${e.noAccess ? " [pemberitahuan tanpa akses]" : ""}${e.data ? " [DATA OBJEK TAMPIL]" : ""}${e.json ? " " + e.json : ""} (diharapkan: ${e.expect})`);
process.exit(0);
