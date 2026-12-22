import "server-only";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { KUKI } from "./kuki";
import { akunDariToken, pastikanAdmin, type AkunPublik, type Peran } from "./akun";

export { KUKI };

/**
 * Akun yang sedang masuk, atau null.
 * Membaca kuki, jadi komponen pemanggilnya harus berada di dalam <Suspense> (Cache Components).
 * `io()` menahan pemeriksaan sesi (jam dan berkas) sampai permintaan sungguhan: dengan Partial
 * Prefetching, `cookies()` sudah bisa selesai saat prarender untuk prefetch.
 */
export async function akunSaatIni(): Promise<AkunPublik | null> {
  const token = (await cookies()).get(KUKI)?.value;
  await io();
  pastikanAdmin();
  return akunDariToken(token);
}

/** Untuk halaman dan aksi yang butuh login: mengarahkan ke beranda dengan formulir masuk terbuka. */
export async function wajibMasuk(): Promise<AkunPublik> {
  const akun = await akunSaatIni();
  if (!akun) redirect("/?masuk=1");
  return akun;
}

/** Untuk halaman dan aksi satu peran. Akun berperan lain dialihkan ke dashboard-nya sendiri. */
export async function wajibPeran(peran: Peran): Promise<AkunPublik> {
  const akun = await wajibMasuk();
  if (akun.peran !== peran) redirect("/dashboard");
  return akun;
}

export const wajibAdmin = (): Promise<AkunPublik> => wajibPeran("admin");
