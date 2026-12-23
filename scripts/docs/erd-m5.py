# Builds docs/brightmatch/ERD_M5.md from migrations 0018..0021: tables, columns, keys and references are parsed, not typed.
# Usage, from the project root: python3 scripts/docs/erd-m5.py . > docs/brightmatch/ERD_M5.md
# The integrity rules of section 4 are written here by hand, next to the migration that enforces each of them.
import re, sys, pathlib
root = pathlib.Path(sys.argv[1])
files = ["0018_negotiation.sql", "0019_bidding.sql", "0020_reservation.sql", "0021_contract.sql"]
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
w("# ERD • model transaksi M5\n")
w("Terakhir diperbarui: 23 Desember 2026 • Sumber: migrasi `db/migrations/0018_negotiation.sql` sampai `0021_contract.sql` • Dibangkitkan oleh `scripts/docs/erd-m5.py` dari berkas migrasi, tidak diketik ulang\n")
w("Dokumen ini melengkapi ERD rancangan pada `Brightspace_Paket_3.md` dengan tabel yang benar-benar dibangun pada M5. Tabel M1 sampai M4 yang dirujuk digambar tanpa kolom. Nama tabel dan kolom memakai bahasa Inggris sesuai kode.\n")
w(f"M5 menambah {len(tables)} tabel: " + ", ".join(f"`{t}`" for t in order) + ".\n")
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
w("Diagram hanya memuat kolom kunci dan kolom status; daftar kolom lengkap ada di bagian 2. Tabel tanpa kolom pada diagram (" + ", ".join(f"`{e}`" for e in ext) + ") berasal dari M1 sampai M4.\n")
w("Garis dibaca dari tabel yang dirujuk ke tabel yang merujuk; labelnya nama kolom foreign key. `allocation` (ledger M2) tidak memiliki foreign key ke `reservation` atau `contract`: komitmennya disimpan sebagai teks (`commitment_kind`, `commitment_ref`) dan dijaga trigger `allocation_commitment_guard`.\n")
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
 ("`allocation` EXCLUDE (cell_id, span) WHERE active", "Exclusion constraint (M2)", "Satu Physical Cell tidak dapat memiliki dua alokasi aktif dengan periode beririsan. Periode setengah terbuka, sehingga periode bersebelahan sah. Dipakai penahanan dan alokasi kontrak M5", "`0007_inventory.sql`"),
 ("`allocation_commitment_guard`", "Trigger", "Baris ledger milik reservasi selalu menunjuk reservasi yang ada, dan penahanan reservasi selalu memiliki waktu berakhir", "`0020_reservation.sql`"),
 ("`reservation_live_idx`", "Unique index parsial", "Satu penahanan hidup per peluang: permintaan yang sama dikirim dua kali menemukan penahanan pertama", "`0020_reservation.sql`"),
 ("`offer_live_direct_idx`", "Unique index parsial", "Satu negosiasi langsung berjalan per peluang", "`0018_negotiation.sql`"),
 ("`offer_version_in_force_idx`", "Unique index parsial", "Paling banyak satu versi penawaran yang berlaku", "`0018_negotiation.sql`"),
 ("`offer_approval_once_idx`", "Unique index", "Satu keputusan per sisi (dan per SPBU untuk dealer) atas satu versi", "`0018_negotiation.sql`"),
 ("`offer_approval_guard`", "Trigger", "Persetujuan tidak dapat disimpan pada versi yang sudah digantikan, ditarik, ditolak atau lewat masa berlakunya", "`0018_negotiation.sql`"),
 ("`offer_bid_once_idx`", "Unique index parsial", "Satu bid per organisasi yang diundang per putaran; revisinya adalah versi", "`0019_bidding.sql`"),
 ("`bid_version_guard`", "Trigger", "Waktu terima bid diisi jam server database. Bid ditolak bila putaran tidak terbuka, bila diterima tepat pada tenggat atau sesudahnya, atau bila organisasinya tidak memegang undangan", "`0019_bidding.sql`"),
 ("`award_in_force_idx`", "Unique index parsial", "Satu penetapan yang berlaku per putaran. Pengganti adalah baris baru setelah penetapan sebelumnya ditarik", "`0019_bidding.sql`"),
 ("`contract_template_published_idx`", "Unique index parsial", "Satu versi terbit per templat", "`0021_contract.sql`"),
 ("`contract_open_idx`, `contract_agreed_idx`, `contract_renewal_idx`", "Unique index parsial", "Satu kontrak yang sedang disusun dan satu kontrak yang mengikat per peluang; satu renewal per kontrak sebelumnya selama belum dibatalkan", "`0021_contract.sql`"),
 ("`contract_terms_guard`, `contract_unit_guard`", "Trigger", "Pihak, SPBU, versi kesepakatan, periode, sewa, jadwal bayar, deposit, syarat, nomor dan unit kontrak tidak dapat diubah setelah ditulis. Renewal adalah kontrak baru", "`0021_contract.sql`"),
 ("`contract_document_signed_idx`", "Unique index parsial", "Satu salinan bertanda tangan per kontrak", "`0021_contract.sql`"),
 ("`contract_approval` UNIQUE (document_id, side) dan `contract_approval_guard`", "Unique dan trigger", "Satu keputusan per sisi atas satu versi dokumen, dan hanya atas versi yang sedang ditinjau. Persetujuan dealer selalu membawa mandat", "`0021_contract.sql`"),
 ("`reservation` CHECK (status = converted) = (contract_id IS NOT NULL)", "Check", "Penahanan yang berubah menjadi alokasi kontrak selalu menunjuk kontraknya", "`0020_reservation.sql`, `0021_contract.sql`"),
]

w("")
w("## 4. Aturan integritas pada tingkat database\n")
w("Aturan berikut ditegakkan database sendiri. Aplikasi memeriksa hal yang sama lebih dulu; baris di bawah adalah pengaman terakhir bila pemeriksaan aplikasi terlewati atau dua permintaan berjalan serentak.\n")
w("| Objek | Jenis | Yang dijamin | Migrasi |\n|---|---|---|---|")
for row in RULES: w("| " + " | ".join(row) + " |")
w("")
w("## Riwayat dokumen\n")
w("| Tanggal | Perubahan |\n|---|---|")
w("| 2026-12-23 | Dibuat pada M5 dari migrasi 0018 sampai 0021. |")
print("\n".join(out))
