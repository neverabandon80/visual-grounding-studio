// The result panel: every task's result from the fake model server
// (e2e/app_server.py), the overlay staying on the image, the result PNG in original pixels,
// 크게 보기, and the not-ok statuses. At the port root and under the reverse proxy stand-in.
import { readFileSync } from "node:fs"
import { expect, test, type Locator, type Page } from "@playwright/test"

const PHOTO = readFileSync(new URL("./fixtures/photo.png", import.meta.url)) // 200×100
// Stored 1600×1200 with EXIF orientation 6: upright 1200×1600.
const ROTATED = readFileSync(new URL("./fixtures/rotated.jpg", import.meta.url))

const go = (page: Page) => page.getByRole("button", { name: "찾기", exact: true })
const panel = (page: Page) => page.getByRole("region", { name: "결과" })
const rows = (page: Page) => panel(page).getByTestId("result-row")
const shapes = (page: Page) => panel(page).getByTestId("shape")
const stat = (page: Page, name: string) => panel(page).getByTestId(`stat-${name}`)
// render.py's first two item colours
const RED = "rgb(230, 25, 75)"
const GREEN = "rgb(60, 180, 75)"

async function upload(page: Page, name = "photo.png", buffer = PHOTO, mimeType = "image/png") {
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: /^(파일 선택|바꾸기)$/ }).click()
  await (await chooser).setFiles({ name, mimeType, buffer })
  await expect(page.getByText(name)).toBeVisible()
}

const pick = (page: Page, task: string) => page.getByLabel(task).check({ force: true })

async function find(page: Page, status = "ok") {
  await go(page).click()
  await expect(panel(page)).toHaveAttribute("data-result-status", status)
}

/** Drag on a layer between two fractions of its size. */
async function drag(page: Page, layer: Locator, from: [number, number], to: [number, number]) {
  const r = (await layer.boundingBox())!
  await page.mouse.move(r.x + from[0] * r.width, r.y + from[1] * r.height)
  await page.mouse.down()
  await page.mouse.move(r.x + to[0] * r.width, r.y + to[1] * r.height, { steps: 4 })
  await page.mouse.up()
}

/** Change the next /ground answer before the screen reads it. */
async function answer(page: Page, change: (result: Record<string, unknown>) => void) {
  await page.route("**/api/v1/ground", async (route) => {
    const response = await route.fetch()
    const result = await response.json()
    change(result)
    await route.fulfill({ response, json: result })
  })
}

test.beforeEach(async ({ page }) => {
  await page.goto("./")
})

