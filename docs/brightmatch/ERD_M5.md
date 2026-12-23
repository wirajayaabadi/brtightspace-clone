# ERD • model transaksi M5

Terakhir diperbarui: 23 Desember 2026 • Sumber: migrasi `db/migrations/0018_negotiation.sql` sampai `0021_contract.sql` • Dibangkitkan oleh `scripts/docs/erd-m5.py` dari berkas migrasi, tidak diketik ulang

Dokumen ini melengkapi ERD rancangan pada `Brightspace_Paket_3.md` dengan tabel yang benar-benar dibangun pada M5. Tabel M1 sampai M4 yang dirujuk digambar tanpa kolom. Nama tabel dan kolom memakai bahasa Inggris sesuai kode.

M5 menambah 17 tabel: `offer`, `offer_version`, `offer_version_unit`, `offer_approval`, `bid_round`, `round_unit`, `invitation`, `award`, `bid_refusal`, `reservation`, `reservation_unit`, `contract_template`, `contract`, `contract_unit`, `contract_document`, `contract_approval`, `contract_event`.

## 1. Diagram

```mermaid
erDiagram
  offer {
    uuid id PK
    uuid opportunity_id FK
    uuid organization_id FK
    text kind
    uuid round_id FK
    text status
    uuid current_version_id FK
    uuid origin_version_id FK
    uuid opened_by FK
  }
  offer_version {
    uuid id PK
    uuid offer_id FK
    uuid parent_id FK
    uuid author_account FK
    text state
  }
  offer_version_unit {
    uuid version_id PK, FK
    uuid unit_id PK, FK
    uuid station_id FK
  }
  offer_approval {
    uuid id PK
    uuid version_id FK
    uuid station_id FK
    uuid actor_account FK
    uuid mandate_id FK
  }
  bid_round {
    uuid id PK
    uuid station_id FK
    uuid owner_account FK
    uuid mandate_id FK
    uuid parent_round_id FK
    text status
    uuid recommended_version_id FK
    uuid evaluated_by FK
    uuid ended_by FK
  }
  round_unit {
    uuid round_id PK, FK
    uuid unit_id PK, FK
  }
  invitation {
    uuid id PK
    uuid round_id FK
    uuid organization_id FK
    uuid opportunity_id FK
    text state
    uuid invited_by FK
  }
  award {
    uuid id PK
    uuid round_id FK
    uuid version_id FK
    uuid offer_id FK
    uuid organization_id FK
    uuid opportunity_id FK
    uuid actor_account FK
    uuid mandate_id FK
    text status
    uuid accepted_by FK
    uuid withdrawn_by FK
  }
  bid_refusal {
    bigint id PK
    uuid round_id FK
    uuid organization_id FK
    uuid account_id FK
  }
  reservation {
    uuid id PK
    uuid opportunity_id FK
    uuid organization_id FK
    uuid version_id FK
    text status
    uuid created_by FK
    uuid ended_by FK
    uuid contract_id FK
  }
  reservation_unit {
    uuid reservation_id PK, FK
    uuid unit_id PK, FK
  }
  contract_template {
    uuid id PK
    text status
    uuid created_by FK
  }
  contract {
    uuid id PK
    uuid opportunity_id FK
    uuid organization_id FK
    uuid station_id FK
    uuid version_id FK
    uuid predecessor_id FK
    uuid template_id FK
    text status
    uuid current_document_id FK
    uuid signed_by FK
    uuid signed_document_id FK
    uuid activated_by FK
    uuid operational_recorded_by FK
    uuid ended_by FK
    uuid created_by FK
  }
  contract_unit {
    uuid contract_id PK, FK
    uuid unit_id PK, FK
  }
  contract_document {
    uuid id PK
    uuid contract_id FK
    text kind
    uuid file_id FK
    text state
    uuid withdrawn_by FK
    uuid created_by FK
  }
  contract_approval {
    uuid id PK
    uuid contract_id FK
    uuid document_id FK
    uuid actor_account FK
    uuid mandate_id FK
  }
  contract_event {
    bigint id PK
    uuid contract_id FK
    text kind
    uuid actor_account FK
  }
  opportunity ||--o{ offer : "opportunity_id"
  organization ||--o{ offer : "organization_id"
  bid_round ||--o{ offer : "round_id"
  offer_version ||--o{ offer : "current_version_id"
  offer_version ||--o{ offer : "origin_version_id"
  account ||--o{ offer : "opened_by"
  offer ||--o{ offer_version : "offer_id"
  offer_version ||--o{ offer_version : "parent_id"
  account ||--o{ offer_version : "author_account"
  offer_version ||--o{ offer_version_unit : "version_id"
  unit ||--o{ offer_version_unit : "unit_id"
  station ||--o{ offer_version_unit : "station_id"
  offer_version ||--o{ offer_approval : "version_id"
  station ||--o{ offer_approval : "station_id"
  account ||--o{ offer_approval : "actor_account"
  mandate ||--o{ offer_approval : "mandate_id"
  station ||--o{ bid_round : "station_id"
  account ||--o{ bid_round : "owner_account"
  mandate ||--o{ bid_round : "mandate_id"
  bid_round ||--o{ bid_round : "parent_round_id"
  offer_version ||--o{ bid_round : "recommended_version_id"
  account ||--o{ bid_round : "evaluated_by"
  account ||--o{ bid_round : "ended_by"
  bid_round ||--o{ round_unit : "round_id"
  unit ||--o{ round_unit : "unit_id"
  bid_round ||--o{ invitation : "round_id"
  organization ||--o{ invitation : "organization_id"
  opportunity ||--o{ invitation : "opportunity_id"
  account ||--o{ invitation : "invited_by"
  bid_round ||--o{ award : "round_id"
  offer_version ||--o{ award : "version_id"
  offer ||--o{ award : "offer_id"
  organization ||--o{ award : "organization_id"
  opportunity ||--o{ award : "opportunity_id"
  account ||--o{ award : "actor_account"
  mandate ||--o{ award : "mandate_id"
  account ||--o{ award : "accepted_by"
  account ||--o{ award : "withdrawn_by"
  bid_round ||--o{ bid_refusal : "round_id"
  organization ||--o{ bid_refusal : "organization_id"
  account ||--o{ bid_refusal : "account_id"
  opportunity ||--o{ reservation : "opportunity_id"
  organization ||--o{ reservation : "organization_id"
  offer_version ||--o{ reservation : "version_id"
  account ||--o{ reservation : "created_by"
  account ||--o{ reservation : "ended_by"
  contract ||--o{ reservation : "contract_id"
  reservation ||--o{ reservation_unit : "reservation_id"
  unit ||--o{ reservation_unit : "unit_id"
  account ||--o{ contract_template : "created_by"
  opportunity ||--o{ contract : "opportunity_id"
  organization ||--o{ contract : "organization_id"
  station ||--o{ contract : "station_id"
  offer_version ||--o{ contract : "version_id"
  contract ||--o{ contract : "predecessor_id"
  contract_template ||--o{ contract : "template_id"
  contract_document ||--o{ contract : "current_document_id"
  account ||--o{ contract : "signed_by"
  contract_document ||--o{ contract : "signed_document_id"
  account ||--o{ contract : "activated_by"
  account ||--o{ contract : "operational_recorded_by"
  account ||--o{ contract : "ended_by"
  account ||--o{ contract : "created_by"
  contract ||--o{ contract_unit : "contract_id"
  unit ||--o{ contract_unit : "unit_id"
  contract ||--o{ contract_document : "contract_id"
  file_object ||--o{ contract_document : "file_id"
  account ||--o{ contract_document : "withdrawn_by"
  account ||--o{ contract_document : "created_by"
  contract ||--o{ contract_approval : "contract_id"
  contract_document ||--o{ contract_approval : "document_id"
  account ||--o{ contract_approval : "actor_account"
  mandate ||--o{ contract_approval : "mandate_id"
  contract ||--o{ contract_event : "contract_id"
  account ||--o{ contract_event : "actor_account"
  offer_version ||--o{ opportunity : "agreed_version_id"
  offer_version ||--o{ assessment : "offer_ref"
```

