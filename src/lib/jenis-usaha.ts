/**
 * Jenis usaha penyewa dan hitungan "Best Use Recommendation".
 *
 * Brightspace asli memakai master kategori dan sub-kategori Pertamina yang tidak ikut tersalin. Di replika, jenis usaha
 * ditebak dari teks nama outlet dengan aturan di bawah. Nama kategori mengikuti daftar kategori Pertamina (KATEGORI_PERTAMINA,
 * dilihat di formulir Kontak SPBU situs asli); sub-kategori memakai nama asli sejauh pernah terlihat di tabel Best Use
 * (mis. "Mailbox/Post/Couries", "Laundry/Dry Cleaning"), sisanya penamaan replika.
 *
 * Berkas ini murni (tanpa impor), supaya bisa diuji langsung dengan `npm test`.
 */

/** Kategori usaha Pertamina, urut seperti pilihan "Kategori" di formulir Kontak SPBU situs asli. */
export const KATEGORI_PERTAMINA = [
  "Food & Beverage", "Convenience Store (C-Store)", "Auto Care", "Advertising", "Activation", "Financial Service",
  "Office", "Fasilitas EBT", "Produk pertamina", "UMKM", "Other Service",
] as const;

export type JenisUsaha = { id: string; kategori: string; sub: string; pola: RegExp };

/** Urutan penting: aturan pertama yang cocok menang. */
export const JENIS_USAHA: JenisUsaha[] = [
  { id: "lpg", kategori: "Produk pertamina", sub: "LPG / Bright Gas", pola: /lpg|elpiji|bright\s*gas|pangkalan|npso/ },
  { id: "pelumas", kategori: "Produk pertamina", sub: "Lubricant", pola: /enduro|pelumas|\boli\b|lubric|olimart|all series/ },
  { id: "bank", kategori: "Financial Service", sub: "ATM / Bank", pola: /\bbank\b|\batm\b|\bbtn\b|\bbri\b|\bbni\b|\bbca\b|\bbsi\b|\bbjb\b|\bbpd\b|mandiri|cimb|danamon|maybank|permata|panin|sinarmas|muamalat/ },
  { id: "plts", kategori: "Fasilitas EBT", sub: "Solar Panel (PLTS)", pola: /plts|solar|panel surya/ },
  { id: "ev", kategori: "Fasilitas EBT", sub: "EV Charging / Battery Swap", pola: /charging|swap|electrum|\bev\b|spklu|spbklu|listrik|voltron|vgreen|ecgo/ },
  { id: "kurir", kategori: "Other Service", sub: "Mailbox/Post/Couries", pola: /j&(amp;)?t|\bjne\b|express|xpress|lalamove|sicepat|anteraja|\bpos\b|logistik|gudang|kurir|ninja|parcel|paket/ },
  { id: "nitrogen", kategori: "Auto Care", sub: "Nitrogen", pola: /nitro|\bn2b?\b/ },
  { id: "autocare", kategori: "Auto Care", sub: "Car/Motorcycle Service & Maintenance", pola: /cuci|wash|autocare|auto care|\d?_?wax|glaze|clean|bengkel|detailing|vacuum|\bban\b|servi[cs]e/ },
  { id: "pameran", kategori: "Other Service", sub: "Exhibition", pola: /pameran|booth|promosi|iklan|billboard|reklame|showroom|display|\bgrab\b|honda|yamaha|daihatsu|suzuki|toyota|mitsubishi|wuling/ },
  { id: "kesehatan", kategori: "Other Service", sub: "Pharmacy / Health", pola: /klinik|apotek|apotik|farmasi|optik|dokter|medika|kesehatan/ },
  { id: "kecantikan", kategori: "Other Service", sub: "Beauty and Fashion Service", pola: /salon|barber|cukur|pangkas|pijat|refleksi|\bspa\b/ },
  { id: "laundry", kategori: "Other Service", sub: "Laundry/Dry Cleaning", pola: /laundry|londri/ },
  { id: "fashion", kategori: "UMKM", sub: "Fashion", pola: /fashion|distro|baju|pakaian|busana|hijab|sepatu|\bhelm\b|aksesoris|parfum|kaos/ },
  { id: "roti", kategori: "Food and Beverage", sub: "Bakery / Snack", pola: /roti|bakery|brownies|donut|dunkin|bluder|lapis|\bkue\b|snack|martabak|cake|oleh-?oleh/ },
  { id: "minuman", kategori: "Food and Beverage", sub: "Coffee / Beverages", pola: /es teh|\bteh\b|kopi|warkop|coffee|cofe|cafe|kafe|minuman|juice|\bjus\b|chatime|mixue|bingxue|kenangan|air mineral|es kelapa|boba|thai tea/ },
  { id: "resto", kategori: "Food and Beverage", sub: "Restaurant / Food Stall", pola: /kebab|baba\s*rafi|\bkfc\b|\bcfc\b|a\s*&(amp;)?\s*w|mc\s*donald|kantin|warung|resto|makan|food|bakso|ayam|chicken|kitchen|nasi|burger|pizza|kuliner|catering|rujak|\bmie\b|sate|dapur/ },
  { id: "cstore", kategori: "Convenience Store ( C-Store)", sub: "C- Store (Basic Groceries)", pola: /bright store|bright by|alfamart|alfamidi|indomaret|minimarket|mini\s*market|mini\s*mart|mart\b|mart\d|toko|kios|ritel|retail|swalayan|grosir|circle\s*k|family\s*mart|lawson/ },
];

