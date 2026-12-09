// The input panel: image in, task, task inputs, 찾기. Runs at the port root and
// under the reverse proxy stand-in; requests go through the real app checks with a fake model server.
import { readFileSync } from "node:fs"
import { expect, test, type Page, type Request } from "@playwright/test"

const PHOTO = readFileSync(new URL("./fixtures/photo.png", import.meta.url))
// Stored 1600×1200 with EXIF orientation 6: upright (as the server and <img> see it) 1200×1600.
const ROTATED = readFileSync(new URL("./fixtures/rotated.jpg", import.meta.url))

const go = (page: Page) => page.getByRole("button", { name: "찾기", exact: true })
const groundRequest = (page: Page) => page.waitForRequest((r) => r.url().endsWith("/api/v1/ground") && r.method() === "POST")
const bodyOf = (r: Request) => JSON.parse(r.postData()!)

async function upload(page: Page, name = "photo.png", buffer = PHOTO, mimeType = "image/png") {
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: /^(파일 선택|바꾸기)$/ }).click()
  await (await chooser).setFiles({ name, mimeType, buffer })
  await expect(page.getByText(name)).toBeVisible()
}

/** Paste the fixture photo (optionally with text) as Chrome's clipboard would hand it over. */
async function paste(page: Page, withText: string | null) {
  await page.evaluate(
    ([bytes, text]) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes as number[])], "image.png", { type: "image/png" }))
      if (text) data.setData("text/plain", text as string)
      const target = document.activeElement ?? document.body
      target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
    },
    [[...PHOTO], withText] as const,
  )
}

test.beforeEach(async ({ page }) => {
  await page.goto("./")
})

test("the hero states the scope with the new sentence", async ({ page }) => {
  await expect(page.getByRole("banner")).toContainText(
    "영상 파일은 넣을 수 없습니다. 문서 속 글자는 읽지만, 표나 문단을 나누어 정리하지는 않습니다.",
  )
})

test("pick a file, see the card, choose a task and find", async ({ page }) => {
  await expect(go(page)).toBeDisabled()
  await expect(page.getByText("이미지를 넣어 주세요.")).toBeVisible()
  await upload(page)
  const card = page.getByTestId("image-drop")
  await expect(card).toContainText("200×100")
  await expect(card).toContainText("1시간 뒤 서버에서 삭제됩니다")
  await expect(page.getByLabel("대상 찾기 (Referring)")).toBeChecked()
  await expect(page.getByText("문장으로 말한 대상 하나를 박스로 찾습니다. 예: 빨간 모자를 쓴 사람")).toBeVisible()
  await expect(go(page)).toBeDisabled()
  await expect(page.getByText("찾을 대상을 적어 주세요.")).toBeVisible()

  await page.getByLabel("매팅 (Matting)").check({ force: true })
  await page.getByLabel("찾을 대상").fill("  사람 ")
  await expect(page.getByText("5 / 300")).toBeVisible() // counted as typed, sent trimmed
  const request = groundRequest(page)
  await go(page).click()
  const sent = await request
  expect(bodyOf(sent)).toEqual({ image_id: expect.stringMatching(/^img_/), task: "matte", query: "사람" })
  expect((await sent.response())!.status()).toBe(200)
  await expect(page.getByRole("region", { name: "결과" })).toHaveAttribute("data-result-status", "ok")
})

