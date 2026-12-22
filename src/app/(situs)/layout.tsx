import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";

/** Kerangka halaman situs: navbar, isi, footer. Halaman layar penuh (peta) berada di luar grup rute ini. */
export default function KerangkaSitus({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Navbar />
      <main id="isi">{children}</main>
      <Footer />
    </>
  );
}
