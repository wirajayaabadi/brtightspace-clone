import { NextResponse, type NextRequest } from "next/server";
import { KUKI } from "@/lib/kuki";

/**
 * Pintu depan dashboard: pengunjung tanpa kuki sesi langsung dialihkan ke beranda dengan formulir
 * masuk terbuka, sebelum halaman dirender. Ini hanya pemeriksaan cepat "ada kuki atau tidak".
 * Pemeriksaan sesungguhnya (sesi masih berlaku, akun aktif, peran cocok) tetap di `wajibMasuk`,
 * `wajibPeran`, dan `wajibAdmin` pada layout, halaman, dan setiap aksi server.
 */
export function proxy(permintaan: NextRequest) {
  if (permintaan.cookies.has(KUKI)) return NextResponse.next();
  return NextResponse.redirect(new URL("/?masuk=1", permintaan.url));
}

export const config = { matcher: "/dashboard/:path*" };