test.describe("each task's result", () => {
  test.beforeEach(async ({ page }) => {
    await upload(page)
  })

  test("refer: one box, the tiles and the coordinate basis", async ({ page }) => {
    await page.getByLabel("찾을 대상").fill("소년")
    await find(page)
    await expect(stat(page, "작업")).toContainText("대상 찾기")
    await expect(stat(page, "찾은 개수")).toContainText("1")
    await expect(stat(page, "처리 시간")).toContainText("1.8초")
    await expect(stat(page, "처리 시간")).not.toContainText("대기")
    await expect(panel(page).getByRole("heading", { name: /찾은 위치/ })).toContainText("원본 픽셀 [x1, y1, x2, y2]")
    await expect(rows(page)).toHaveCount(1)
    await expect(rows(page).first()).toContainText("[20, 20, 100, 60]")
    await expect(shapes(page)).toHaveCount(1)
    await expect(panel(page).getByRole("button", { name: /내려받기/ })).toHaveText(["결과 PNG 내려받기", "JSON 내려받기"])
  })

  test("detect: a group per category", async ({ page }) => {
    await pick(page, "여러 물체 (Detection)")
    await page.getByLabel("찾을 범주").fill("사람, 자동차,")
    await find(page)
    await expect(rows(page)).toHaveCount(2)
    await expect(panel(page).getByRole("list", { name: "결과 목록" })).toContainText("사람")
    await expect(panel(page).getByRole("list", { name: "결과 목록" })).toContainText("자동차")
  })

  test("point: points and their basis", async ({ page }) => {
    await pick(page, "점 (Pointing)")
    await page.getByLabel("찾을 범주").fill("개,")
    await find(page)
    await expect(panel(page).locator("circle[data-testid=shape]")).toHaveCount(1)
    await expect(panel(page).getByRole("heading", { name: /찾은 위치/ })).toContainText("원본 픽셀 [x, y]")
  })

  test("count: the number large", async ({ page }) => {
    await pick(page, "개수 (Counting)")
    await page.getByLabel("개수를 셀 대상").fill("흰색 체스 말")
    await find(page)
    await expect(panel(page).getByTestId("count-big")).toHaveText(/흰색 체스 말\s*3\s*개/)
    await expect(stat(page, "찾은 개수")).toContainText("3")
    await expect(rows(page)).toHaveCount(3)
  })

  test("ocr: the text read", async ({ page }) => {
    await pick(page, "글자 (OCR)")
    await find(page)
    const list = panel(page).getByRole("list", { name: "결과 목록" })
    await expect(list).toContainText("COFFEE")
    await expect(list).toContainText("OPEN")
  })

  test("similar: reference boxes dashed, results solid", async ({ page }) => {
    await pick(page, "비슷한 것 (Similar)")
    await drag(page, page.getByTestId("box-layer"), [0.05, 0.05], [0.3, 0.4])
    await find(page)
    await expect(rows(page)).toHaveCount(2)
    await expect(panel(page).getByText("점선은 기준 박스, 실선은 찾은 것입니다.")).toBeVisible()
    await expect(page.getByTestId("box-layer").getByText("기준 1")).toBeVisible()
  })

  test("caption: the sentence and the label list", async ({ page }) => {
    await pick(page, "설명 (Captioning)")
    await find(page)
    await expect(panel(page).getByTestId("caption")).toHaveText("거실에 회색 소파와 키 큰 램프가 있습니다.")
    await expect(panel(page).getByText("번역하지 못해")).toHaveCount(0)
    await expect(rows(page)).toHaveCount(2)
  })

  test("segment: overlay first, then binary and cutout", async ({ page }) => {
    await pick(page, "분할 (Segmentation)")
    await page.getByLabel("찾을 대상").fill("파라솔")
    await find(page)
    await expect(panel(page).getByLabel("겹쳐 보기")).toBeChecked()
    await expect(panel(page).getByTestId("mask")).toHaveCount(1)
    await expect(panel(page).getByTestId("mask")).toHaveCSS("background-color", RED)
    await expect(shapes(page)).toHaveCount(1)
    await panel(page).getByLabel("이진 마스크").check({ force: true })
    await expect(panel(page).getByTestId("result-view")).toHaveAttribute("data-view", "binary")
    await expect(shapes(page)).toHaveCount(0)
    await expect(panel(page).getByRole("button", { name: /내려받기/ })).toHaveText([
      "결과 PNG 내려받기",
      "이진 마스크 PNG 내려받기",
      "오려 낸 PNG 내려받기",
      "JSON 내려받기",
    ])
    await expect(panel(page)).toContainText("1시간 뒤 서버에서 삭제됩니다")
  })

  test("matte: the cutout on a checkerboard first", async ({ page }) => {
    await pick(page, "매팅 (Matting)")
    await page.getByLabel("찾을 대상").fill("사람")
    await find(page)
    const view = panel(page).getByTestId("result-view")
    await expect(view).toHaveAttribute("data-view", "cutout")
    await expect(view).toHaveCSS("background-image", /repeating-conic-gradient/)
    await expect(view.getByRole("img", { name: "오려 낸 이미지" })).toBeVisible()
    await expect(shapes(page)).toHaveCount(0)
    await panel(page).getByLabel("초록 배경").check({ force: true })
    await expect(view).toHaveCSS("background-color", "rgb(0, 177, 64)")
    await panel(page).getByLabel("겹쳐 보기").check({ force: true })
    await expect(shapes(page)).toHaveCount(1)
    await expect(panel(page).getByRole("button", { name: /내려받기/ })).toHaveText([
      "오려 낸 PNG 내려받기",
      "알파 PNG 내려받기",
      "JSON 내려받기",
    ])
  })
})

test("list rows and shapes light each other", async ({ page }) => {
  await upload(page)
  await pick(page, "개수 (Counting)")
  await page.getByLabel("개수를 셀 대상").fill("말")
  await find(page)
  await rows(page).nth(1).hover()
  await expect(shapes(page).and(page.locator("[data-n='2']"))).toHaveAttribute("data-lit", "true")
  await expect(panel(page).getByTestId("shape-number")).toHaveText("2")
  await panel(page).locator("rect[data-n='3']").hover()
  await expect(rows(page).nth(2)).toHaveAttribute("data-lit", "true")
  await expect(rows(page).nth(1)).not.toHaveAttribute("data-lit", "true")
  await panel(page).getByRole("button", { name: "1번 좌표 복사" }).focus()
  await expect(rows(page).first()).toHaveAttribute("data-lit", "true")
})