Diagram hanya memuat kolom kunci dan kolom status; daftar kolom lengkap ada di bagian 2. Tabel tanpa kolom pada diagram (`account`, `assessment`, `file_object`, `mandate`, `opportunity`, `organization`, `station`, `unit`) berasal dari M1 sampai M4.

Garis dibaca dari tabel yang dirujuk ke tabel yang merujuk; labelnya nama kolom foreign key. `allocation` (ledger M2) tidak memiliki foreign key ke `reservation` atau `contract`: komitmennya disimpan sebagai teks (`commitment_kind`, `commitment_ref`) dan dijaga trigger `allocation_commitment_guard`.

## 2. Tabel dan kolom

### offer

Migrasi `0018_negotiation.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `opportunity_id` | uuid |  | ya | `opportunity` |
| `organization_id` | uuid |  | ya | `organization` |
| `kind` | text |  | ya |  |
| `round_id` | uuid |  |  | `bid_round` |
| `status` | text |  | ya |  |
| `current_version_id` | uuid |  |  | `offer_version` |
| `origin_version_id` | uuid |  |  | `offer_version` |
| `opened_by` | uuid |  | ya | `account` |
| `opened_side` | text |  | ya |  |
| `closed_reason` | text |  |  |  |
| `closed_at` | timestamptz |  |  |  |
| `is_synthetic` | boolean |  | ya |  |
| `created_at` | timestamptz |  | ya |  |
| `updated_at` | timestamptz |  | ya |  |
| `row_version` | integer |  | ya |  |

### offer_version

Migrasi `0018_negotiation.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `offer_id` | uuid |  | ya | `offer` |
| `version_no` | integer |  | ya |  |
| `parent_id` | uuid |  |  | `offer_version` |
| `period_from` | date |  | ya |  |
| `period_to` | date |  | ya |  |
| `annual_rent` | bigint |  | ya |  |
| `payment_schedule` | text |  | ya |  |
| `deposit` | bigint |  |  |  |
| `included_services` | text |  |  |  |
| `conditions` | text |  |  |  |
| `valid_until` | timestamptz |  | ya |  |
| `author_account` | uuid |  | ya | `account` |
| `author_side` | text |  | ya |  |
| `note` | text |  |  |  |
| `state` | text |  | ya |  |
| `received_at` | timestamptz |  | ya |  |
| `decided_at` | timestamptz |  |  |  |
| `decided_reason` | text |  |  |  |

