import { bestUse } from "@/lib/bestuse";
import { data } from "@/lib/data";
import { tulisGap, type BarisBestUse } from "@/lib/jenis-usaha";
import { getActor } from "@/lib/auth";
import { KartuBerkepala } from "./Detail";
import TabBestUse, { type BarisTampil } from "./TabBestUse";

/** Akun yang belum menjadi tenant hanya menerima sejumlah baris teratas ini per tab; peramban menampilkan tiga di antaranya. */
const BARIS_PRATINJAU = 10;

/**
 * Kartu "Best Use Recommendation" di halaman detail SPBU. Seperti di Brightspace asli, hanya tampil setelah login.
 * Akun yang belum menjadi tenant (peran `spbu`) mendapat pratinjau; tenant dan admin melihat semua baris
 * (tampilan tenant di situs asli belum pernah terlihat, jadi tabel lengkap ini rancangan replika).
 * Membaca sesi, jadi pemanggil membungkusnya dengan <Suspense>.
 */
export default async function BestUse({ spbuId, kelas }: { spbuId: string; kelas?: string }) {
  const akun = await getActor();
  if (!akun) return null;
  const b = bestUse(await data(), spbuId);
  // Existing behavior kept: the dealer sees the preview, other roles see the full list.
  const penuh = akun.role !== "dealer";
  const tampil = (baris: BarisBestUse[]): BarisTampil[] =>
    baris.slice(0, penuh ? undefined : BARIS_PRATINJAU).map((x) => ({
      id: x.id, kategori: x.kategori, sub: x.sub, aktual: x.aktual, harapan: Math.round(x.harapan), gap: tulisGap(x.gap), kurang: x.gap < 0,
    }));
  return (
    <KartuBerkepala judul="Best Use Recommendation" kelas={kelas}>
      {b ? (
        <TabBestUse baris={{ merah: tampil(b.merah), biru: tampil(b.biru) }} pratinjau={!penuh} />
      ) : (
        <p className="p-6 text-abu">Ruang tersewa di sekitar SPBU ini terlalu sedikit untuk dibandingkan.</p>
      )}
      <p className="px-4 py-3 text-xs text-abu sm:px-6">
        {b && <>Dihitung dari {b.ruang.toLocaleString("id-ID")} ruang tersewa di {b.spbu} SPBU terdekat (radius {b.radiusKm < 10 ? b.radiusKm.toFixed(1).replace(".", ",") : Math.round(b.radiusKm)} km), dibanding bauran seluruh Indonesia. </>}
        Replika: jenis usaha ditebak dari nama outlet, jadi angkanya tidak sama dengan Brightspace asli.
      </p>
    </KartuBerkepala>
  );
}
