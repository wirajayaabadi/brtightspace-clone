# ERD • model pemantauan, ekonomi dan atribusi M6

Terakhir diperbarui: 23 Desember 2026 • Sumber: migrasi `db/migrations/0022_monitoring.sql` sampai `0024_attribution.sql` • Dibangkitkan oleh `scripts/docs/erd-m6.py` dari berkas migrasi, tidak diketik ulang

Dokumen ini melengkapi ERD rancangan pada `Brightspace_Paket_3.md` dengan tabel yang benar-benar dibangun pada M6 dan melanjutkan `ERD_M5.md`. Tabel M1 sampai M5 yang dirujuk digambar tanpa kolom. Nama tabel dan kolom memakai bahasa Inggris sesuai kode.

M6 menambah 11 tabel: `outlet`, `outlet_step`, `opening`, `outlet_observation`, `contract_reminder`, `renewal_intent`, `commercial_issue`, `contract_entitlement`, `economic_event`, `payment_ref`, `attribution`.

## 1. Diagram

```mermaid
erDiagram
  outlet {
    uuid id PK
    uuid contract_id FK
    uuid organization_id FK
    uuid brand_id FK
    uuid station_id FK
    text status
    uuid created_by FK
  }
  outlet_step {
    uuid outlet_id PK, FK
    text step PK
    uuid recorded_by FK
  }
  opening {
    uuid id PK
    uuid contract_id FK
    uuid outlet_id FK
    uuid recorded_by FK
  }
  outlet_observation {
    uuid id PK
    uuid outlet_id FK
    text status
    uuid recorded_by FK
  }
  contract_reminder {
    uuid contract_id PK, FK
    integer threshold_days PK
  }
  renewal_intent {
    uuid contract_id PK, FK
    text side PK
    uuid account_id FK
  }
  commercial_issue {
    uuid id PK
    uuid contract_id FK
    uuid outlet_id FK
    text kind
    text status
    uuid raised_by FK
    uuid handled_by FK
    uuid resolved_by FK
  }
  contract_entitlement {
    uuid id PK
    uuid contract_id FK
    text kind
    text status
    uuid superseded_by FK
    uuid recorded_by FK
  }
  economic_event {
    uuid id PK
    uuid contract_id FK
    text kind
    text state
    uuid entitlement_id FK
    uuid resolved_by FK
    uuid recorded_by FK
  }
  payment_ref {
    uuid id PK
    uuid event_id FK
    uuid recorded_by FK
  }
  attribution {
    uuid id PK
    uuid opening_id FK
    text status
    uuid decided_by FK
  }
  contract ||--o{ outlet : "contract_id"
  organization ||--o{ outlet : "organization_id"
  brand ||--o{ outlet : "brand_id"
  station ||--o{ outlet : "station_id"
  account ||--o{ outlet : "created_by"
  outlet ||--o{ outlet_step : "outlet_id"
  account ||--o{ outlet_step : "recorded_by"
  contract ||--o{ opening : "contract_id"
  outlet ||--o{ opening : "outlet_id"
  account ||--o{ opening : "recorded_by"
  outlet ||--o{ outlet_observation : "outlet_id"
  account ||--o{ outlet_observation : "recorded_by"
  contract ||--o{ contract_reminder : "contract_id"
  contract ||--o{ renewal_intent : "contract_id"
  account ||--o{ renewal_intent : "account_id"
  contract ||--o{ commercial_issue : "contract_id"
  outlet ||--o{ commercial_issue : "outlet_id"
  account ||--o{ commercial_issue : "raised_by"
  account ||--o{ commercial_issue : "handled_by"
  account ||--o{ commercial_issue : "resolved_by"
  contract ||--o{ contract_entitlement : "contract_id"
  account ||--o{ contract_entitlement : "superseded_by"
  account ||--o{ contract_entitlement : "recorded_by"
  contract ||--o{ economic_event : "contract_id"
  contract_entitlement ||--o{ economic_event : "entitlement_id"
  account ||--o{ economic_event : "resolved_by"
  account ||--o{ economic_event : "recorded_by"
  economic_event ||--o{ payment_ref : "event_id"
  account ||--o{ payment_ref : "recorded_by"
  opening ||--o{ attribution : "opening_id"
  account ||--o{ attribution : "decided_by"
  economic_event ||--o{ commercial_issue : "event_id"
```

