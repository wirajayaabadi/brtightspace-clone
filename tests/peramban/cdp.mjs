// Pengendali Chrome headless lewat CDP (tanpa Puppeteer). Dipakai uji.mjs di folder ini. Butuh Google Chrome dan Node 22 ke atas (WebSocket bawaan).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

/**
 * Membuka Chrome headless. Port debug dipilih Chrome sendiri (port 0) dan dibaca dari berkas
 * DevToolsActivePort, jadi dua rangkaian uji tidak berebut port. Chrome dimatikan saat proses
 * Node berakhir, juga ketika uji gagal di tengah jalan.
 */
export async function buka({ lebar = 1440, tinggi = 900 } = {}) {
  const profil = fs.mkdtempSync(path.join(os.tmpdir(), "cdp-"));
  const chrome = spawn(CHROME, [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profil}`, "--no-first-run", "--disable-gpu",
    "--hide-scrollbars", `--window-size=${lebar},${tinggi}`,
    // Tab uji harus tetap dianggap terlihat. Saat layar mesin tidur, Chrome menandai jendelanya tertutup:
    // visibilityState menjadi "hidden" dan requestAnimationFrame berhenti, sehingga bagian halaman yang
    // di-stream (Suspense) tidak pernah ditampilkan dan tidak ter-hidrasi. Lihat TEST_REPORT.md bagian 8.
    "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling",
    "--disable-features=CalculateNativeWinOcclusion", "about:blank",
  ], { stdio: "ignore" });
  const bersihkan = () => { try { chrome.kill(); } catch {} try { fs.rmSync(profil, { recursive: true, force: true }); } catch {} };
  process.once("exit", bersihkan);
  for (const sinyal of ["SIGINT", "SIGTERM"]) process.once(sinyal, () => { bersihkan(); process.exit(130); });
  let target;
  for (let i = 0; i < 75; i++) {
    try {
      const port = Number(fs.readFileSync(path.join(profil, "DevToolsActivePort"), "utf-8").split("\n")[0]);
      const daftar = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      target = daftar.find((t) => t.type === "page");
      if (target) break;
    } catch { /* belum siap */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!target) throw new Error("Chrome tidak siap");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const tunggu = new Map();
  const galat = [];
  const pendengar = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && tunggu.has(m.id)) {
      const { ok, gagal } = tunggu.get(m.id);
      tunggu.delete(m.id);
      m.error ? gagal(new Error(m.error.message)) : ok(m.result);
      return;
    }
    if (m.method === "Runtime.exceptionThrown") galat.push("EXC " + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
    if (m.method === "Runtime.consoleAPICalled" && (m.params.type === "error" || m.params.type === "warning")) {
      galat.push(m.params.type.toUpperCase() + " " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 600));
    }
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error") galat.push("LOG " + m.params.entry.text + " " + (m.params.entry.url ?? ""));
    for (const p of pendengar) p(m);
  });
  const kirim = (method, params = {}) => new Promise((ok, gagal) => {
    const n = ++id;
    tunggu.set(n, { ok, gagal });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  await kirim("Page.enable");
  await kirim("Runtime.enable");
  await kirim("Log.enable");
  await kirim("Emulation.setFocusEmulationEnabled", { enabled: true });
  const ukuran = (w, h, ponsel = false) => kirim("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: ponsel });
  await ukuran(lebar, tinggi);
  const jeda = (ms) => new Promise((r) => setTimeout(r, ms));
  const nilai = async (expr) => {
    const r = await kirim("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("eval: " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
    return r.result.value;
  };
  const ke = async (url, tungguMs = 1500) => {
    const muat = new Promise((r) => {
      const p = (m) => { if (m.method === "Page.loadEventFired") { pendengar.splice(pendengar.indexOf(p), 1); r(); } };
      pendengar.push(p);
    });
    await kirim("Page.navigate", { url });
    await Promise.race([muat, jeda(20000)]);
    await jeda(tungguMs);
  };
  const potret = async (berkas, penuh = false) => {
    const r = await kirim("Page.captureScreenshot", { format: "png", captureBeyondViewport: penuh });
    fs.mkdirSync(path.dirname(berkas), { recursive: true });
    fs.writeFileSync(berkas, Buffer.from(r.data, "base64"));
  };
  /** Potret seluruh halaman: tinggi viewport dibuat setinggi dokumen, tetapi `vh` tetap mengikuti tinggi awal. */
  const potretPenuh = async (berkas, maks = 6000) => {
    const { w, h } = await nilai("({w: innerWidth, h: Math.min(document.documentElement.scrollHeight, " + maks + ")})");
    const r = await kirim("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
    fs.mkdirSync(path.dirname(berkas), { recursive: true });
    fs.writeFileSync(berkas, Buffer.from(r.data, "base64"));
  };
  const tutup = async () => {
    try { ws.close(); } catch {}
    chrome.kill();
    await jeda(300);
    bersihkan();
  };
  return { kirim, ke, nilai, potret, potretPenuh, ukuran, jeda, galat, tutup };
}
