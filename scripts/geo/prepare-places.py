#!/usr/bin/env python3
"""Cuts an Overture Maps "places" extract down to the places near stations.

Reads the parquet parts of the extract and a CSV of station positions, keeps every place whose
0.05 degree grid cell touches a station's cell or one of its eight neighbours (a coarse filter of
at least 5.5 km; the exact 5 km test on the ellipsoid is done by scripts/geo/enrich.mjs), and
writes one CSV plus a JSON manifest that describes the source.

Needs Python with the duckdb package. Nothing is downloaded: the extract must already be on disk.

  python3 scripts/geo/prepare-places.py --source <dir with part-*.parquet> --stations var/geo/stations.csv \
      --out var/geo/places.csv --release 2026-10-21.0 [--min-confidence 0.5]
"""
import argparse
import glob
import hashlib
import json
import os
import time

import duckdb

CELL = 0.05


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", required=True)
    ap.add_argument("--stations", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--release", required=True)
    ap.add_argument("--min-confidence", type=float, default=0.5)
    a = ap.parse_args()

    started = time.time()
    parts = sorted(glob.glob(os.path.join(a.source, "part-*.parquet")))
    if not parts:
        raise SystemExit(f"Tidak ada berkas part-*.parquet di {a.source}")
    digest = hashlib.sha256()
    for p in parts:
        digest.update(f"{os.path.basename(p)}:{os.path.getsize(p)};".encode())

    con = duckdb.connect()
    src = os.path.join(a.source, "part-*.parquet").replace("'", "''")
    con.execute(f"CREATE VIEW place AS SELECT * FROM read_parquet('{src}')")
    con.execute("CREATE TABLE station AS SELECT * FROM read_csv(?, header = true, columns = {'id': 'VARCHAR', 'lng': 'DOUBLE', 'lat': 'DOUBLE'})", [a.stations])
    con.execute(f"""CREATE TABLE cell AS SELECT DISTINCT floor(lng / {CELL})::INT + dx AS cx, floor(lat / {CELL})::INT + dy AS cy
                    FROM station, (VALUES (-1), (0), (1)) AS x(dx), (VALUES (-1), (0), (1)) AS y(dy)""")
    total, closed, low, west, east, south, north = con.execute(
        """SELECT count(*), count(*) FILTER (WHERE status = 'permanently_closed'), count(*) FILTER (WHERE keyakinan IS NULL OR keyakinan < ?),
                  min(lng), max(lng), min(lat), max(lat) FROM place""", [a.min_confidence]).fetchone()
    con.execute(f"""COPY (
        SELECT p.id, replace(replace(coalesce(p.nama, ''), chr(10), ' '), chr(13), ' ') AS name, coalesce(p.kategori, '') AS category,
               replace(replace(coalesce(p.merek, ''), chr(10), ' '), chr(13), ' ') AS brand, round(p.keyakinan, 4) AS confidence, p.lng, p.lat
        FROM place p JOIN cell c ON c.cx = floor(p.lng / {CELL})::INT AND c.cy = floor(p.lat / {CELL})::INT
        WHERE p.keyakinan >= {float(a.min_confidence)} AND coalesce(p.status, '') <> 'permanently_closed' AND p.lng IS NOT NULL AND p.lat IS NOT NULL
        ORDER BY p.id
    ) TO '{a.out.replace("'", "''")}' (HEADER, DELIMITER ',')""")
    kept = con.execute("SELECT count(*) FROM read_csv(?, header = true)", [a.out]).fetchone()[0]

    manifest = {
        "name": "Overture Maps Foundation • places",
        "release": a.release,
        "licence": "CDLA Permissive 2.0 (sebagian data dari OpenStreetMap, ODbL)",
        "attribution": "© OpenStreetMap contributors, Overture Maps Foundation",
        "files": len(parts),
        "filesDigest": digest.hexdigest(),
        "rowsInSource": total,
        "rowsBelowConfidence": low,
        "rowsPermanentlyClosed": closed,
        "minConfidence": a.min_confidence,
        "rowsNearStations": kept,
        # Bounding box of the extract. Coverage is claimed inside it and nowhere else.
        "extent": [[west, south, east, north]],
        "preparedSeconds": round(time.time() - started, 1),
    }
    with open(os.path.splitext(a.out)[0] + ".json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
    print(json.dumps(manifest, ensure_ascii=False))


if __name__ == "__main__":
    main()