### offer_version_unit

Migrasi `0018_negotiation.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `version_id` | uuid | PK | ya | `offer_version` |
| `unit_id` | uuid | PK | ya | `unit` |
| `station_id` | uuid |  | ya | `station` |
| `annual_rent` | bigint |  | ya |  |

### offer_approval

Migrasi `0018_negotiation.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `version_id` | uuid |  | ya | `offer_version` |
| `side` | text |  | ya |  |
| `station_id` | uuid |  |  | `station` |
| `actor_account` | uuid |  | ya | `account` |
| `mandate_id` | uuid |  |  | `mandate` |
| `decision` | text |  | ya |  |
| `basis` | text |  | ya |  |
| `reason` | text |  |  |  |
| `at` | timestamptz |  | ya |  |

### bid_round

Migrasi `0019_bidding.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `station_id` | uuid |  | ya | `station` |
| `owner_account` | uuid |  | ya | `account` |
| `organizer_side` | text |  | ya |  |
| `mandate_id` | uuid |  |  | `mandate` |
| `parent_round_id` | uuid |  |  | `bid_round` |
| `title` | text |  | ya |  |
| `period_from` | date |  | ya |  |
| `period_to` | date |  | ya |  |
| `payment_schedule` | text |  | ya |  |
| `deposit` | bigint |  |  |  |
| `included_services` | text |  |  |  |
| `conditions` | text |  |  |  |
| `selection_criteria` | text |  | ya |  |
| `min_annual_rent` | bigint |  |  |  |
| `sealed` | boolean |  | ya |  |
| `tie_break` | text |  | ya |  |
| `bid_valid_days` | integer |  | ya |  |
| `opens_at` | timestamptz |  |  |  |
| `deadline` | timestamptz |  | ya |  |
| `status` | text |  | ya |  |
| `outcome` | text |  |  |  |
| `recommended_version_id` | uuid |  |  | `offer_version` |
| `evaluation` | jsonb |  |  |  |
| `evaluated_by` | uuid |  |  | `account` |
| `evaluated_at` | timestamptz |  |  |  |
| `closed_at` | timestamptz |  |  |  |
| `end_reason` | text |  |  |  |
| `ended_by` | uuid |  |  | `account` |
| `ended_at` | timestamptz |  |  |  |
| `is_synthetic` | boolean |  | ya |  |
| `created_at` | timestamptz |  | ya |  |
| `updated_at` | timestamptz |  | ya |  |
| `row_version` | integer |  | ya |  |

### round_unit

Migrasi `0019_bidding.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `round_id` | uuid | PK | ya | `bid_round` |
| `unit_id` | uuid | PK | ya | `unit` |

