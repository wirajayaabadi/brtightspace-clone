import { NextResponse, type NextRequest } from "next/server";
import { KUKI } from "@/lib/kuki";

/**
 * Pintu depan dashboard: pengunjung tanpa kuki sesi langsung dialihkan ke beranda dengan formulir
 * masuk terbuka, sebelum halaman dirender. Ini hanya pemeriksaan cepat "ada kuki atau tidak".
 * Pemeriksaan sesungguhnya (sesi masih berlaku, akun aktif, peran dan izin cocok) tetap di `requireActor`,
 * `requireWorkspaceActor`, `requireRole` dan policy pada layout, halaman, dan setiap aksi server.
 */
export function proxy(permintaan: NextRequest) {
  if (permintaan.cookies.has(KUKI)) return NextResponse.next();
  const tujuan = new URL("/?masuk=1", permintaan.url);
  // Alamat asal dibawa supaya setelah masuk pengunjung kembali ke halaman yang dimintanya (BR-001).
  if (permintaan.nextUrl.pathname !== "/dashboard") tujuan.searchParams.set("kembali", permintaan.nextUrl.pathname + permintaan.nextUrl.search);
  return NextResponse.redirect(tujuan);
}

export const config = { matcher: ["/dashboard/:path*", "/onboarding"] };
