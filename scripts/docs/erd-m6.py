# Builds docs/brightmatch/ERD_M6.md from migrations 0022..0024: tables, columns, keys and references are parsed, not typed.
# Usage, from the project root: python3 scripts/docs/erd-m6.py . > docs/brightmatch/ERD_M6.md
# The integrity rules of section 4 are written here by hand, next to the migration that enforces each of them.
import re, sys, pathlib
root = pathlib.Path(sys.argv[1])
files = ["0022_monitoring.sql", "0023_economics.sql", "0024_attribution.sql"]
tables, order, added_fk, added_cols = {}, [], [], []
for f in files:
    sql = (root / "db/migrations" / f).read_text(encoding="utf-8")
    sql = re.sub(r"--[^\n]*", "", sql)
    for m in re.finditer(r"CREATE TABLE (\w+) \((.*?)\n\);", sql, re.S):
        name, body = m.group(1), m.group(2)
        cols, pk = [], set()
        for line in body.split("\n"):
            line = line.strip().rstrip(",")
            if not line: continue
            mpk = re.match(r"PRIMARY KEY \(([^)]*)\)", line)
            if mpk: pk |= {c.strip() for c in mpk.group(1).split(",")}; continue
            if re.match(r"(CHECK|UNIQUE|FOREIGN KEY|EXCLUDE|CONSTRAINT)\b", line): continue
            mc = re.match(r"(\w+)\s+([a-z0-9_]+(?:\(\d+(?:,\s*\d+)?\))?(?:\[\])?)", line)
            if not mc: continue
            col, typ = mc.group(1), mc.group(2)
            ref = re.search(r"REFERENCES (\w+)", line)
            if "PRIMARY KEY" in line: pk.add(col)
            cols.append([col, typ, ref.group(1) if ref else None, "NOT NULL" in line or "PRIMARY KEY" in line])
        tables[name] = {"cols": cols, "pk": pk, "file": f}; order.append(name)
    for m in re.finditer(r"ALTER TABLE (\w+) ADD CONSTRAINT \w+ FOREIGN KEY \((\w+)\) REFERENCES (\w+)", sql):
        t, col, ref = m.groups()
        if t in tables:
            for c in tables[t]["cols"]:
                if c[0] == col: c[2] = ref
        else: added_fk.append((t, col, ref, f))
    for m in re.finditer(r"ALTER TABLE (\w+) ADD COLUMN (\w+) (\w+)(?: REFERENCES (\w+))?", sql):
        added_cols.append((*m.groups(), f))
ext = sorted({c[2] for t in tables.values() for c in t["cols"] if c[2] and c[2] not in tables} | {a[0] for a in added_cols} | {a[0] for a in added_fk})
out = []
w = out.append
w("# ERD • model pemantauan, ekonomi dan atribusi M6\n")
w("Terakhir diperbarui: 23 Desember 2026 • Sumber: migrasi `db/migrations/0022_monitoring.sql` sampai `0024_attribution.sql` • Dibangkitkan oleh `scripts/docs/erd-m6.py` dari berkas migrasi, tidak diketik ulang\n")
w("Dokumen ini melengkapi ERD rancangan pada `Brightspace_Paket_3.md` dengan tabel yang benar-benar dibangun pada M6 dan melanjutkan `ERD_M5.md`. Tabel M1 sampai M5 yang dirujuk digambar tanpa kolom. Nama tabel dan kolom memakai bahasa Inggris sesuai kode.\n")
w(f"M6 menambah {len(tables)} tabel: " + ", ".join(f"`{t}`" for t in order) + ".\n")
w("## 1. Diagram\n")
w("```mermaid\nerDiagram")
for name in order:
    t = tables[name]
    w(f"  {name} {{")
    for col, typ, ref, nn in t["cols"]:
        key = "PK" if col in t["pk"] and not ref else "PK, FK" if col in t["pk"] and ref else "FK" if ref else ""
        if key or col in ("status", "state", "kind"): w(f"    {re.sub(r'[^a-z0-9_]', '_', typ)} {col}" + (f" {key}" if key else ""))
    w("  }")
seen = set()
for name in order:
    for col, typ, ref, nn in tables[name]["cols"]:
        if not ref: continue
        k = (ref, name, col)
        if k in seen: continue
        seen.add(k)
        w(f'  {ref} ||--o{{ {name} : "{col}"')
for t, col, typ, ref, f in added_cols:
    if ref: w(f'  {ref} ||--o{{ {t} : "{col}"')
for t, col, ref, f in added_fk:
    w(f'  {ref} ||--o{{ {t} : "{col}"')
w("```\n")
w("Diagram hanya memuat kolom kunci dan kolom status; daftar kolom lengkap ada di bagian 2. Tabel tanpa kolom pada diagram (" + ", ".join(f"`{e}`" for e in ext) + ") berasal dari M1 sampai M5.\n")
w("Garis dibaca dari tabel yang dirujuk ke tabel yang merujuk; labelnya nama kolom foreign key. Tidak ada tabel M6 yang menyimpan agregat: laporan, dashboard dan ukuran bisnis dihitung dari tabel ini pada saat dibaca.\n")
w("## 2. Tabel dan kolom\n")
for name in order:
    t = tables[name]
    w(f"### {name}\n")
    w(f"Migrasi `{t['file']}`.\n")
    w("| Kolom | Tipe | Kunci | Wajib | Merujuk |\n|---|---|---|---|---|")
    for col, typ, ref, nn in t["cols"]:
        w(f"| `{col}` | {typ} | {'PK' if col in t['pk'] else ''} | {'ya' if nn else ''} | {('`' + ref + '`') if ref else ''} |")
    w("")
