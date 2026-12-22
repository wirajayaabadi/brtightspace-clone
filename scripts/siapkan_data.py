#!/usr/bin/env python3
"""Menyiapkan data replika dari hasil scrape Brightspace yang sudah ada. Tidak menghubungi server mana pun.

Masukan (di folder induk proyek):
    ../out/data.json            SPBU, lahan, dan area sekitar (brightspace_scraper.py)
    ../out/gambar/manifest.csv  daftar foto SPBU, foto lahan, dan logo outlet (brightspace_gambar.py)

Keluaran: data/spbu.json, data/lahan.json, data/sekitar.json, data/kota.json, data/merek.json, data/meta.json

Pemakaian:
    python3 scripts/siapkan_data.py
    python3 scripts/siapkan_data.py --sumber /jalur/lain/out
"""
import argparse
import csv
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

PROYEK = Path(__file__).resolve().parent.parent


def slug(teks: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", teks.lower()).strip("-")


def angka(v):
    if v is None or v == "":
        return None
    f = float(v)
    return int(f) if f.is_integer() else round(f, 2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sumber", default=str(PROYEK.parent / "out"), help="folder out/ hasil scrape")
    a = ap.parse_args()
    sumber = Path(a.sumber)
    berkas_data = sumber / "data.json"
    if not berkas_data.exists():
        sys.exit(f"Tidak menemukan {berkas_data}. Jalankan scraper dulu atau beri --sumber.")
    d = json.loads(berkas_data.read_text(encoding="utf-8"))

    # ---- foto dari manifest: hanya yang berhasil diunduh
    foto_spbu, foto_lahan, logo_lahan = defaultdict(list), defaultdict(list), {}
    hitung_logo, label_logo = Counter(), defaultdict(Counter)
    manifest = sumber / "gambar" / "manifest.csv"
    if manifest.exists():
        with manifest.open(encoding="utf-8-sig", newline="") as f:
            baris = sorted(csv.DictReader(f), key=lambda r: int(r["urutan"] or 0))
        for r in baris:
            if r["status_unduh"] != "ok" or not r["sha256"]:
                continue
            sha = r["sha256"]
            if r["jenis"] == "spbu":
                if sha not in foto_spbu[r["spbu_id"]]:
                    foto_spbu[r["spbu_id"]].append(sha)
            elif r["jenis"] == "lahan":
                if sha not in foto_lahan[r["lahan_id"]]:
                    foto_lahan[r["lahan_id"]].append(sha)
            elif r["jenis"] == "logo_outlet":
                logo_lahan.setdefault(r["lahan_id"], sha)
                hitung_logo[sha] += 1
    else:
        print("Peringatan: manifest foto tidak ada; replika berjalan tanpa foto.")

    # ---- lahan
    lahan, per_spbu = [], defaultdict(list)
    for x in d["lahan"]:
        rec = {
            "id": x["lahan_id"], "spbuId": x["spbu_id"], "kode": x["kode_lahan"], "status": x["status"],
            "luas": angka(x.get("luas_m2")), "daya": angka(x.get("daya_listrik_w")), "harga": angka(x.get("harga_sewa")),
            "periode": x.get("periode_sewa") or "", "outlet": x.get("outlet") or "", "deskripsi": x.get("deskripsi") or "",
            "tinggi": angka(x.get("tinggi_bangunan_m")), "panjang": angka(x.get("panjang_m")), "lebar": angka(x.get("lebar_m")),
            "lantai": x.get("posisi_lantai") or "", "posisi": x.get("posisi_lahan") or "",
            "foto": foto_lahan.get(x["lahan_id"], []), "logo": logo_lahan.get(x["lahan_id"]),
        }
        lahan.append(rec)
        per_spbu[x["spbu_id"]].append(rec)
        if rec["logo"] and rec["outlet"]:
            label_logo[rec["logo"]][rec["outlet"]] += 1

    # ---- SPBU
    spbu, kota = [], Counter()
    for x in d["spbu"]:
        punya = per_spbu.get(x["spbu_id"], [])
        harga = [l["harga"] for l in punya if l["harga"]]
        tersedia = sum(1 for l in punya if l["status"] == "Tersedia")
        nama_kota = (x.get("kota") or "").strip()
        kota[nama_kota] += 1
        spbu.append({
            "id": x["spbu_id"], "nomor": x["nomor_spbu"], "nama": x.get("nama") or f"SPBU {x['nomor_spbu']}",
            "alamat": x.get("alamat") or "", "kota": nama_kota, "kotaId": slug(nama_kota),
            "lat": x.get("latitude"), "lng": x.get("longitude"),
            "fasilitas": [f.strip() for f in (x.get("fasilitas") or "").split(";") if f.strip()],
            "punya360": bool(x.get("link_360")),
            "jumlahLahan": len(punya), "lahanTersedia": tersedia,
            "hargaMin": angka(x.get("harga_min_listing")) or (min(harga) if harga else None),
            "foto": foto_spbu.get(x["spbu_id"], []),
        })

    sekitar = defaultdict(list)
    for x in d["area_sekitar"]:
        sekitar[x["spbu_id"]].append({"nama": x.get("nama") or "", "keterangan": x.get("keterangan") or "",
                                      "kategori": x.get("kategori") or "other", "jarak": x.get("jarak_km")})

    daftar_kota = [{"id": slug(n), "nama": n, "spbu": c} for n, c in sorted(kota.items()) if n]
    merek = [{"logo": sha, "nama": label_logo[sha].most_common(1)[0][0] if label_logo[sha] else "", "lahan": n}
             for sha, n in hitung_logo.most_common(200)]
    meta = {
        "sumber": "Brightspace, salinan halaman",
        "tanggal": d.get("meta", {}).get("tanggal_scrape", ""),
        "spbu": len(spbu), "lahan": len(lahan),
        "lahanTersedia": sum(1 for l in lahan if l["status"] == "Tersedia"),
        "outlet": sum(1 for l in lahan if l["status"] == "Tersewa"),
        "merek": len({l["outlet"].strip().lower() for l in lahan if l["outlet"].strip()}),
        "kota": len(daftar_kota),
    }

    keluar = PROYEK / "data"
    keluar.mkdir(exist_ok=True)
    for nama, isi in (("spbu", spbu), ("lahan", lahan), ("sekitar", sekitar), ("kota", daftar_kota), ("merek", merek), ("meta", meta)):
        p = keluar / f"{nama}.json"
        p.write_text(json.dumps(isi, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"{p.relative_to(PROYEK)}  {p.stat().st_size / 1e6:.1f} MB")
    print(meta)


if __name__ == "__main__":
    main()