Diagram hanya memuat kolom kunci dan kolom status; daftar kolom lengkap ada di bagian 2. Tabel tanpa kolom pada diagram (`account`, `brand`, `commercial_issue`, `contract`, `organization`, `station`) berasal dari M1 sampai M5.

Garis dibaca dari tabel yang dirujuk ke tabel yang merujuk; labelnya nama kolom foreign key. Tidak ada tabel M6 yang menyimpan agregat: laporan, dashboard dan ukuran bisnis dihitung dari tabel ini pada saat dibaca.

## 2. Tabel dan kolom

### outlet

Migrasi `0022_monitoring.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `contract_id` | uuid |  | ya | `contract` |
| `organization_id` | uuid |  | ya | `organization` |
| `brand_id` | uuid |  | ya | `brand` |
| `station_id` | uuid |  | ya | `station` |
| `name` | text |  | ya |  |
| `status` | text |  | ya |  |
| `planned_open_on` | date |  |  |  |
| `opened_on` | date |  |  |  |
| `closed_on` | date |  |  |  |
| `closed_reason` | text |  |  |  |
| `is_synthetic` | boolean |  | ya |  |
| `created_by` | uuid |  | ya | `account` |
| `created_role` | text |  | ya |  |
| `created_at` | timestamptz |  | ya |  |
| `updated_at` | timestamptz |  | ya |  |
| `row_version` | integer |  | ya |  |

### outlet_step

Migrasi `0022_monitoring.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `outlet_id` | uuid | PK | ya | `outlet` |
| `step` | text | PK | ya |  |
| `done_on` | date |  | ya |  |
| `note` | text |  |  |  |
| `recorded_by` | uuid |  | ya | `account` |
| `recorded_role` | text |  | ya |  |
| `recorded_at` | timestamptz |  | ya |  |

### opening

Migrasi `0022_monitoring.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `contract_id` | uuid |  | ya | `contract` |
| `outlet_id` | uuid |  | ya | `outlet` |
| `opened_on` | date |  | ya |  |
| `note` | text |  |  |  |
| `recorded_by` | uuid |  | ya | `account` |
| `recorded_role` | text |  | ya |  |
| `created_at` | timestamptz |  | ya |  |

### outlet_observation

Migrasi `0022_monitoring.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `outlet_id` | uuid |  | ya | `outlet` |
| `observed_on` | date |  | ya |  |
| `status` | text |  | ya |  |
| `note` | text |  |  |  |
| `turnover` | bigint |  |  |  |
| `turnover_period` | text |  |  |  |
| `turnover_shared` | boolean |  | ya |  |
| `side` | text |  | ya |  |
| `recorded_by` | uuid |  | ya | `account` |
| `recorded_role` | text |  | ya |  |
| `recorded_at` | timestamptz |  | ya |  |

### contract_reminder

Migrasi `0022_monitoring.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `contract_id` | uuid | PK | ya | `contract` |
| `threshold_days` | integer | PK | ya |  |
| `days_left` | integer |  | ya |  |
| `parameter_ref` | text |  | ya |  |
| `sent_at` | timestamptz |  | ya |  |

### renewal_intent

Migrasi `0022_monitoring.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `contract_id` | uuid | PK | ya | `contract` |
| `side` | text | PK | ya |  |
| `intent` | text |  | ya |  |
| `reason` | text |  |  |  |
| `account_id` | uuid |  | ya | `account` |
| `decided_at` | timestamptz |  | ya |  |

### commercial_issue

