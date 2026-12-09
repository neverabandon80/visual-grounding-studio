// The app frame at the port root and under the reverse proxy stand-in.
import { readFileSync } from "node:fs"
import { expect, test } from "@playwright/test"

const PHOTO = readFileSync(new URL("./fixtures/photo.png", import.meta.url))

/** "" at the port root, "/visualgrounding" under the stand-in. */
function prefixOf(baseURL: string | undefined): string {
  return new URL(baseURL!).pathname.replace(/\/$/, "")
}

test("the screen opens, every request stays under the prefix, the badge reads /health", async ({
  page,
  baseURL,
}) => {
  const prefix = prefixOf(baseURL)
  const origin = new URL(baseURL!).origin
  const requested: string[] = []
  page.on("request", (r) => requested.push(r.url()))

  const index = await page.goto("./")
  expect(index!.headers()["cache-control"]).toBe("no-cache")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("문장으로 이미지 속 대상 찾기 · 오려 내기")
  await expect(page.getByRole("status")).toHaveText("모델 준비됨 · 대기 0건")
  await page.evaluate(() => document.fonts.ready)

  expect(requested).toContain(`${origin}${prefix}/health`)
  for (const url of requested) {
    expect(new URL(url).origin).toBe(origin)
    expect(new URL(url).pathname.startsWith(`${prefix}/`)).toBe(true)
  }
})

test("only IBM Plex fonts are used", async ({ page }) => {
  await page.goto("./")
  await page.evaluate(() => document.fonts.ready)
  const loaded = await page.evaluate(() =>
    [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, "")),
  )
  expect(loaded).toContain("IBM Plex Sans KR")
  expect(loaded.some((f) => /geist/i.test(f))).toBe(false)
  const body = await page.evaluate(() => getComputedStyle(document.body).fontFamily)
  expect(body).toContain("IBM Plex Sans KR")
})

test("API and file links work under the same prefix", async ({ request, baseURL }) => {
  const prefix = prefixOf(baseURL)
  const origin = new URL(baseURL!).origin

  const upload = await request.post("api/v1/images", {
    multipart: { file: { name: "photo.png", mimeType: "image/png", buffer: PHOTO } },
  })
  expect(upload.status()).toBe(201)
  const { image_id } = await upload.json()

  const ground = await request.post("api/v1/ground", { data: { task: "matte", image_id, query: "사람" } })
  expect(ground.status()).toBe(200)
  const result = await ground.json()
  const links: string[] = [result.files.cutout_url, result.files.alpha_url, ...result.items[0].mask_urls]
  for (const link of links) {
    expect(link.startsWith("/api/v1/files/")).toBe(true)
    // withPrefix(link, prefix), as the screen builds it
    const file = await request.get(`${origin}${prefix}${link}`)
    expect(file.status()).toBe(200)
    expect(file.headers()["content-type"]).toBe("image/png")
  }
})

test("the stand-in redirects the bare prefix and refuses paths outside it", async ({ request, baseURL }) => {
  test.skip(prefixOf(baseURL) === "", "stand-in only")
  const origin = new URL(baseURL!).origin
  const bare = await request.get(`${origin}/visualgrounding`, { maxRedirects: 0 })
  expect(bare.status()).toBe(301)
  expect(bare.headers()["location"]).toBe("/visualgrounding/")
  expect((await request.get(`${origin}/health`)).status()).toBe(404)
})
