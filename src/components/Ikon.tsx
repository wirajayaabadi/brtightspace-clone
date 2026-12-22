/** Ikon Bootstrap Icons (font yang sama dengan situs asli). Selalu hiasan: beri teks atau aria-label pada induknya. */
export default function Ikon({ nama, className }: { nama: string; className?: string }) {
  return <i className={`bi bi-${nama}${className ? ` ${className}` : ""}`} aria-hidden="true" />;
}
