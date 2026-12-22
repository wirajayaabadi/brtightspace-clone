import { Suspense, type ReactNode } from "react";
import Memuat from "@/components/Memuat";
import WithI18n from "@/components/WithI18n";

/** Frame for the public account pages (register, activate, recover). The content reads the language cookie, hence the boundary. */
export default function AuthShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="wadah mb-16 pt-28">
      <div className={wide ? "mx-auto max-w-3xl" : "mx-auto max-w-xl"}>
        <Suspense fallback={<Memuat tinggi={360} />}>
          <WithI18n>{children}</WithI18n>
        </Suspense>
      </div>
    </div>
  );
}