test("every task's inputs pass the server's field checks", async ({ page }) => {
  await upload(page)
  const fill: Record<string, () => Promise<void>> = {
    "대상 찾기 (Referring)": () => page.getByLabel("찾을 대상").fill("소년"),
    "여러 물체 (Detection)": async () => {
      await page.getByLabel("찾을 범주").fill("사람, 자동차,")
      await page.getByLabel("찾을 범주").fill("개")
      await page.getByLabel("찾을 범주").press("Enter")
    },
    "점 (Pointing)": async () => {}, // the chips are kept from 여러 물체
    "개수 (Counting)": () => page.getByLabel("점", { exact: true }).check({ force: true }),
    "글자 (OCR)": async () => {},
    "비슷한 것 (Similar)": async () => {
      await page.getByTestId("image-frame").scrollIntoViewIfNeeded()
      const frame = (await page.getByTestId("image-frame").boundingBox())!
      await page.mouse.move(frame.x + frame.width * 0.1, frame.y + frame.height * 0.1)
      await page.mouse.down()
      await page.mouse.move(frame.x + frame.width * 0.6, frame.y + frame.height * 0.8, { steps: 4 })
      await page.mouse.up()
    },
    "설명 (Captioning)": async () => {},
    "분할 (Segmentation)": async () => {},
    "매팅 (Matting)": async () => {},
  }
  const expected: Record<string, object> = {
    "대상 찾기 (Referring)": { task: "refer", query: "소년" },
    "여러 물체 (Detection)": { task: "detect", categories: ["사람", "자동차", "개"] },
    "점 (Pointing)": { task: "point", categories: ["사람", "자동차", "개"] },
    "개수 (Counting)": { task: "count", query: "소년", mode: "point" },
    "글자 (OCR)": { task: "ocr" },
    "비슷한 것 (Similar)": { task: "similar", reference_boxes: [expect.any(Array)] },
    "설명 (Captioning)": { task: "caption" },
    "분할 (Segmentation)": { task: "segment", query: "소년" },
    "매팅 (Matting)": { task: "matte", query: "소년" },
  }
  for (const [name, step] of Object.entries(fill)) {
    await page.getByLabel(name).check({ force: true })
    await step()
    const request = groundRequest(page)
    await go(page).click()
    const sent = await request
    expect(bodyOf(sent), name).toEqual({ image_id: expect.any(String), ...expected[name] })
    expect((await sent.response())!.status(), name).toBe(200)
    await expect(go(page)).toHaveText("찾기")
  }
  // ocr: finding given text needs it
  await page.getByLabel("글자 (OCR)").check({ force: true })
  await page.getByLabel("글자 찾기").check({ force: true })
  await page.getByLabel("찾을 글자").fill("")
  await expect(go(page)).toBeDisabled()
  await expect(page.getByText("찾을 글자를 적어 주세요.")).toBeVisible()
})

test("Ctrl+V takes an image, but text pasted into a text field stays text", async ({ page }) => {
  let uploads = 0
  page.on("request", (r) => r.url().endsWith("/api/v1/images") && uploads++)

  await paste(page, null) // focus on the page
  await expect(page.getByText("image.png")).toBeVisible()
  expect(uploads).toBe(1)

  await expect(page.getByRole("button", { name: "바꾸기" })).toBeFocused()
  await page.getByLabel("찾을 대상").focus()
  await paste(page, "빨간 모자를 쓴 사람") // text and a picture copied together from a web page
  await paste(page, null) // only an image: taken even in the text field
  await expect.poll(() => uploads).toBe(2)

  await expect(page.getByRole("button", { name: "바꾸기" })).toBeFocused()
  await page.getByRole("heading", { level: 1 }).click() // focus off the field
  await paste(page, "글과 그림")
  await expect.poll(() => uploads).toBe(3)
})

test("a file dropped on the image field is uploaded; other types are refused before upload", async ({ page }) => {
  let uploads = 0
  page.on("request", (r) => r.url().endsWith("/api/v1/images") && uploads++)
  const drop = async (name: string, type: string, bytes: number[]) => {
    const data = await page.evaluateHandle(
      ([n, t, b]) => {
        const d = new DataTransfer()
        d.items.add(new File([new Uint8Array(b as number[])], n as string, { type: t as string }))
        return d
      },
      [name, type, bytes] as const,
    )
    await page.getByTestId("image-drop").dispatchEvent("drop", { dataTransfer: data })
  }
  await drop("anim.gif", "image/gif", [71, 73, 70, 56])
  await expect(page.getByRole("alert")).toHaveText("JPEG, PNG, WebP 이미지만 넣을 수 있습니다.")
  expect(uploads).toBe(0)
  await drop("dropped.png", "image/png", [...PHOTO])
  await expect(page.getByText("dropped.png")).toBeVisible()
  expect(uploads).toBe(1)
})

