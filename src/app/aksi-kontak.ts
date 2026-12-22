"use server";
import { data } from "@/lib/data";
import { KATEGORI_PERTAMINA } from "@/lib/jenis-usaha";
import { getActor } from "@/lib/auth";

export type NilaiKontak = { hp: string; lahanId: string; kategori: string; pesan: string; setuju: boolean };
/** `nilai` dikembalikan saat gagal supaya isian tidak kosong lagi setelah formulir dikirim. */
export type HasilKontak = { galat: string | null; terkirim: boolean; nilai?: NilaiKontak };

/**
 * Formulir "Kontak SPBU" setelah login. Di situs asli pesan ini diteruskan ke SPBU; replika hanya memeriksa
 * isiannya. Tidak ada yang dikirim atau disimpan.
 */
export async function kirimKontak(_sebelum: HasilKontak, form: FormData): Promise<HasilKontak> {
  const nilai: NilaiKontak = {
    hp: String(form.get("hp") ?? "").replace(/[\s-]/g, ""), lahanId: String(form.get("lahanId") ?? ""),
    kategori: String(form.get("kategori") ?? ""), pesan: String(form.get("pesan") ?? "").trim(), setuju: form.get("setuju") === "on",
  };
  const gagal = (galat: string): HasilKontak => ({ galat, terkirim: false, nilai });
  if (!(await getActor())) return gagal("Sesi sudah berakhir. Login lagi, lalu kirim ulang.");
  const d = await data();
  const lahan = d.lahanById.get(nilai.lahanId);
  if (!lahan || lahan.spbuId !== String(form.get("spbuId") ?? "")) return gagal("Pilih lahan yang ingin ditanyakan.");
  if (!/^\d{8,13}$/.test(nilai.hp)) return gagal("Isi nomor handphone tanpa awalan 0 atau +62, 8 sampai 13 angka.");
  if (!(KATEGORI_PERTAMINA as readonly string[]).includes(nilai.kategori)) return gagal("Pilih kategori usaha.");
  if (nilai.pesan.length < 10 || nilai.pesan.length > 1000) return gagal("Tulis pesan 10 sampai 1.000 karakter.");
  if (!nilai.setuju) return gagal("Centang persetujuan Syarat dan Ketentuan untuk mengirim.");
  return { galat: null, terkirim: true };
}
