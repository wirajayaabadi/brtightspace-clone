// Builds one enrichment version for the real stations from files on this computer.
//
//   node --env-file=.env.local scripts/geo/enrich.mjs stations                      write var/geo/stations.csv (id, lng, lat) for prepare-places.py
//   node --env-file=.env.local scripts/geo/enrich.mjs build --places var/geo/places.csv --population <worldpop.tif> --label "<label>" [--activate] [--test]
//   node --env-file=.env.local scripts/geo/enrich.mjs activate --version <uuid> [--test]
//   node --env-file=.env.local scripts/geo/enrich.mjs status [--test]
//
// Nothing is downloaded. A source that is not given is recorded as absent: its indicators are
// then "unknown" for every station, never zero.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { openWorldPop } from "./worldpop.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const task = args[0];
const flag = (name) => { const i = args.indexOf(`--${name}`); return i === -1 ? null : args[i + 1] ?? ""; };
const has = (name) => args.includes(`--${name}`);
if (has("test")) process.env.DATABASE_URL = process.env.DATABASE_URL_TEST;

/** Splits one CSV line. Fields may be quoted and may hold commas and doubled quotes; line breaks were removed when the file was written. */
function splitCsv(line) {
  const out = [];
  let i = 0;
  while (i <= line.length) {
    if (line[i] === '"') {
      let v = "";
      i += 1;
      for (;;) {
        const j = line.indexOf('"', i);
        if (j === -1) { v += line.slice(i); i = line.length + 1; break; }
        v += line.slice(i, j);
        if (line[j + 1] === '"') { v += '"'; i = j + 2; } else { i = j + 2; break; }
      }
      out.push(v);
    } else {
      const j = line.indexOf(",", i);
      if (j === -1) { out.push(line.slice(i)); break; }
      out.push(line.slice(i, j));
      i = j + 1;
    }
  }
  return out;
}

async function* readPlaces(file) {
  const lines = readline.createInterface({ input: fs.createReadStream(file, "utf-8"), crlfDelay: Infinity });
  let header = null;
  for await (const line of lines) {
    if (!line) continue;
    const f = splitCsv(line);
    if (!header) { header = f; if (header.join(",") !== "id,name,category,brand,confidence,lng,lat") throw new Error(`Kolom tidak dikenal: ${header.join(",")}`); continue; }
    yield { key: f[0], name: f[1] || null, category: f[2] || null, brand: f[3] || null, confidence: f[4] === "" ? null : Number(f[4]), lng: Number(f[5]), lat: Number(f[6]) };
  }
}

const sha256 = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash("sha256");
  fs.createReadStream(file).on("data", (d) => h.update(d)).on("end", () => resolve(h.digest("hex"))).on("error", reject);
});

async function main() {
  const { db, closePool } = await import("../../src/shared/db.ts");
  const enrichment = await import("../../src/modules/intelligence/application/enrichment.ts");
  const { ensureDemoParameters } = await import("../../src/modules/intelligence/application/parameters.ts");
  try {
    if (task === "stations") {
      const out = path.join(ROOT, "var/geo/stations.csv");
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const rows = await db.query("SELECT id, longitude::float8 AS lng, latitude::float8 AS lat FROM station WHERE coordinate_state = 'ok' AND NOT is_synthetic ORDER BY id");
      fs.writeFileSync(out, "id,lng,lat\n" + rows.map((r) => `${r.id},${r.lng},${r.lat}`).join("\n") + "\n");
      console.log(`${rows.length} SPBU ditulis ke ${path.relative(ROOT, out)}`);
    } else if (task === "build") {
      const placesFile = flag("places"), populationFile = flag("population"), label = flag("label");
      if (!label) throw new Error("--label wajib diisi.");
      await ensureDemoParameters(db);
      let poiSource = null, poiExtent = null, places = null;
      if (placesFile) {
        poiSource = JSON.parse(fs.readFileSync(placesFile.replace(/\.csv$/, ".json"), "utf-8"));
        poiExtent = poiSource.extent.map(([west, south, east, north]) => ({ west, south, east, north }));
        places = readPlaces(placesFile);
      }
      let grid = null, populationSource = null;
      if (populationFile) {
        grid = openWorldPop(populationFile);
        populationSource = { name: "WorldPop", product: path.basename(populationFile), licence: "CC BY 4.0", attribution: "WorldPop (www.worldpop.org), University of Southampton",
          resolution: "30 arc-second (sekitar 1 km)", width: grid.meta.width, height: grid.meta.height, fileDigest: await sha256(populationFile), nationalTotal: Math.round(grid.total().sum),
          note: "Estimasi penduduk yang bermukim per sel. Bukan jumlah pengunjung dan bukan lalu lintas." };
      }
      const { versionId, stats } = await enrichment.buildEnrichment(
        { label, scope: "network", places, poiSource, poiExtent, population: grid, populationSource, note: flag("note") },
        { log: (line) => console.log(line) });
      grid?.close();
      console.log(JSON.stringify({ versionId, stats }, null, 2));
      if (has("activate")) { await enrichment.activateEnrichment(null, versionId); console.log(`Versi ${label} aktif.`); }
    } else if (task === "activate") {
      const v = await enrichment.activateEnrichment(null, flag("version"));
      console.log(`Versi ${v.label} aktif.`);
    } else if (task === "status") {
      const rows = await db.query("SELECT label, scope, status, stats, created_at FROM enrichment_version ORDER BY created_at DESC");
      for (const r of rows) console.log(`${r.scope}\t${r.status}\t${r.label}\t${r.stats?.stations ?? "?"} SPBU, ${r.stats?.placesKept ?? "?"} tempat, ${r.stats?.seconds?.total ?? "?"} dtk`);
      if (rows.length === 0) console.log("Belum ada versi enrichment.");
    } else {
      console.error("Pemakaian: enrich.mjs stations | build --places <csv> --population <tif> --label <teks> [--activate] | activate --version <uuid> | status   [--test]");
      process.exitCode = 2;
    }
  } finally {
    await closePool();
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
