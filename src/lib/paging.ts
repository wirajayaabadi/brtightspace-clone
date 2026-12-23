/** Rows shown per page of a workspace list. Chosen in M6.5: a list of 500 contracts weighed 4 MB on one page. */
export const PAGE_SIZE = 50;

export type Page<T> = { page: number; pages: number; pageSize: number; total: number; rows: T[] };

/**
 * One page of a list that is already in memory. `raw` is the page number from the address; a
 * missing or unusable number means the first page (or the last, for lists read oldest first), and
 * a number past the end means the last page.
 */
export function pageOf<T>(items: readonly T[], raw: string | undefined, start: "first" | "last" = "first", pageSize = PAGE_SIZE): Page<T> {
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const asked = Number(raw);
  const page = raw !== undefined && raw !== "" && Number.isInteger(asked) && asked >= 1 ? Math.min(asked, pages) : start === "last" ? pages : 1;
  return { page, pages, pageSize, total: items.length, rows: items.slice((page - 1) * pageSize, page * pageSize) };
}

/** The address of another page of one list: every other parameter of the current address is kept. */
export function pageHref(path: string, current: Record<string, string | string[] | undefined>, name: string, anchor?: string): (page: number) => string {
  return (page) => {
    const q = new URLSearchParams();
    for (const [key, value] of Object.entries(current)) {
      const v = Array.isArray(value) ? value[0] : value;
      if (v !== undefined && v !== "" && key !== name) q.set(key, v);
    }
    if (page > 1) q.set(name, String(page));
    const query = q.toString();
    return `${path}${query ? `?${query}` : ""}${anchor ? `#${anchor}` : ""}`;
  };
}
