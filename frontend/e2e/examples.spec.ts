// Examples and the guide: the task's example list, the first screen's cards, 알아 두실 것 and the
// four folded guides; no source names on screen. The examples come from src/gallery/list.ts, so the
// tests follow the list as it grows. Runs at the port root and under the reverse proxy stand-in; an
// example's image goes through the real upload, and no example calls the model.
import { readFileSync } from "node:fs"
import { expect, test, type Page } from "@playwright/test"
import { CARDS, EXAMPLES, type Example } from "../src/gallery/list"
import { TASKS } from "../src/lib/tasks"

const PHOTO = readFileSync(new URL("./fixtures/photo.png", import.meta.url))
const MCP = "http://127.0.0.1:18390/mcp" // e2e/app_server.py's VISUALGROUNDING_PUBLIC_URL

const go = (page: Page) => page.getByRole("button", { name: "찾기", exact: true })
const list = (page: Page) => page.getByRole("region", { name: "예시" })
const cards = (page: Page) => page.getByRole("group", { name: "처음 예시" })
const result = (page: Page) => page.getByRole("region", { name: "결과" })
const fold = (page: Page, title: string) => page.locator("details").filter({ has: page.locator("summary", { hasText: title }) })
const info = (task: string) => TASKS.find((t) => t.task === task)!
const label = (task: string) => `${info(task).name} (${info(task).english})`
const byId = (id: string) => EXAMPLES.find((e) => e.id === id)!

/** The body the server should get for an example (as the screen builds it). */
function bodyOf(e: Example): Record<string, unknown> {
  const body: Record<string, unknown> = { task: e.task }
  if (e.query && !(e.task === "ocr" && e.ocrMode === "all")) body.query = e.query
  if (e.categories) body.categories = e.categories
  if (e.task === "count") body.mode = e.countMode ?? "box"
  if (e.boxes) body.reference_boxes = e.boxes
  return body
}

/** Counts the ground calls, the only requests that reach the model. */
function groundCalls(page: Page) {
  const calls: unknown[] = []
  page.on("request", (r) => {
    if (r.url().endsWith("/api/v1/ground") && r.method() === "POST") calls.push(JSON.parse(r.postData()!))
  })
  return calls
}

async function pick(page: Page, e: Example) {
  await page.getByLabel(label(e.task)).check({ force: true })
  await list(page).locator(`[data-example="${e.id}"]`).click()
}

/** 찾기, and the body the server took. */
async function find(page: Page) {
  const request = page.waitForRequest((r) => r.url().endsWith("/api/v1/ground") && r.method() === "POST")
  await go(page).click()
  const sent = await request
  expect((await sent.response())!.status()).toBe(200)
  return JSON.parse(sent.postData()!)
}

test.beforeEach(async ({ page }) => {
  await page.goto("./")
})

test("the example list follows the task", async ({ page }) => {
  for (const t of TASKS) {
    await page.getByLabel(label(t.task)).check({ force: true })
    await expect(list(page).getByRole("heading")).toHaveText(`예시 · ${t.name}`)
    const mine = EXAMPLES.filter((e) => e.task === t.task)
    await expect(list(page).locator("[data-example]")).toHaveCount(mine.length)
    if (mine.length === 0) await expect(list(page)).toContainText("이 작업의 예시는 아직 없습니다.")
  }
})

test("an example fills image, task and inputs, and nothing is found until 찾기", async ({ page }) => {
  const calls = groundCalls(page)
  // A result first, on another image.
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "파일 선택" }).click()
  await (await chooser).setFiles({ name: "photo.png", mimeType: "image/png", buffer: PHOTO })
  await page.getByLabel("찾을 대상").fill("사람")
  await find(page)
  await expect(result(page)).toHaveAttribute("data-result-status", "ok")

  const e = EXAMPLES[0]
  await pick(page, e)
  const card = page.getByTestId("image-drop")
  await expect(card).toContainText(e.file)
  await expect(card).toContainText(`${e.width}×${e.height}`)
  await expect(page.getByLabel(label(e.task))).toBeChecked()
  await expect(result(page)).not.toHaveAttribute("data-result-status")
  await expect(result(page).locator("img").first()).toBeVisible()
  expect(calls).toHaveLength(1)

  expect(await find(page)).toEqual({ image_id: expect.stringMatching(/^img_/), ...bodyOf(e) })
  await expect(result(page)).toHaveAttribute("data-result-status", "ok")
})