### invitation

Migrasi `0019_bidding.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `round_id` | uuid |  | ya | `bid_round` |
| `organization_id` | uuid |  | ya | `organization` |
| `opportunity_id` | uuid |  | ya | `opportunity` |
| `state` | text |  | ya |  |
| `invited_by` | uuid |  | ya | `account` |
| `invited_at` | timestamptz |  | ya |  |
| `responded_at` | timestamptz |  |  |  |
| `response_reason` | text |  |  |  |

### award

Migrasi `0019_bidding.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `round_id` | uuid |  | ya | `bid_round` |
| `version_id` | uuid |  | ya | `offer_version` |
| `offer_id` | uuid |  | ya | `offer` |
| `organization_id` | uuid |  | ya | `organization` |
| `opportunity_id` | uuid |  | ya | `opportunity` |
| `actor_account` | uuid |  | ya | `account` |
| `actor_role` | text |  | ya |  |
| `mandate_id` | uuid |  | ya | `mandate` |
| `reason` | text |  | ya |  |
| `basis` | jsonb |  | ya |  |
| `prior_state` | text |  |  |  |
| `status` | text |  | ya |  |
| `accepted_by` | uuid |  |  | `account` |
| `accepted_at` | timestamptz |  |  |  |
| `withdrawn_by` | uuid |  |  | `account` |
| `withdrawn_side` | text |  |  |  |
| `withdrawn_reason` | text |  |  |  |
| `withdrawn_at` | timestamptz |  |  |  |
| `created_at` | timestamptz |  | ya |  |

### bid_refusal

Migrasi `0019_bidding.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | bigint | PK | ya |  |
| `round_id` | uuid |  | ya | `bid_round` |
| `organization_id` | uuid |  |  | `organization` |
| `account_id` | uuid |  |  | `account` |
| `reason` | text |  | ya |  |
| `received_at` | timestamptz |  | ya |  |
| `deadline` | timestamptz |  |  |  |

### reservation

Migrasi `0020_reservation.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `opportunity_id` | uuid |  | ya | `opportunity` |
| `organization_id` | uuid |  | ya | `organization` |
| `version_id` | uuid |  | ya | `offer_version` |
| `period_from` | date |  | ya |  |
| `period_to` | date |  | ya |  |
| `status` | text |  | ya |  |
| `hold_expires_at` | timestamptz |  | ya |  |
| `hold_hours` | integer |  | ya |  |
| `parameter_ref` | text |  | ya |  |
| `created_by` | uuid |  | ya | `account` |
| `created_at` | timestamptz |  | ya |  |
| `ended_at` | timestamptz |  |  |  |
| `ended_by` | uuid |  |  | `account` |
| `end_reason` | text |  |  |  |
| `contract_id` | uuid |  |  | `contract` |
| `is_synthetic` | boolean |  | ya |  |
| `row_version` | integer |  | ya |  |

### reservation_unit

Migrasi `0020_reservation.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `reservation_id` | uuid | PK | ya | `reservation` |
| `unit_id` | uuid | PK | ya | `unit` |

### contract_template

Migrasi `0021_contract.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `key` | text |  | ya |  |
| `version` | integer |  | ya |  |
| `title` | text |  | ya |  |
| `body` | text |  | ya |  |
| `status` | text |  | ya |  |
| `label` | text |  | ya |  |
| `note` | text |  |  |  |
| `created_by` | uuid |  |  | `account` |
| `created_at` | timestamptz |  | ya |  |
| `retired_at` | timestamptz |  |  |  |

### contract

