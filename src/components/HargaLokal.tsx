import { Suspense } from "react";
import { rupiah } from "@/lib/format";
import { getLocale } from "@/lib/i18n";
import { formatCurrency } from "@/shared/i18n/index";

/**
 * Harga yang penyajiannya mengikuti bahasa (CORE-02). Nilainya sama di kedua bahasa; yang berubah
 * hanya penulisan mata uang dan pemisah ribuan. Bahasa Indonesia memakai tampilan Brightspace
 * yang sudah ada. Harga kosong tetap kosong, tidak menjadi nol.
 */
async function Isi({ nilai }: { nilai: number | null | undefined }) {
  const locale = await getLocale();
  return <>{locale === "en" && nilai !== null && nilai !== undefined ? formatCurrency(nilai, locale) : rupiah(nilai)}</>;
}

export default function HargaLokal({ nilai }: { nilai: number | null | undefined }) {
  return <Suspense fallback={rupiah(nilai)}><Isi nilai={nilai} /></Suspense>;
}
