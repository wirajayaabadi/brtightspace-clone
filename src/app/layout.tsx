import type { Metadata } from "next";
import { Exo } from "next/font/google";
import { Suspense } from "react";
import "bootstrap-icons/font/bootstrap-icons.min.css";
import "./globals.css";
import ModalLogin from "@/components/ModalLogin";
import WithI18n from "@/components/WithI18n";
import { getActor } from "@/lib/auth";

const exo = Exo({ subsets: ["latin"], variable: "--font-exo", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Replika Brightspace (prototipe)", template: "%s · Replika Brightspace" },
  description: "Replika lokal Pertamina Brightspace untuk prototipe ALP. Bukan situs resmi.",
  robots: { index: false, follow: false },
  icons: { icon: "/assets/favicon.ico" },
};

/** Modal login perlu tahu siapa yang sedang masuk; sesi dibaca dari kuki, jadi dirender di dalam Suspense. */
async function ModalLoginSesi() {
  const actor = await getActor();
  return <WithI18n><ModalLogin akun={actor ? { nama: actor.name } : null} /></WithI18n>;
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={exo.variable}>
      <body>
        <a href="#isi" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[1100] focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:shadow-lg">Lewati ke isi</a>
        {children}
        <Suspense fallback={null}>
          <ModalLoginSesi />
        </Suspense>
        <div className="fixed right-3 bottom-3 z-[1080] max-w-[calc(100vw-24px)] rounded-full bg-malam/90 px-3.5 py-1.5 text-xs leading-[1.4] text-white shadow-[0_4px_16px_rgb(0_0_0/0.25)] print:hidden" role="note">
          <b className="font-bold text-[#ffd166]">Replika prototipe.</b> Bukan situs resmi Pertamina Brightspace. Data per 14 Nov 2026.
        </div>
      </body>
    </html>
  );
}
