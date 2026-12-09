// Settings the app writes into index.html (#vg-config) before the first request.
import { normPrefix, withPrefix } from "./prefix"

export interface ScreenSettings {
  prefix: string
  /** VISUALGROUNDING_PUBLIC_URL (the app port itself, not a proxy): the MCP address in the guide. */
  publicUrl: string
}

/** Parse the JSON the app put into index.html; the placeholder or bad JSON gives the defaults. */
export function parseSettings(text: string | null | undefined): ScreenSettings {
  try {
    const raw = JSON.parse(text ?? "")
    const url = typeof raw?.public_url === "string" && /^https?:\/\//.test(raw.public_url) ? raw.public_url : ""
    return { prefix: normPrefix(raw?.prefix), publicUrl: url.replace(/\/+$/, "") }
  } catch {
    return { prefix: "", publicUrl: "" }
  }
}

/** Settings of this page, read once. */
export const settings: ScreenSettings = parseSettings(
  typeof document === "undefined" ? null : document.getElementById("vg-config")?.textContent,
)

/** Address of our own server path under the reverse proxy prefix. */
export function appUrl(path: string): string {
  return withPrefix(path, settings.prefix)
}
