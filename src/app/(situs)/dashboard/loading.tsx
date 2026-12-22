import Memuat from "@/components/Memuat";

/**
 * Tampilan sementara isi dashboard. Setiap halaman dashboard memeriksa sesi lebih dulu, jadi isinya
 * selalu menunggu permintaan; berkas ini membungkusnya dengan Suspense supaya pindah antarhalaman
 * dashboard tetap langsung terasa.
 */
export default function MemuatDasbor() {
  return <Memuat tinggi={320} />;
}