Migrasi `0021_contract.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `number` | text |  | ya |  |
| `opportunity_id` | uuid |  | ya | `opportunity` |
| `organization_id` | uuid |  | ya | `organization` |
| `station_id` | uuid |  | ya | `station` |
| `version_id` | uuid |  |  | `offer_version` |
| `predecessor_id` | uuid |  |  | `contract` |
| `template_id` | uuid |  | ya | `contract_template` |
| `period_from` | date |  | ya |  |
| `period_to` | date |  | ya |  |
| `annual_rent` | bigint |  | ya |  |
| `payment_schedule` | text |  | ya |  |
| `deposit` | bigint |  |  |  |
| `included_services` | text |  |  |  |
| `conditions` | text |  |  |  |
| `status` | text |  | ya |  |
| `current_document_id` | uuid |  |  | `contract_document` |
| `signed_on` | date |  |  |  |
| `signed_at` | timestamptz |  |  |  |
| `signed_by` | uuid |  |  | `account` |
| `signed_document_id` | uuid |  |  | `contract_document` |
| `allocation_state` | text |  | ya |  |
| `allocation_problem` | text |  |  |  |
| `secured_at` | timestamptz |  |  |  |
| `escalated_at` | timestamptz |  |  |  |
| `activated_at` | timestamptz |  |  |  |
| `activated_by` | uuid |  |  | `account` |
| `operational_on` | date |  |  |  |
| `operational_note` | text |  |  |  |
| `operational_recorded_by` | uuid |  |  | `account` |
| `operational_recorded_at` | timestamptz |  |  |  |
| `ended_on` | date |  |  |  |
| `ended_at` | timestamptz |  |  |  |
| `ended_by` | uuid |  |  | `account` |
| `end_reason` | text |  |  |  |
| `is_synthetic` | boolean |  | ya |  |
| `created_by` | uuid |  | ya | `account` |
| `created_at` | timestamptz |  | ya |  |
| `updated_at` | timestamptz |  | ya |  |
| `row_version` | integer |  | ya |  |

### contract_unit

Migrasi `0021_contract.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `contract_id` | uuid | PK | ya | `contract` |
| `unit_id` | uuid | PK | ya | `unit` |
| `annual_rent` | bigint |  | ya |  |

### contract_document

Migrasi `0021_contract.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `contract_id` | uuid |  | ya | `contract` |
| `version_no` | integer |  | ya |  |
| `kind` | text |  | ya |  |
| `source` | text |  | ya |  |
| `file_id` | uuid |  | ya | `file_object` |
| `sha256` | text |  | ya |  |
| `clauses` | text |  |  |  |
| `note` | text |  |  |  |
| `state` | text |  | ya |  |
| `withdrawn_at` | timestamptz |  |  |  |
| `withdrawn_by` | uuid |  |  | `account` |
| `withdrawn_reason` | text |  |  |  |
| `created_by` | uuid |  | ya | `account` |
| `created_at` | timestamptz |  | ya |  |

### contract_approval

Migrasi `0021_contract.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | uuid | PK | ya |  |
| `contract_id` | uuid |  | ya | `contract` |
| `document_id` | uuid |  | ya | `contract_document` |
| `side` | text |  | ya |  |
| `actor_account` | uuid |  | ya | `account` |
| `actor_role` | text |  | ya |  |
| `mandate_id` | uuid |  |  | `mandate` |
| `decision` | text |  | ya |  |
| `reason` | text |  |  |  |
| `at` | timestamptz |  | ya |  |

### contract_event

Migrasi `0021_contract.sql`.

| Kolom | Tipe | Kunci | Wajib | Merujuk |
|---|---|---|---|---|
| `id` | bigint | PK | ya |  |
| `contract_id` | uuid |  | ya | `contract` |
| `kind` | text |  | ya |  |
| `from_status` | text |  |  |  |
| `to_status` | text |  |  |  |
| `actor_account` | uuid |  |  | `account` |
| `actor_role` | text |  |  |  |
| `reason` | text |  |  |  |
| `payload` | jsonb |  | ya |  |
| `at` | timestamptz |  | ya |  |

## 3. Perubahan pada tabel yang sudah ada