export const jenisById = new Map(JENIS_USAHA.map((j) => [j.id, j]));

/** Awalan "REGION II - " dipakai sebagian SPBU sebelum nama usahanya; tanpa lanjutan berarti tidak ada nama. */
const AWALAN_REGION = /^region\s*[ivx]+\s*(?:-\s*)?/;
const TANPA_NAMA = /^(-|belum ada informasi brand|n\/?a|tidak ada|kosong|umkm|lainnya|pertamina)?$/;

/** Id jenis usaha dari nama outlet, atau null bila namanya kosong atau tidak dikenali. */
export function jenisDariOutlet(outlet: string): string | null {
  const o = (outlet ?? "").trim().toLowerCase().replace(AWALAN_REGION, "").trim();
  if (TANPA_NAMA.test(o)) return null;
  for (const j of JENIS_USAHA) if (j.pola.test(o)) return j.id;
  return null;
}

export type Hitungan = Record<string, number>;
export type BarisBestUse = { id: string; kategori: string; sub: string; aktual: number; harapan: number; gap: number };

/** Batas supaya angka kecil tidak tampil sebagai selisih besar: minimal 3 ruang di sisi yang dibandingkan, dan harapan minimal 1. */
export const MIN_RUANG_BARIS = 3;

const jumlah = (h: Hitungan) => Object.values(h).reduce((a, b) => a + b, 0);

/**
 * Membandingkan bauran jenis usaha satu wilayah dengan bauran pembanding (nasional).
 * harapan = ruang tersewa wilayah × bagian jenis itu di pembanding; gap = aktual / harapan − 1.
 * Red Ocean: jenis yang lebih padat dari harapan. Blue Ocean: jenis yang lebih jarang dari harapan.
 */
export function bandingkanBauran(wilayah: Hitungan, pembanding: Hitungan): { merah: BarisBestUse[]; biru: BarisBestUse[] } {
  const nWilayah = jumlah(wilayah);
  const nPembanding = jumlah(pembanding);
  const merah: BarisBestUse[] = [];
  const biru: BarisBestUse[] = [];
  if (nWilayah === 0 || nPembanding === 0) return { merah, biru };
  for (const j of JENIS_USAHA) {
    const aktual = wilayah[j.id] ?? 0;
    const harapan = (nWilayah * (pembanding[j.id] ?? 0)) / nPembanding;
    if (harapan <= 0) continue;
    const baris = { id: j.id, kategori: j.kategori, sub: j.sub, aktual, harapan, gap: aktual / harapan - 1 };
    if (baris.gap > 0 && aktual >= MIN_RUANG_BARIS && harapan >= 1) merah.push(baris);
    else if (baris.gap < 0 && harapan >= MIN_RUANG_BARIS) biru.push(baris);
  }
  merah.sort((a, b) => b.gap - a.gap);
  biru.sort((a, b) => a.gap - b.gap);
  return { merah, biru };
}

/** "+200%" atau "-57%", dibulatkan seperti di situs asli. */
export const tulisGap = (gap: number): string => `${gap > 0 ? "+" : ""}${Math.round(gap * 100)}%`;
