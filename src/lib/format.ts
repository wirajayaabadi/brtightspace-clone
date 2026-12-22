/** Format angka mengikuti tampilan Brightspace: "Rp. 62,638,889", "3.75 m²", "23000 w". */
export function rupiah(n: number | null | undefined): string {
  if (n === null || n === undefined) return "Rp. ";
  return "Rp. " + Math.round(n).toLocaleString("en-US");
}

/** "Rp 36.000.000": gaya kartu dan penanda di peta jelajah situs asli. */
export const rupiahTitik = (n: number): string => "Rp " + Math.round(n).toLocaleString("id-ID");

export function bilangan(n: number | null | undefined): string {
  return n === null || n === undefined ? "" : String(n);
}

export const fotoUrl = (sha: string | null | undefined, kecil = false): string =>
  sha ? `/foto/${sha}${kecil ? "?k=1" : ""}` : "/assets/placeholder.webp";

export const urlSpbu = (id: string) => `/detail/spbu?id=${encodeURIComponent(id)}`;
export const urlLahan = (spbuId: string, lahanId: string) =>
  `/detail/lahan?id=${encodeURIComponent(spbuId)}&lahanId=${encodeURIComponent(lahanId)}`;

export const satu = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? "";

/** Harga dari isian saring: boleh ditulis dengan pemisah ribuan. */
export const bacaHarga = (v: string): number | undefined => (/^\d[\d.,\s]*$/.test(v.trim()) ? Number(v.replace(/[.,\s]/g, "")) : undefined);
/** Luas dan koordinat dari isian atau alamat: boleh berdesimal, koma dianggap titik. */
export const bacaDesimal = (v: string): number | undefined =>
  v.trim() !== "" && Number.isFinite(Number(v.replace(",", "."))) ? Number(v.replace(",", ".")) : undefined;
