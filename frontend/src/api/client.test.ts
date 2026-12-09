import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiError, CONNECT_FAILED, errorFrom, getHealth, ground, uploadImage } from "./client"

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })

afterEach(() => vi.unstubAllGlobals())

describe("errorFrom", () => {
  it("keeps an unknown code and its message", async () => {
    const e = await errorFrom(json(418, { code: "SOMETHING_NEW", message: "새 오류입니다." }))
    expect(e).toBeInstanceOf(ApiError)
    expect([e.status, e.code, e.message]).toEqual([418, "SOMETHING_NEW", "새 오류입니다."])
  })

  it("ignores fields it does not know", async () => {
    const e = await errorFrom(json(429, { code: "BUSY", message: "기다리는 요청이 많습니다.", extra: [1] }))
    expect([e.code, e.message]).toEqual(["BUSY", "기다리는 요청이 많습니다."])
  })

  it("says the server could not be reached when the body is not an API error", async () => {
    const e = await errorFrom(new Response("<html>502 Bad Gateway</html>", { status: 502 }))
    expect([e.status, e.code, e.message]).toEqual([502, "", CONNECT_FAILED])
  })
})

describe("getHealth", () => {
  it("reads the body of 200 and 503 and ignores unknown fields", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(503, { status: "degraded", model: "loading", gpu: "x" })))
    expect((await getHealth()).model).toBe("loading")
    vi.stubGlobal("fetch", vi.fn(async () => json(200, { status: "ok", model: "loaded", queue_length: 2 })))
    expect(await getHealth()).toMatchObject({ model: "loaded", queue_length: 2 })
  })

  it("asks for /health under the prefix-less root in tests", async () => {
    const fetch = vi.fn(async () => json(200, { status: "ok", model: "loaded" }))
    vi.stubGlobal("fetch", fetch)
    await getHealth()
    expect(fetch).toHaveBeenCalledWith("/health", { cache: "no-store" })
  })

  it("fails on no connection or a body that is not Health", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("failed"))))
    await expect(getHealth()).rejects.toMatchObject({ status: 0, message: CONNECT_FAILED })
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html></html>", { status: 503 })))
    await expect(getHealth()).rejects.toMatchObject({ status: 503, message: CONNECT_FAILED })
  })
})

describe("uploadImage and ground", () => {
  it("post to the API and turn error bodies into ApiError", async () => {
    const fetch = vi.fn(async () => json(201, { image_id: "img_1", width: 2, height: 1, expires_at: "x" }))
    vi.stubGlobal("fetch", fetch)
    expect((await uploadImage(new Blob(["x"]), "a.png")).image_id).toBe("img_1")
    expect(fetch.mock.calls[0]).toMatchObject(["/api/v1/images", { method: "POST" }])

    vi.stubGlobal("fetch", vi.fn(async () => json(429, { code: "BUSY", message: "많습니다." })))
    await expect(ground({ task: "caption", image_id: "img_1" })).rejects.toMatchObject({ status: 429, code: "BUSY" })
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("failed"))))
    await expect(ground({ task: "caption", image_id: "img_1" })).rejects.toMatchObject({ status: 0 })
  })
})