test("keyboard only: pick a file, choose a task, type and find", async ({ page }) => {
  // Listen first: turning on file chooser interception takes a moment, a key press does not wait.
  const chooser = page.waitForEvent("filechooser")
  await page.keyboard.press("Tab")
  await expect(page.locator("summary", { hasText: "알아 두실 것" })).toBeFocused() // above the panels
  await page.keyboard.press("Tab")
  await expect(page.getByRole("button", { name: "파일 선택" })).toBeFocused()
  await page.keyboard.press("Enter")
  await (await chooser).setFiles({ name: "photo.png", mimeType: "image/png", buffer: PHOTO })
  await expect(page.getByRole("button", { name: "바꾸기" })).toBeFocused()

  await page.keyboard.press("Tab")
  await expect(page.getByLabel("대상 찾기 (Referring)")).toBeFocused()
  for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowRight")
  await expect(page.getByLabel("분할 (Segmentation)")).toBeChecked()
  await page.keyboard.press("Tab")
  await expect(page.getByLabel("찾을 대상")).toBeFocused()
  await page.keyboard.type("파라솔")
  const request = groundRequest(page)
  await page.keyboard.press("Enter")
  expect(bodyOf(await request)).toMatchObject({ task: "segment", query: "파라솔" })
})

test("reference boxes drawn on a shrunken, EXIF-rotated image reach the server in original pixels", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 700 })
  await upload(page, "rotated.jpg", ROTATED, "image/jpeg")
  await expect(page.getByTestId("image-drop")).toContainText("1200×1600")
  await page.getByLabel("비슷한 것 (Similar)").check({ force: true })

  await page.getByTestId("image-frame").scrollIntoViewIfNeeded()
  const shown = (await page.getByTestId("image-frame").boundingBox())!
  expect(shown.width).toBeLessThan(600) // shown at under half size
  expect(shown.height / shown.width).toBeCloseTo(1600 / 1200, 1)
  const drag = async (a: [number, number], b: [number, number]) => {
    // The box list grows above the image in a narrow window, so the frame moves between drags.
    const frame = (await page.getByTestId("image-frame").boundingBox())!
    await page.mouse.move(frame.x + frame.width * a[0], frame.y + frame.height * a[1])
    await page.mouse.down()
    await page.mouse.move(frame.x + frame.width * b[0], frame.y + frame.height * b[1], { steps: 5 })
    await page.mouse.up()
  }
  await drag([0.75, 0.5], [0.25, 0.25]) // drawn right to left, bottom to top
  await drag([0.5, 0.9], [1.2, 1.05]) // leaves the image: cut at the edge
  await drag([0.1, 0.1], [0.1, 0.1]) // a click: no box
  await expect(page.getByRole("list", { name: "기준 박스 목록" }).getByRole("listitem")).toHaveCount(2)

  const request = groundRequest(page)
  await go(page).click()
  const [first, second] = bodyOf(await request).reference_boxes as number[][]
  const near = (got: number[], want: number[]) => got.forEach((v, i) => expect(Math.abs(v - want[i])).toBeLessThanOrEqual(3))
  near(first, [300, 400, 900, 800])
  near(second, [600, 1440, 1200, 1600])
  expect(second[2]).toBe(1200)
  expect(second[3]).toBe(1600)

  await page.getByRole("button", { name: "기준 박스 1 지우기" }).click()
  await page.getByRole("button", { name: "모두 지우기" }).click()
  await expect(go(page)).toBeDisabled()
  await expect(page.getByText("이미지 위에 기준 박스를 그려 주세요.")).toBeVisible()
})

