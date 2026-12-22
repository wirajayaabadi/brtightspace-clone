// Uji pengelompokan jenis usaha dan hitungan Best Use Recommendation. Jalankan: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { bandingkanBauran, JENIS_USAHA, jenisDariOutlet, tulisGap } from "../src/lib/jenis-usaha.ts";

test("nama outlet yang umum masuk ke jenis usaha yang benar", () => {
  const contoh = {
    "LPG NON PSO": "lpg", "Enduro Express (Lokal)": "pelumas", "ATM Bank Mandiri": "bank", "BTN": "bank", "PLTS Ex. PPI": "plts",
    "Charging Station - Voltron": "ev", "J&T Express": "kurir", "Lion Parcel": "kurir", "CV Albarokah Nitrogen": "nitrogen",
    "Champions Autocare": "autocare", "Pameran Motor Yamaha": "pameran", "Barbershop": "kecantikan", "Roti'O": "roti",
    "Es Teh Poci": "minuman", "Kopi Kenangan": "minuman", "Kebab Turki Babarafi": "resto", "Bright by Alfamart": "cstore", "Pokemart": "cstore",
  };
  for (const [outlet, jenis] of Object.entries(contoh)) assert.equal(jenisDariOutlet(outlet), jenis, outlet);
});

test("awalan region dibuang; nama kosong atau generik tidak digolongkan", () => {
  assert.equal(jenisDariOutlet("REGION I - NITROGEN LAINNYA"), "nitrogen");
  assert.equal(jenisDariOutlet("REGION II - PAMERAN"), "pameran");
  for (const kosong of ["", "-", "REGION V", "Belum Ada Informasi Brand", "UMKM", "CV Indopratama"]) assert.equal(jenisDariOutlet(kosong), null, kosong);
});

test("tiap jenis usaha punya id unik", () => {
  assert.equal(new Set(JENIS_USAHA.map((j) => j.id)).size, JENIS_USAHA.length);
});

test("harapan = ruang wilayah × bagian nasional; gap = aktual / harapan − 1", () => {
  // Nasional: bank 20%, resto 30%, cstore 50%. Wilayah 100 ruang: bank 40, resto 15, cstore 45.
  const r = bandingkanBauran({ bank: 40, resto: 15, cstore: 45 }, { bank: 200, resto: 300, cstore: 500 });
  assert.deepEqual(r.merah.map((x) => [x.id, x.aktual, x.harapan, tulisGap(x.gap)]), [["bank", 40, 20, "+100%"]]);
  assert.deepEqual(r.biru.map((x) => [x.id, x.aktual, Math.round(x.harapan), tulisGap(x.gap)]), [["resto", 15, 30, "-50%"], ["cstore", 45, 50, "-10%"]]);
});

test("angka kecil tidak tampil sebagai selisih besar", () => {
  // kurir: aktual 2 (di bawah 3) tidak masuk Red Ocean; fashion: harapan 0,5 (di bawah 3) tidak masuk Blue Ocean.
  const r = bandingkanBauran({ bank: 96, kurir: 2, lpg: 2 }, { bank: 900, kurir: 5, fashion: 5, lpg: 90 });
  assert.deepEqual(r.merah.map((x) => x.id), ["bank"]);
  assert.deepEqual(r.biru.map((x) => x.id), ["lpg"]);
  assert.deepEqual(bandingkanBauran({}, { bank: 10 }), { merah: [], biru: [] });
});