test.describe("item colours and the list", () => {
  test.beforeEach(async ({ page }) => {
    await upload(page)
  })

  test("two categories get render.py's first two colours, on the image and in the list", async ({ page }) => {
    await pick(page, "여러 물체 (Detection)")
    await page.getByLabel("찾을 범주").fill("사람, 자동차,")
    await find(page)
    await expect(panel(page).locator("rect[data-n='1']")).toHaveAttribute("stroke", RED)
    await expect(panel(page).locator("rect[data-n='2']")).toHaveAttribute("stroke", GREEN)
    // one box per category: each is a single row with its colour and label, no header
    await expect(rows(page)).toHaveCount(2)
    await expect(panel(page).getByTestId("item-header")).toHaveCount(0)
    await expect(rows(page).first()).toContainText("사람")
    await expect(rows(page).first().getByTestId("swatch")).toHaveCSS("background-color", RED)
    await expect(rows(page).nth(1).getByTestId("swatch")).toHaveCSS("background-color", GREEN)
  })

  test("lighting one shape fades the others in their own colour", async ({ page }) => {
    await pick(page, "개수 (Counting)")
    await page.getByLabel("개수를 셀 대상").fill("말")
    await find(page)
    await expect(panel(page).getByTestId("item-header")).toHaveCount(1)
    await expect(panel(page).getByTestId("item-header").getByTestId("swatch")).toHaveCSS("background-color", RED)
    await rows(page).nth(1).hover()
    const rect = (n: number) => panel(page).locator(`rect[data-n='${n}']`)
    await expect(rect(2)).toHaveAttribute("stroke-width", "3")
    await expect(rect(2)).toHaveAttribute("opacity", "1")
    for (const n of [1, 3]) {
      await expect(rect(n)).toHaveAttribute("stroke", RED)
      await expect(rect(n)).toHaveAttribute("stroke-width", "2")
      await expect(rect(n)).toHaveAttribute("opacity", "0.35")
    }
    await expect(panel(page).getByTestId("shape-number")).toHaveCSS("background-color", RED)
  })

  test("a mask that could not be fetched is named", async ({ page }) => {
    await page.route("**/api/v1/files/*_mask_*", (route) =>
      route.fulfill({ status: 404, json: { code: "IMAGE_NOT_FOUND", message: "없음" } }),
    )
    await pick(page, "분할 (Segmentation)")
    await page.getByLabel("찾을 대상").fill("파라솔")
    await find(page)
    await expect(panel(page).getByTestId("mask-notice")).toHaveText(
      "마스크 1개를 받지 못해 화면과 결과 PNG에서 빠졌습니다. 다시 찾기를 눌러 주세요.",
    )
    await expect(panel(page).getByTestId("mask")).toHaveCount(0)
  })

  test("no page footer", async ({ page }) => {
    await expect(page.locator("footer")).toHaveCount(0)
  })
})

test("the overlay and the mask stay on the image when the window changes", async ({ page }) => {
  await upload(page, "rotated.jpg", ROTATED, "image/jpeg")
  await pick(page, "분할 (Segmentation)")
  await page.getByLabel("찾을 대상").fill("사람")
  await find(page)
  const frame = page.getByTestId("image-frame").first()
  for (const size of [
    { width: 1400, height: 900 },
    { width: 900, height: 700 },
    { width: 1280, height: 600 },
  ]) {
    await page.setViewportSize(size)
    const f = (await frame.boundingBox())!
    const b = (await shapes(page).first().boundingBox())!
    // [120, 320, 600, 960] of 1200×1600; the SVG box's bounding box includes half the stroke.
    expect(Math.abs(b.x + 1 - (f.x + 0.1 * f.width))).toBeLessThan(1.5)
    expect(Math.abs(b.y + 1 - (f.y + 0.2 * f.height))).toBeLessThan(1.5)
    expect(Math.abs(b.width - 2 - 0.4 * f.width)).toBeLessThan(1.5)
    expect(Math.abs(b.height - 2 - 0.4 * f.height)).toBeLessThan(1.5)
    const m = (await panel(page).getByTestId("mask").boundingBox())!
    expect([m.x, m.y, m.width, m.height].map(Math.round)).toEqual([f.x, f.y, f.width, f.height].map(Math.round))
  }
})

