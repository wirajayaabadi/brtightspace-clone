/** Pure module, so the rule is unit tested without the framework. */

/** Only same-site paths are accepted as a return address after sign-in (BR-001). */
export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 600) return null;
  if (!value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u001f]/.test(value)) return null;
  try {
    const url = new URL(value, "http://local.invalid");
    if (url.origin !== "http://local.invalid") return null;
    url.searchParams.delete("masuk");
    url.searchParams.delete("kembali");
    return url.pathname + (url.searchParams.size ? `?${url.searchParams}` : "");
  } catch {
    return null;
  }
}