test("every example passes the server's field checks", async ({ page }) => {
  for (const e of EXAMPLES) {
    await pick(page, e)
    await expect(page.getByTestId("image-drop")).toContainText("1시간 뒤 서버에서 삭제됩니다")
    await expect(result(page)).not.toHaveAttribute("data-result-status")
    expect(await find(page), e.id).toEqual({ image_id: expect.stringMatching(/^img_/), ...bodyOf(e) })
    await expect(result(page)).toHaveAttribute("data-result-status", /.+/)
  }
})

test("the cards on the first screen fill like the list", async ({ page }) => {
  const calls = groundCalls(page)
  await expect(cards(page).getByRole("button")).toHaveCount(CARDS.length)
  for (const [i, c] of CARDS.entries())
    await expect(cards(page).getByRole("button").nth(i)).toContainText(`${c.field} · ${info(byId(c.id).task).name}`)
  const e = byId(CARDS[0].id)
  await cards(page).getByRole("button").first().click()
  await expect(page.getByTestId("image-drop")).toContainText(e.file)
  await expect(page.getByTestId("image-drop")).toContainText(`${e.width}×${e.height}`)
  await expect(page.getByLabel(label(e.task))).toBeChecked()
  if (e.query) await expect(page.getByLabel("찾을 대상")).toHaveValue(e.query)
  await expect(cards(page)).toHaveCount(0) // the image takes the panel
  await expect(list(page).getByRole("heading")).toHaveText(`예시 · ${info(e.task).name}`)
  expect(calls).toHaveLength(0)
})

test("알아 두실 것 is open at first and folds", async ({ page }) => {
  const box = fold(page, "알아 두실 것")
  await expect(box).toHaveAttribute("open", "")
  await expect(box.getByRole("listitem")).toHaveCount(3)
  await expect(box).toContainText("1시간 뒤 서버에서 삭제됩니다")
  await expect(box.getByRole("link")).toHaveCount(0)
  await box.locator("summary").click()
  await expect(box).not.toHaveAttribute("open")
  await box.locator("summary").click()
  await expect(box).toHaveAttribute("open", "")
})

test("the four folded guides open and close", async ({ page }) => {
  const guide = page.getByRole("region", { name: "안내" })
  const shown: [string, string][] = [
    ["작업별 설명", "개수를 따로 크게 보여 주지는 않습니다"],
    ["처리 시간", "약 12초"],
    ["한계", "기준으로 그린 대상도 결과에 들어갑니다"],
    ["Claude Code에서 쓰기", `claude mcp add --transport http --scope user visualgrounding ${MCP}`],
  ]
  await expect(guide.locator("summary")).toHaveText(shown.map(([t]) => new RegExp(`${t}$`)))
  for (const [title, text] of shown) {
    const box = fold(page, title)
    await expect(box).not.toHaveAttribute("open")
    await expect(box.getByText(text)).toBeHidden()
    await box.locator("summary").click()
    await expect(box.getByText(text)).toBeVisible()
    await box.locator("summary").click()
    await expect(box).not.toHaveAttribute("open")
  }
  const claude = fold(page, "Claude Code에서 쓰기")
  await claude.locator("summary").click()
  await expect(guide.getByText(MCP, { exact: true })).toBeVisible()
  await expect(claude).toContainText("curl -F file=@<경로> http://127.0.0.1:18390/api/v1/images")
  await expect(claude).toContainText("박스·점 결과 그림은 Claude Code 화면에서 보는 미리보기입니다.")
  await expect(claude.getByRole("link")).toHaveCount(0)
  await fold(page, "한계").locator("summary").click()
  await expect(fold(page, "한계").getByRole("listitem")).toHaveCount(10)
})

test("no source names on screen, and the time note names the GPU", async ({ page }) => {
  await expect(page.locator("summary", { hasText: "데이터 출처" })).toHaveCount(0)
  for (const t of TASKS) {
    await page.getByLabel(label(t.task)).check({ force: true })
    for (const name of ["T-LESS", "Wikimedia", "CC0", "Public domain"])
      await expect(list(page).getByText(name), `${t.task} ${name}`).toHaveCount(0)
  }
  const times = fold(page, "처리 시간")
  await times.locator("summary").click()
  await expect(times).toContainText(
    "2026년 12월에 RTX 3090 한 장에서, 지금과 다른 예시 이미지로 3번씩 돌려 잰 모델 처리 시간입니다. 이미지와 찾은 수에 따라 달라지고, 다른 요청이 있으면 기다린 시간이 더해집니다.",
  )
  await expect(times.locator("tr")).toHaveCount(9)
  await expect(page.getByText("예시는 기능 소개용이며 정확도 측정 결과가 아닙니다.")).toBeVisible()
})