test("the result PNG is the original size with the box at its original pixels", async ({ page }) => {
  await upload(page, "rotated.jpg", ROTATED, "image/jpeg")
  await page.getByLabel("찾을 대상").fill("사람")
  await find(page)
  const download = page.waitForEvent("download")
  await panel(page).getByRole("button", { name: "결과 PNG 내려받기" }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe("rotated_refer.png")
  const png = readFileSync((await file.path())!).toString("base64")
  const read = await page.evaluate(async (data) => {
    const img = new Image()
    img.src = `data:image/png;base64,${data}`
    await img.decode()
    const c = document.createElement("canvas")
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    const ctx = c.getContext("2d")!
    ctx.drawImage(img, 0, 0)
    const at = (x: number, y: number) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3))
    // box [120, 320, 600, 960]: its outline is inside the box (render.py)
    return { size: [c.width, c.height], left: at(121, 640), right: at(598, 640), top: at(360, 321), bottom: at(360, 958) }
  }, png)
  expect(read.size).toEqual([1200, 1600])
  for (const edge of [read.left, read.right, read.top, read.bottom]) expect(edge).toEqual([230, 25, 75])
  // the screen draws the box in the same colour
  await expect(shapes(page)).toHaveAttribute("stroke", `rgb(${read.left.join(", ")})`)
})

test("the JSON is the answer as it came", async ({ page }) => {
  await upload(page)
  await page.getByLabel("찾을 대상").fill("소년")
  await find(page)
  const download = page.waitForEvent("download")
  await panel(page).getByRole("button", { name: "JSON 내려받기" }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe("photo_refer.json")
  const json = JSON.parse(readFileSync((await file.path())!, "utf8"))
  expect(json).toMatchObject({ task: "refer", status: "ok", items: [{ label: "소년", boxes: [[20, 20, 100, 60]] }] })
})

test("a server file past its hour says so", async ({ page }) => {
  await upload(page)
  await pick(page, "매팅 (Matting)")
  await page.getByLabel("찾을 대상").fill("사람")
  await find(page)
  await page.route("**/api/v1/files/*cutout*", (route) =>
    route.fulfill({ status: 404, json: { code: "IMAGE_NOT_FOUND", message: "없음" } }),
  )
  await panel(page).getByRole("button", { name: "오려 낸 PNG 내려받기" }).click()
  await expect(panel(page).getByRole("alert")).toHaveText("결과 파일 보관 시간(1시간)이 지나 지워졌습니다. 다시 찾기를 눌러 주세요.")
})

test.describe("크게 보기", () => {
  test("opens and closes by keyboard and fills the window, keeping the ratio", async ({ page }) => {
    await upload(page) // 200×100
    const open = page.getByRole("button", { name: "크게 보기" })
    await open.focus()
    await page.keyboard.press("Enter")
    const dialog = page.getByRole("dialog", { name: "크게 보기" })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole("button", { name: "닫기 (Esc)" })).toBeFocused()
    const f = (await dialog.getByTestId("image-frame").boundingBox())!
    const view = page.viewportSize()!
    expect(f.width).toBeGreaterThan(200)
    expect(Math.abs(f.width - 2 * f.height)).toBeLessThanOrEqual(1)
    // the width reaches the window's limit across or (through the ratio) down
    const limit = Math.min(view.width - 64, (view.height - 140) * 2)
    expect(Math.abs(f.width - limit)).toBeLessThanOrEqual(2)
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(open).toBeFocused()
  })

  test("a small image enlarged in 크게 보기 sends reference boxes in original pixels", async ({ page }) => {
    await upload(page) // 200×100
    await pick(page, "비슷한 것 (Similar)")
    await page.getByRole("button", { name: "크게 보기" }).click()
    const layer = page.getByRole("dialog", { name: "크게 보기" }).getByTestId("box-layer")
    expect((await layer.boundingBox())!.width).toBeGreaterThan(400)
    await drag(page, layer, [0.25, 0.25], [0.5, 0.75])
    await page.keyboard.press("Escape")
    const text = (await page.getByRole("list", { name: "기준 박스 목록" }).getByRole("listitem").first().textContent())!
    const box = text.match(/\[(.*)\]/)![1].split(",").map(Number)
    for (const [got, want] of box.map((v, i) => [v, [50, 25, 100, 75][i]])) expect(Math.abs(got - want)).toBeLessThanOrEqual(3)
    const request = page.waitForRequest((r) => r.url().endsWith("/api/v1/ground"))
    await go(page).click()
    expect(JSON.parse((await request).postData()!).reference_boxes).toEqual([box])
  })

  test("shows the result and its views, and draws reference boxes in original pixels", async ({ page }) => {
    await upload(page, "rotated.jpg", ROTATED, "image/jpeg")
    await pick(page, "매팅 (Matting)")
    await page.getByLabel("찾을 대상").fill("사람")
    await find(page)
    await page.getByRole("button", { name: "크게 보기" }).click()
    const dialog = page.getByRole("dialog", { name: "크게 보기" })
    await expect(dialog.getByTestId("result-view")).toHaveAttribute("data-view", "cutout")
    await dialog.getByLabel("겹쳐 보기").check({ force: true })
    await expect(dialog.getByTestId("shape")).toHaveCount(1)
    await dialog.getByRole("button", { name: "닫기 (Esc)" }).click()
    await expect(page.getByLabel("겹쳐 보기")).toHaveCount(1) // the dialog's content is gone
    await expect(panel(page).getByLabel("겹쳐 보기")).toBeChecked() // one view for both

    await pick(page, "비슷한 것 (Similar)")
    await page.getByRole("button", { name: "크게 보기" }).click()
    const layer = dialog.getByTestId("box-layer")
    const big = (await layer.boundingBox())!
    const small = (await page.getByTestId("image-frame").first().boundingBox())!
    expect(big.width).toBeGreaterThan(small.width) // a different scale from the panel's
    await drag(page, layer, [0.25, 0.25], [0.5, 0.75])
    await page.keyboard.press("Escape")
    const list = page.getByRole("list", { name: "기준 박스 목록" })
    const text = (await list.getByRole("listitem").first().textContent())!
    const box = text.match(/\[(.*)\]/)![1].split(",").map(Number)
    for (const [got, want] of box.map((v, i) => [v, [300, 400, 600, 1200][i]])) expect(Math.abs(got - want)).toBeLessThanOrEqual(3)
    const request = page.waitForRequest((r) => r.url().endsWith("/api/v1/ground"))
    await go(page).click()
    expect(JSON.parse((await request).postData()!).reference_boxes).toEqual([box])
  })
})

