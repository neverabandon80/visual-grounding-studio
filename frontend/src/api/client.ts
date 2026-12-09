// API client. Types come from docs/openapi.yaml (schema.d.ts, `pnpm gen:api`). Fields the
// screen does not know are ignored; an error code it does not know still shows its message.
import { appUrl } from "@/lib/settings"
import type { components } from "./schema"

export type Health = components["schemas"]["Health"]
export type ImageInfo = components["schemas"]["ImageInfo"]
export type GroundResult = components["schemas"]["GroundResult"]

export const CONNECT_FAILED = "서버에 연결하지 못했습니다."

/** An API error: the server's code and message, or code "" when no error body came back. */
export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** The error a non-2xx answer carries; any JSON body with a string message is used as it is. */
export async function errorFrom(response: Response): Promise<ApiError> {
  try {
    const body = await response.json()
    if (typeof body?.message === "string" && body.message) {
      return new ApiError(response.status, String(body.code ?? ""), body.message)
    }
  } catch {
    // not JSON: a reverse proxy's own page
  }
  return new ApiError(response.status, "", CONNECT_FAILED)
}

/** GET /health. 503 also carries a Health body (model not loaded), so both are read. */
export async function getHealth(): Promise<Health> {
  let response: Response
  try {
    response = await fetch(appUrl("/health"), { cache: "no-store" })
  } catch {
    throw new ApiError(0, "", CONNECT_FAILED)
  }
  if (response.ok || response.status === 503) {
    try {
      const body = await response.json()
      if (typeof body?.model === "string") return body as Health
    } catch {
      // fall through
    }
    throw new ApiError(response.status, "", CONNECT_FAILED)
  }
  throw await errorFrom(response)
}

/** A request to our server; a failed connection becomes an ApiError like any other. */
async function send(path: string, init: RequestInit): Promise<Response> {
  let response: Response
  try {
    response = await fetch(appUrl(path), { cache: "no-store", ...init })
  } catch {
    throw new ApiError(0, "", CONNECT_FAILED)
  }
  if (!response.ok) throw await errorFrom(response)
  return response
}

/** POST /api/v1/images. */
export async function uploadImage(file: Blob, name = "image"): Promise<ImageInfo> {
  const form = new FormData()
  form.append("file", file, name)
  return (await send("/api/v1/images", { method: "POST", body: form })).json()
}

/** POST /api/v1/ground. */
export async function ground(body: components["schemas"]["GroundRequest"]): Promise<GroundResult> {
  return (
    await send("/api/v1/ground", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  ).json()
}
