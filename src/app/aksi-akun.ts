"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { bolehCoba, buatAkun, buatSesi, catatGagal, gantiSandi, hapusCatatan, hapusSesi, LAMA_SESI_JAM, peranSah, periksaMasuk, ubahAktif } from "@/lib/akun";
import { data } from "@/lib/data";
import { rapikanEmail } from "@/lib/sandi";
import { KUKI, wajibAdmin } from "@/lib/sesi";

/** `email` dikembalikan saat gagal supaya isian email tidak kosong lagi; password tidak pernah dikembalikan. */
export type HasilMasuk = { galat: string | null; email?: string };

/** Masuk dengan akun replika. Pesan gagalnya sengaja sama untuk email dan password yang salah. */
export async function masuk(_sebelum: HasilMasuk, form: FormData): Promise<HasilMasuk> {
  const email = rapikanEmail(String(form.get("email") ?? ""));
  const sandi = String(form.get("password") ?? "");
  if (!email || !sandi) return { galat: "Isi email dan password.", email };
  if (!bolehCoba(email)) return { galat: "Terlalu banyak percobaan. Coba lagi lima menit lagi.", email };
  const akun = periksaMasuk(email, sandi);
  if (!akun) {
    catatGagal(email);
    return { galat: "Email atau password tidak cocok.", email };
  }
  hapusCatatan(email);
  (await cookies()).set(KUKI, buatSesi(akun.id), {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: LAMA_SESI_JAM * 3600,
  });
  redirect("/dashboard");
}

export async function keluar() {
  const kuki = await cookies();
  hapusSesi(kuki.get(KUKI)?.value);
  kuki.delete(KUKI);
  redirect("/");
}

export type HasilAkun = { galat: string | null; sandi: string | null; email: string | null };

/** Admin membuat akun. Password dikembalikan sekali untuk ditampilkan, lalu tidak bisa dilihat lagi. */
export async function tambahAkun(_sebelum: HasilAkun, form: FormData): Promise<HasilAkun> {
  await wajibAdmin();
  const teks = (n: string) => String(form.get(n) ?? "").trim();
  const peran = peranSah(teks("peran")) ?? "tenant";
  // Nomor SPBU dicocokkan dengan data replika; titik dan spasi diabaikan ("31.137.01" = "3113701").
  const nomor = teks("nomorSpbu").replace(/[^0-9]/g, "");
  const spbuId = peran === "spbu" && nomor ? data().spbu.find((s) => s.nomor === nomor)?.id : undefined;
  if (peran === "spbu" && !spbuId) return { galat: nomor ? `SPBU nomor ${nomor} tidak ada di replika.` : "Isi nomor SPBU untuk akun pengelola SPBU.", sandi: null, email: null };
  const hasil = buatAkun(teks("nama"), teks("email"), peran, { spbuId });
  if ("galat" in hasil) return { galat: hasil.galat, sandi: null, email: null };
  revalidatePath("/dashboard/admin");
  return { galat: null, sandi: hasil.sandi, email: hasil.akun.email };
}

export async function gantiSandiAkun(_sebelum: HasilAkun, form: FormData): Promise<HasilAkun> {
  await wajibAdmin();
  const hasil = gantiSandi(String(form.get("id") ?? ""));
  if (!hasil) return { galat: "Akun tidak ditemukan.", sandi: null, email: null };
  revalidatePath("/dashboard/admin");
  return { galat: null, sandi: hasil.sandi, email: hasil.akun.email };
}

export async function ubahAktifAkun(form: FormData) {
  const admin = await wajibAdmin();
  const id = String(form.get("id") ?? "");
  const aktif = form.get("aktif") === "1";
  if (id === admin.id && !aktif) return; // admin tidak menonaktifkan dirinya sendiri
  ubahAktif(id, aktif);
  revalidatePath("/dashboard/admin");
}
