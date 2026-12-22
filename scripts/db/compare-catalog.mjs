// Compares the public catalogue built from the database with the page snapshot in data/*.json.
// Read-only. It answers: did the move to the database change what the marketplace shows?
//   node --env-file=.env.local scripts/db/compare-catalog.mjs [--test] [--json]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (name) => JSON.parse(fs.readFileSync(path.join(ROOT, "data", `${name}.json`), "utf-8"));

export async function compareCatalog(url) {
  process.env.DATABASE_URL = url;
  const { loadCatalog } = await import("../../src/modules/inventory/index.ts");
  const started = Date.now();
  const c = await loadCatalog();
  const loadMs = Date.now() - started;
  const spbu = read("spbu");
  const lahan = read("lahan");
  const sekitar = read("sekitar");
  const real = { spbu: c.spbu.filter((s) => !s.simulasi), lahan: c.lahan.filter((l) => !l.simulasi) };
  const firstById = new Map();
  for (const l of lahan) if (!firstById.has(l.id)) firstById.set(l.id, l);
  const unique = [...firstById.values()];
  const zeroAsNull = (v) => (v === 0 ? null : v);
  const differences = {};
  const differ = (field) => { differences[field] = (differences[field] ?? 0) + 1; };
  const byId = new Map(real.lahan.map((l) => [l.id, l]));
  let missing = 0;
  for (const a of unique) {
    const b = byId.get(a.id);
    if (!b) { missing += 1; continue; }
    if (a.spbuId !== b.spbuId) differ("spbuId");
    if (a.kode.trim().replace(/\s+/g, " ") !== b.kode) differ("kode");
    if (a.status !== b.status) differ("status");
    for (const f of ["luas", "daya", "tinggi", "panjang", "lebar"]) if (zeroAsNull(a[f]) !== b[f]) differ(f);
    if ((a.harga ?? null) !== b.harga) differ("harga");
    if (a.periode !== b.periode) differ("periode");
    if ((a.outlet ?? "").trim().replace(/\s+/g, " ") !== b.outlet) differ("outlet");
    if ((a.deskripsi ?? "").trim().replace(/\s+/g, " ") !== b.deskripsi) differ("deskripsi");
    if ((a.lantai ?? "") !== b.lantai) differ("lantai");
    if ((a.posisi ?? "") !== b.posisi) differ("posisi");
    if (JSON.stringify(a.foto) !== JSON.stringify(b.foto)) differ("foto");
    if ((a.logo ?? null) !== b.logo) differ("logo");
  }
  const stationDifferences = {};
  const sById = new Map(real.spbu.map((s) => [s.id, s]));
  let stationsMissing = 0;
  for (const a of spbu) {
    const b = sById.get(a.id);
    if (!b) { stationsMissing += 1; continue; }
    const d = (f) => { stationDifferences[f] = (stationDifferences[f] ?? 0) + 1; };
    if (String(a.nomor) !== b.nomor) d("nomor");
    if ((a.nama ?? "").trim().replace(/\s+/g, " ") !== b.nama) d("nama");
    if ((a.alamat ?? "").trim().replace(/\s+/g, " ") !== b.alamat) d("alamat");
    if ((a.kotaId ?? "") !== b.kotaId) d("kotaId");
    if (a.lat !== b.lat || a.lng !== b.lng) d("koordinat");
    if (JSON.stringify(a.fasilitas) !== JSON.stringify(b.fasilitas)) d("fasilitas");
    if (JSON.stringify(a.foto) !== JSON.stringify(b.foto)) d("foto");
    if (a.jumlahLahan !== b.jumlahLahan) d("jumlahLahan");
    if (a.lahanTersedia !== b.lahanTersedia) d("lahanTersedia");
    if ((a.hargaMin ?? null) !== b.hargaMin) d("hargaMin");
  }
  const sum = (list, f) => list.reduce((n, x) => n + (x[f] ?? 0), 0);
  const order = unique.every((a, i) => real.lahan[i]?.id === a.id) && spbu.every((a, i) => real.spbu[i]?.id === a.id);
  return {
    catalogVersion: c.version, loadMs,
    before: { source: "data/*.json", stations: spbu.length, unitRows: lahan.length, unitIds: unique.length, available: unique.filter((l) => l.status === "Tersedia").length, occupied: unique.filter((l) => l.status === "Tersewa").length, priced: unique.filter((l) => l.harga !== null).length, priceSum: sum(unique, "harga"), sizeSum: sum(unique, "luas"), surroundings: Object.values(sekitar).reduce((n, l) => n + l.length, 0) },
    after: { source: "database catalogue (snapshot objects)", stations: real.spbu.length, unitRows: real.lahan.length, unitIds: new Set(real.lahan.map((l) => l.id)).size, available: real.lahan.filter((l) => l.status === "Tersedia").length, occupied: real.lahan.filter((l) => l.status === "Tersewa").length, priced: real.lahan.filter((l) => l.harga !== null).length, priceSum: sum(real.lahan, "harga"), sizeSum: sum(real.lahan, "luas"), surroundings: Object.entries(c.sekitar).filter(([k]) => sById.has(k)).reduce((n, [, l]) => n + l.length, 0) },
    synthetic: { stations: c.spbu.length - real.spbu.length, units: c.lahan.length - real.lahan.length },
    unitsMissing: missing, unitFieldDifferences: differences, stationsMissing, stationFieldDifferences: stationDifferences, sameOrder: order,
    cities: c.kota.length, brandLogos: c.merek.length,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const test = process.argv.includes("--test");
  const url = test ? process.env.DATABASE_URL_TEST : process.env.DATABASE_URL;
  const result = await compareCatalog(url);
  console.log(JSON.stringify(result, null, 1));
  const { closePool } = await import("../../src/shared/db.ts");
  await closePool();
}