Migrasi `0022_monitoring.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `contract_id` | uuid |  | ya | `contract` |
| `outlet_id` | uuid |  |  | `outlet` |
| `kind` | text |  | ya |  |
| `severity` | text |  | ya |  |
| `title` | text |  | ya |  |
| `description` | text |  | ya |  |
| `status` | text |  | ya |  |
| `side` | text |  | ya |  |
| `raised_by` | uuid |  |  | `account` |
| `raised_role` | text |  | ya |  |
| `handled_by` | uuid |  |  | `account` |
| `resolution` | text |  |  |  |
| `resolved_by` | uuid |  |  | `account` |
| `resolved_at` | timestamptz |  |  |  |
| `created_at` | timestamptz |  | ya |  |
| `updated_at` | timestamptz |  | ya |  |
| `row_version` | integer |  | ya |  |

### contract_entitlement

Migrasi `0023_economics.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `contract_id` | uuid |  | ya | `contract` |
| `kind` | text |  | ya |  |
| `basis` | text |  | ya |  |
| `amount` | bigint |  |  |  |
| `percent` | numeric(7, 4) |  |  |  |
| `beneficiary` | text |  | ya |  |
| `evidence` | text |  | ya |  |
| `status` | text |  | ya |  |
| `superseded_at` | timestamptz |  |  |  |
| `superseded_by` | uuid |  |  | `account` |
| `is_synthetic` | boolean |  | ya |  |
| `recorded_by` | uuid |  | ya | `account` |
| `recorded_role` | text |  | ya |  |
| `created_at` | timestamptz |  | ya |  |

### economic_event

Migrasi `0023_economics.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `contract_id` | uuid |  | ya | `contract` |
| `kind` | text |  | ya |  |
| `beneficiary` | text |  | ya |  |
| `amount` | bigint |  | ya |  |
| `booked_on` | date |  | ya |  |
| `seq` | integer |  | ya |  |
| `state` | text |  | ya |  |
| `hold_reason` | text |  |  |  |
| `entitlement_id` | uuid |  |  | `contract_entitlement` |
| `resolution` | text |  |  |  |
| `resolution_reason` | text |  |  |  |
| `resolved_by` | uuid |  |  | `account` |
| `resolved_at` | timestamptz |  |  |  |
| `is_synthetic` | boolean |  | ya |  |
| `recorded_by` | uuid |  | ya | `account` |
| `recorded_role` | text |  | ya |  |
| `created_at` | timestamptz |  | ya |  |
| `updated_at` | timestamptz |  | ya |  |
| `row_version` | integer |  | ya |  |

### payment_ref

Migrasi `0023_economics.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `event_id` | uuid |  | ya | `economic_event` |
| `source` | text |  | ya |  |
| `external_reference` | text |  | ya |  |
| `amount` | bigint |  | ya |  |
| `recorded_by` | uuid |  | ya | `account` |
| `recorded_role` | text |  | ya |  |
| `created_at` | timestamptz |  | ya |  |
| `active` | boolean |  | ya |  |

### attribution

