// Reverse proxy prefix (X-Forwarded-Prefix). The app writes the prefix into index.html; every
// address the screen builds for our own server goes through withPrefix.

/** Normalise a prefix to "" or "/a/b" (leading slash, no trailing slash). */
export function normPrefix(raw: unknown): string {
  const parts = String(raw ?? "")
    .split("/")
    .filter((p) => p !== "")
  return parts.length ? "/" + parts.join("/") : ""
}

/**
 * Put the prefix in front of an absolute path inside our app ("/api/v1/ground", or a file
 * link the API returned). Relative paths, full URLs and protocol-relative URLs pass unchanged.
 */
export function withPrefix(path: string, prefix: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) return path
  return normPrefix(prefix) + path
}
