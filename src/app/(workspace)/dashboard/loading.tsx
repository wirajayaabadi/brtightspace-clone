/** Shown inside the workspace frame while a page reads its data. */
export default function Loading() {
  return (
    <div aria-busy="true" role="status">
      <span className="sr-only">Memuat…</span>
      <div className="mb-6 h-8 w-72 animate-pulse rounded bg-black/10 motion-reduce:animate-none" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-24 animate-pulse rounded-lg bg-black/5 motion-reduce:animate-none" />)}</div>
      <div className="mt-6 h-64 animate-pulse rounded-lg bg-black/5 motion-reduce:animate-none" />
    </div>
  );
}