test.describe("results that are not ok", () => {
  test.beforeEach(async ({ page }) => {
    await upload(page)
  })

  test("truncated: the note, the items read, and the raw output open", async ({ page }) => {
    await answer(page, (r) => (r.status = "truncated"))
    await pick(page, "개수 (Counting)")
    await page.getByLabel("개수를 셀 대상").fill("말")
    await find(page, "truncated")
    await expect(panel(page).getByTestId("result-notice")).toHaveText("출력이 길어 중간에 잘렸습니다. 끝까지 읽힌 3개만 보입니다.")
    await expect(panel(page).getByTestId("count-big")).toContainText("개수는 실제보다 적을 수 있습니다.")
    await expect(panel(page).getByTestId("raw-output")).toBeVisible()
    await expect(panel(page).getByTestId("raw-output")).toHaveText("raw output of count")
  })

  test("invalid_output: the note, only JSON, and the raw output open", async ({ page }) => {
    await answer(page, (r) => Object.assign(r, { status: "invalid_output", found: false, items: [] }))
    await page.getByLabel("찾을 대상").fill("소년")
    await find(page, "invalid_output")
    await expect(panel(page).getByTestId("result-notice")).toHaveText("모델 출력 형식을 읽지 못했습니다. 아래 원본 출력을 확인해 주세요.")
    await expect(panel(page).getByTestId("raw-output")).toBeVisible()
    await expect(panel(page).getByTestId("prompt-used")).toHaveText("prompt for refer")
    await expect(panel(page).getByRole("button", { name: /내려받기/ })).toHaveText(["JSON 내려받기"])
    await expect(rows(page)).toHaveCount(0)
  })

  test("not found: the note, and the raw output folded", async ({ page }) => {
    await answer(page, (r) => Object.assign(r, { found: false, items: [] }))
    await page.getByLabel("찾을 대상").fill("소년")
    await find(page)
    await expect(panel(page).getByTestId("result-notice")).toHaveText("찾지 못했습니다. 질의를 바꾸거나 다른 작업을 써 보세요.")
    await expect(stat(page, "찾은 개수")).toContainText("0")
    await expect(panel(page).getByTestId("raw-output")).toBeHidden()
  })

  test("caption not translated, and a long wait", async ({ page }) => {
    await answer(page, (r) => Object.assign(r, { translation: "failed", caption: "A living room.", waited_ms: 2340 }))
    await pick(page, "설명 (Captioning)")
    await find(page)
    await expect(panel(page).getByText("번역하지 못해 영어 원문으로 보입니다.")).toBeVisible()
    await expect(panel(page).getByTestId("caption")).toHaveText("A living room.")
    await expect(stat(page, "처리 시간")).toContainText("+ 대기 2.3초")
  })
})
