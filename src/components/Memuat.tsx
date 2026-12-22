/** Pengganti sementara selagi isi halaman yang bergantung pada alamat atau sesi sedang disiapkan. */
export default function Memuat({ tinggi = 320 }: { tinggi?: number }) {
  return (
    <div className="flex items-center justify-center text-sm text-abu" style={{ minHeight: tinggi }} role="status">
      <span className="mr-2 inline-block size-4 animate-spin rounded-full border-2 border-garis border-t-biru" aria-hidden="true" />
      Memuat…
    </div>
  );
}