Migrasi `0024_attribution.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `opening_id` | uuid |  | ya | `opening` |
| `channel` | text |  | ya |  |
| `reason` | text |  | ya |  |
| `evidence` | jsonb |  | ya |  |
| `suggested` | text |  | ya |  |
| `status` | text |  | ya |  |
| `decided_by` | uuid |  | ya | `account` |
| `decided_role` | text |  | ya |  |
| `created_at` | timestamptz |  | ya |  |
| `superseded_at` | timestamptz |  |  |  |

## 3. Perubahan pada tabel yang sudah ada

| Tabel | Perubahan | Migrasi |
|---|---|---|
| `commercial_issue` | Kolom baru `event_id` (uuid), merujuk `economic_event` | `0023_economics.sql` |

## 4. Aturan integritas pada tingkat database

Aturan berikut ditegakkan database sendiri. Aplikasi memeriksa hal yang sama lebih dulu; baris di bawah adalah pengaman terakhir bila pemeriksaan aplikasi terlewati atau dua permintaan berjalan serentak.

| Objek | Jenis | Yang dijamin | Migrasi |
|---|---|---|---|
| `outlet` UNIQUE (contract_id) | Unique | Satu gerai per kontrak. Perpanjangan memakai gerai yang sama lewat rantai kontraknya | `0022_monitoring.sql` |
| `outlet` CHECK (status = onboarding) = (opened_on IS NULL) | Check | Gerai yang belum dibuka tidak pernah berstatus beroperasi: tanda tangan dan aktivasi kontrak tidak mengisi tanggal buka (BR-085) | `0022_monitoring.sql` |
| `opening` UNIQUE (outlet_id) | Unique | Satu pembukaan per gerai. Dua pencatatan serentak menghasilkan satu baris | `0022_monitoring.sql` |
| `outlet_observation` CHECK (turnover IS NULL OR side = tenant) | Check | Omzet hanya dapat berasal dari tenant. Kolom boleh kosong dan kosong bukan nol (BR-089) | `0022_monitoring.sql` |
| `outlet_observation` CHECK (turnover IS NOT NULL OR NOT turnover_shared) | Check | Izin berbagi omzet hanya bermakna bila omzetnya ada | `0022_monitoring.sql` |
| `contract_reminder` PRIMARY KEY (contract_id, threshold_days) | Primary key | Satu pengingat per kontrak per ambang, berapa kali pun pemeriksaan harian dijalankan | `0022_monitoring.sql` |
| `renewal_intent` CHECK (intent = renew OR char_length(reason) >= 5) | Check | Pernyataan tidak memperpanjang selalu beralasan | `0022_monitoring.sql` |
| `commercial_issue` CHECK (status = resolved) = (resolved_at dan resolution terisi) | Check | Isu yang selesai selalu memuat penyelesaiannya | `0022_monitoring.sql` |
| `contract_entitlement_current_idx` | Unique index parsial | Satu hak Pertamina yang berlaku per kontrak per jenis. Versi lama tetap tersimpan sebagai `superseded` | `0023_economics.sql` |
| `economic_event_identity_idx` (contract_id, kind, booked_on, seq) WHERE state <> void | Unique index parsial | Satu peristiwa ekonomi per kontrak, jenis dan tanggal pembukuan. Laporan kedua atas pembayaran yang sama tidak dapat menjadi baris kedua, juga bila dua entitas melapor serentak (BR-087) | `0023_economics.sql` |
| `economic_event` CHECK (kind = rent) OR beneficiary = pertamina | Check | Fee dan bagi hasil selalu milik Pertamina; sewa mengikuti penerimanya dan tidak otomatis milik Pertamina (aturan bisnis 21) | `0023_economics.sql` |
| `economic_event` CHECK (state = held) = (hold_reason IS NOT NULL) | Check | Peristiwa yang ditahan selalu menyebut sebabnya | `0023_economics.sql` |
| `payment_ref_identity_idx` (source, lower(external_reference)) WHERE active | Unique index parsial | Satu referensi pembayaran dari satu sumber menunjuk tepat satu peristiwa | `0023_economics.sql` |
| `commercial_issue_event_idx` | Unique index parsial | Satu isu rekonsiliasi per peristiwa yang ditahan | `0023_economics.sql` |
| `attribution_current_idx` | Unique index parsial | Satu klasifikasi yang berlaku per pembukaan. Keputusan sebelumnya tersimpan sebagai `superseded` | `0024_attribution.sql` |
| `analysis_parameter_key_check` | Check (diperluas) | Kunci parameter `monitoring` ditambahkan; versi pertamanya berlabel demo | `0022_monitoring.sql` |
| `allocation` EXCLUDE (cell_id, span) WHERE active | Exclusion constraint (M2) | Tidak berubah pada M6. Diperiksa ulang pada hasil pemulihan backup (RUN-20261223-09) | `0007_inventory.sql` (M2) |

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada M6 dari migrasi 0022 sampai 0024. |