test("while a request runs the form is locked; error codes get their text", async ({ page }) => {
  await upload(page)
  await page.getByLabel("설명 (Captioning)").check({ force: true })

  let calls = 0
  await page.route("**/api/v1/ground", async (route) => {
    calls++
    await new Promise((r) => setTimeout(r, 2_500))
    await route.fulfill({
      status: 429,
      contentType: "application/json",
      body: JSON.stringify({ code: "BUSY", message: "x" }),
    })
  })
  await go(page).click()
  await expect(page.getByRole("button", { name: /찾는 중… \d+초/ })).toBeDisabled()
  await expect(page.getByLabel("대상 찾기 (Referring)")).toBeDisabled()
  await expect(page.getByRole("button", { name: /찾는 중… [1-9]초/ })).toBeVisible()
  await page.getByRole("button", { name: /찾는 중/ }).click({ force: true })
  await expect(page.getByRole("alert")).toHaveText("기다리는 요청이 많습니다. 잠시 뒤 다시 눌러 주세요.")
  expect(calls).toBe(1)

  // The image expired on the server: say so and offer to upload the same file again.
  await page.unroute("**/api/v1/ground")
  await page.route("**/api/v1/ground", (route) =>
    route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({ code: "IMAGE_NOT_FOUND", message: "이미지를 찾을 수 없습니다. 다시 올려 주세요." }),
    }),
  )
  await go(page).click()
  await expect(page.getByRole("alert")).toHaveText(
    "이미지 보관 시간(1시간)이 지나 서버에서 지워졌습니다. 이미지를 다시 올려 주세요.",
  )
  const reupload = page.waitForResponse((r) => r.url().endsWith("/api/v1/images"))
  await page.getByRole("button", { name: "다시 올리기" }).click()
  expect((await reupload).status()).toBe(201)
  await expect(page.getByRole("button", { name: "다시 올리기" })).toBeHidden()

  // A 413 from the reverse proxy has no API error body.
  await page.route("**/api/v1/images", (route) => route.fulfill({ status: 413, body: "<html>413</html>" }))
  const chooser = page.waitForEvent("filechooser")
  await page.getByRole("button", { name: "바꾸기" }).click()
  await (await chooser).setFiles({ name: "big.png", mimeType: "image/png", buffer: PHOTO })
  await expect(page.getByRole("alert").first()).toHaveText("이미지가 너무 큽니다.")
})

test("text left in the category field goes with the chips, or holds 찾기 when too long", async ({ page }) => {
  await upload(page)
  await page.getByLabel("여러 물체 (Detection)").check({ force: true })
  const field = page.getByLabel("찾을 범주")
  await field.fill("사람,")
  await field.fill("자동차")
  const request = groundRequest(page)
  await go(page).click()
  expect(bodyOf(await request)).toMatchObject({ task: "detect", categories: ["사람", "자동차"] })
  await expect(page.getByRole("list", { name: "넣은 범주" }).getByRole("listitem")).toHaveText(["사람×", "자동차×"])
  await expect(field).toHaveValue("")

  await field.fill("가".repeat(61))
  await expect(go(page)).toBeDisabled()
  await expect(page.locator("#go-state")).toHaveText("범주 하나는 60자까지입니다.")
})

test("an Enter that ends a Korean syllable makes no chip", async ({ page }) => {
  await upload(page)
  await page.getByLabel("여러 물체 (Detection)").check({ force: true })
  const field = page.getByLabel("찾을 범주")
  await field.fill("사람")
  await field.dispatchEvent("keydown", { key: "Enter", isComposing: true })
  await expect(page.getByRole("list", { name: "넣은 범주" })).toHaveCount(0)
  await expect(field).toHaveValue("사람")
  await field.press("Enter")
  await expect(page.getByRole("list", { name: "넣은 범주" }).getByRole("listitem")).toHaveText(["사람×"])
})