w("## 3. Perubahan pada tabel yang sudah ada\n")
w("| Tabel | Perubahan | Migrasi |\n|---|---|---|")
for t, col, typ, ref, f in added_cols: w(f"| `{t}` | Kolom baru `{col}` ({typ})" + (f", merujuk `{ref}`" if ref else "") + f" | `{f}` |")
for t, col, ref, f in added_fk: w(f"| `{t}` | Foreign key `{col}` ke `{ref}` | `{f}` |")
RULES = [
 ("`outlet` UNIQUE (contract_id)", "Unique", "Satu gerai per kontrak. Perpanjangan memakai gerai yang sama lewat rantai kontraknya", "`0022_monitoring.sql`"),
 ("`outlet` CHECK (status = onboarding) = (opened_on IS NULL)", "Check", "Gerai yang belum dibuka tidak pernah berstatus beroperasi: tanda tangan dan aktivasi kontrak tidak mengisi tanggal buka (BR-085)", "`0022_monitoring.sql`"),
 ("`opening` UNIQUE (outlet_id)", "Unique", "Satu pembukaan per gerai. Dua pencatatan serentak menghasilkan satu baris", "`0022_monitoring.sql`"),
 ("`outlet_observation` CHECK (turnover IS NULL OR side = tenant)", "Check", "Omzet hanya dapat berasal dari tenant. Kolom boleh kosong dan kosong bukan nol (BR-089)", "`0022_monitoring.sql`"),
 ("`outlet_observation` CHECK (turnover IS NOT NULL OR NOT turnover_shared)", "Check", "Izin berbagi omzet hanya bermakna bila omzetnya ada", "`0022_monitoring.sql`"),
 ("`contract_reminder` PRIMARY KEY (contract_id, threshold_days)", "Primary key", "Satu pengingat per kontrak per ambang, berapa kali pun pemeriksaan harian dijalankan", "`0022_monitoring.sql`"),
 ("`renewal_intent` CHECK (intent = renew OR char_length(reason) >= 5)", "Check", "Pernyataan tidak memperpanjang selalu beralasan", "`0022_monitoring.sql`"),
 ("`commercial_issue` CHECK (status = resolved) = (resolved_at dan resolution terisi)", "Check", "Isu yang selesai selalu memuat penyelesaiannya", "`0022_monitoring.sql`"),
 ("`contract_entitlement_current_idx`", "Unique index parsial", "Satu hak Pertamina yang berlaku per kontrak per jenis. Versi lama tetap tersimpan sebagai `superseded`", "`0023_economics.sql`"),
 ("`economic_event_identity_idx` (contract_id, kind, booked_on, seq) WHERE state <> void", "Unique index parsial", "Satu peristiwa ekonomi per kontrak, jenis dan tanggal pembukuan. Laporan kedua atas pembayaran yang sama tidak dapat menjadi baris kedua, juga bila dua entitas melapor serentak (BR-087)", "`0023_economics.sql`"),
 ("`economic_event` CHECK (kind = rent) OR beneficiary = pertamina", "Check", "Fee dan bagi hasil selalu milik Pertamina; sewa mengikuti penerimanya dan tidak otomatis milik Pertamina (aturan bisnis 21)", "`0023_economics.sql`"),
 ("`economic_event` CHECK (state = held) = (hold_reason IS NOT NULL)", "Check", "Peristiwa yang ditahan selalu menyebut sebabnya", "`0023_economics.sql`"),
 ("`payment_ref_identity_idx` (source, lower(external_reference)) WHERE active", "Unique index parsial", "Satu referensi pembayaran dari satu sumber menunjuk tepat satu peristiwa", "`0023_economics.sql`"),
 ("`commercial_issue_event_idx`", "Unique index parsial", "Satu isu rekonsiliasi per peristiwa yang ditahan", "`0023_economics.sql`"),
 ("`attribution_current_idx`", "Unique index parsial", "Satu klasifikasi yang berlaku per pembukaan. Keputusan sebelumnya tersimpan sebagai `superseded`", "`0024_attribution.sql`"),
 ("`analysis_parameter_key_check`", "Check (diperluas)", "Kunci parameter `monitoring` ditambahkan; versi pertamanya berlabel demo", "`0022_monitoring.sql`"),
 ("`allocation` EXCLUDE (cell_id, span) WHERE active", "Exclusion constraint (M2)", "Tidak berubah pada M6. Diperiksa ulang pada hasil pemulihan backup (RUN-20261223-09)", "`0007_inventory.sql` (M2)"),
]

w("")
w("## 4. Aturan integritas pada tingkat database\n")
w("Aturan berikut ditegakkan database sendiri. Aplikasi memeriksa hal yang sama lebih dulu; baris di bawah adalah pengaman terakhir bila pemeriksaan aplikasi terlewati atau dua permintaan berjalan serentak.\n")
w("| Objek | Jenis | Yang dijamin | Migrasi |\n|---|---|---|---|")
for row in RULES: w("| " + " | ".join(row) + " |")
w("")
w("## Riwayat dokumen\n")
w("| Tanggal | Perubahan |\n|---|---|")
w("| 2026-12-23 | Dibuat pada M6 dari migrasi 0022 sampai 0024. |")
print("\n".join(out))