| Tabel | Perubahan | Migrasi |
|---|---|---|
| `opportunity` | Kolom baru `agreed_version_id` (uuid), merujuk `offer_version` | `0018_negotiation.sql` |
| `assessment` | Foreign key `offer_ref` ke `offer_version` | `0018_negotiation.sql` |

## 4. Aturan integritas pada tingkat database

Aturan berikut ditegakkan database sendiri. Aplikasi memeriksa hal yang sama lebih dulu; baris di bawah adalah pengaman terakhir bila pemeriksaan aplikasi terlewati atau dua permintaan berjalan serentak.

| Objek | Jenis | Yang dijamin | Migrasi |
|---|---|---|---|
| `allocation` EXCLUDE (cell_id, span) WHERE active | Exclusion constraint (M2) | Satu Physical Cell tidak dapat memiliki dua alokasi aktif dengan periode beririsan. Periode setengah terbuka, sehingga periode bersebelahan sah. Dipakai penahanan dan alokasi kontrak M5 | `0007_inventory.sql` |
| `allocation_commitment_guard` | Trigger | Baris ledger milik reservasi selalu menunjuk reservasi yang ada, dan penahanan reservasi selalu memiliki waktu berakhir | `0020_reservation.sql` |
| `reservation_live_idx` | Unique index parsial | Satu penahanan hidup per peluang: permintaan yang sama dikirim dua kali menemukan penahanan pertama | `0020_reservation.sql` |
| `offer_live_direct_idx` | Unique index parsial | Satu negosiasi langsung berjalan per peluang | `0018_negotiation.sql` |
| `offer_version_in_force_idx` | Unique index parsial | Paling banyak satu versi penawaran yang berlaku | `0018_negotiation.sql` |
| `offer_approval_once_idx` | Unique index | Satu keputusan per sisi (dan per SPBU untuk dealer) atas satu versi | `0018_negotiation.sql` |
| `offer_approval_guard` | Trigger | Persetujuan tidak dapat disimpan pada versi yang sudah digantikan, ditarik, ditolak atau lewat masa berlakunya | `0018_negotiation.sql` |
| `offer_bid_once_idx` | Unique index parsial | Satu bid per organisasi yang diundang per putaran; revisinya adalah versi | `0019_bidding.sql` |
| `bid_version_guard` | Trigger | Waktu terima bid diisi jam server database. Bid ditolak bila putaran tidak terbuka, bila diterima tepat pada tenggat atau sesudahnya, atau bila organisasinya tidak memegang undangan | `0019_bidding.sql` |
| `award_in_force_idx` | Unique index parsial | Satu penetapan yang berlaku per putaran. Pengganti adalah baris baru setelah penetapan sebelumnya ditarik | `0019_bidding.sql` |
| `contract_template_published_idx` | Unique index parsial | Satu versi terbit per templat | `0021_contract.sql` |
| `contract_open_idx`, `contract_agreed_idx`, `contract_renewal_idx` | Unique index parsial | Satu kontrak yang sedang disusun dan satu kontrak yang mengikat per peluang; satu renewal per kontrak sebelumnya selama belum dibatalkan | `0021_contract.sql` |
| `contract_terms_guard`, `contract_unit_guard` | Trigger | Pihak, SPBU, versi kesepakatan, periode, sewa, jadwal bayar, deposit, syarat, nomor dan unit kontrak tidak dapat diubah setelah ditulis. Renewal adalah kontrak baru | `0021_contract.sql` |
| `contract_document_signed_idx` | Unique index parsial | Satu salinan bertanda tangan per kontrak | `0021_contract.sql` |
| `contract_approval` UNIQUE (document_id, side) dan `contract_approval_guard` | Unique dan trigger | Satu keputusan per sisi atas satu versi dokumen, dan hanya atas versi yang sedang ditinjau. Persetujuan dealer selalu membawa mandat | `0021_contract.sql` |
| `reservation` CHECK (status = converted) = (contract_id IS NOT NULL) | Check | Penahanan yang berubah menjadi alokasi kontrak selalu menunjuk kontraknya | `0020_reservation.sql`, `0021_contract.sql` |

## Riwayat dokumen

| Tanggal | Perubahan |
|---|---|
| 2026-12-23 | Dibuat pada M5 dari migrasi 0018 sampai 0021. |
