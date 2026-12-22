"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Peran } from "@/lib/akun";
import { cx } from "@/lib/gaya";
import Ikon from "./Ikon";

/** Menu dashboard menurut peran. Fitur baru cukup ditambahkan sebagai butir di daftar ini. */
export default function MenuDasbor({ peran }: { peran: Peran }) {
  const jalur = usePathname();
  const menu = [
    { href: "/dashboard", nama: "Ringkasan", ikon: "house", persis: true },
    ...(peran === "admin" ? [{ href: "/dashboard/admin", nama: "Kelola akun", ikon: "shield-lock", persis: false }] : []),
  ];
  return (
    <nav aria-label="Menu dashboard">
      <ul>
        {menu.map((m) => {
          const aktif = m.persis ? jalur === m.href : jalur.startsWith(m.href);
          return (
            <li key={m.href} className="mb-1">
              <Link href={m.href} aria-current={aktif ? "page" : undefined}
                className={cx("block rounded-lg px-4 py-2 font-medium", aktif ? "bg-biru text-white" : "text-malam hover:bg-[#e9edf3]")}>
                <Ikon nama={m.ikon} className="mr-2" />{m.nama}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
