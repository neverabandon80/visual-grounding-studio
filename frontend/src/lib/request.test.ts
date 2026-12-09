import { describe, expect, it } from "vitest"
import { addCategories, buildRequest, EMPTY_INPUTS, textLength, type Inputs } from "./request"
import { TASKS } from "./tasks"

const with_ = (over: Partial<Inputs>): Inputs => ({ ...EMPTY_INPUTS, ...over })
const FULL = with_({ query: " 사람 ", categories: ["개", "고양이"], countMode: "point", ocrMode: "find", boxes: [[1, 2, 30, 40]] })

describe("buildRequest", () => {
  it("sends only the fields each task uses (check_fields ALLOWED)", () => {
    const sent = Object.fromEntries(
      TASKS.map(({ task }) => [task, Object.keys(buildRequest(task, "img_1", FULL).body!).sort()]),
    )
    expect(sent).toEqual({
      refer: ["image_id", "query", "task"],
      detect: ["categories", "image_id", "task"],
      point: ["categories", "image_id", "task"],
      count: ["image_id", "mode", "query", "task"],
      ocr: ["image_id", "query", "task"],
      similar: ["image_id", "reference_boxes", "task"],
      caption: ["image_id", "task"],
      segment: ["image_id", "query", "task"],
      matte: ["image_id", "query", "task"],
    })
    expect(buildRequest("refer", "img_1", FULL).body!.query).toBe("사람")
    expect(buildRequest("count", "img_1", FULL).body!.mode).toBe("point")
  })

  it("needs the required input (check_fields REQUIRED) and an image", () => {
    const missing = Object.fromEntries(TASKS.map(({ task }) => [task, buildRequest(task, "img_1", EMPTY_INPUTS).missing]))
    expect(missing).toEqual({
      refer: "찾을 대상을 적어 주세요.",
      detect: "범주를 하나 이상 넣어 주세요.",
      point: "범주를 하나 이상 넣어 주세요.",
      count: "개수를 셀 대상을 적어 주세요.",
      ocr: undefined,
      similar: "이미지 위에 기준 박스를 그려 주세요.",
      caption: undefined,
      segment: "찾을 대상을 적어 주세요.",
      matte: "찾을 대상을 적어 주세요.",
    })
    expect(buildRequest("caption", null, FULL).missing).toBe("이미지를 넣어 주세요.")
  })

  it("sends the text left in the category field with the chips, unless it breaks a limit", () => {
    expect(buildRequest("detect", "i", with_({ categoryText: " 개 " })).body!.categories).toEqual(["개"])
    expect(buildRequest("detect", "i", with_({ categories: ["사람"], categoryText: "개" })).body!.categories).toEqual(["사람", "개"])
    expect(buildRequest("detect", "i", with_({ categories: ["사람"], categoryText: "사람" })).body!.categories).toEqual(["사람"])
    expect(buildRequest("detect", "i", with_({ categoryText: "가".repeat(61) })).missing).toBe("범주 하나는 60자까지입니다.")
    const twenty = Array.from({ length: 20 }, (_, i) => `c${i}`)
    expect(buildRequest("point", "i", with_({ categories: twenty, categoryText: "개" })).missing).toBe("범주는 20개까지입니다.")
  })

  it("ocr reads everything, or finds the given text", () => {
    expect(buildRequest("ocr", "i", with_({ query: "COFFEE" })).body).toEqual({ image_id: "i", task: "ocr" })
    expect(buildRequest("ocr", "i", with_({ ocrMode: "find" })).missing).toBe("찾을 글자를 적어 주세요.")
    expect(buildRequest("ocr", "i", with_({ ocrMode: "find", query: "COFFEE" })).body!.query).toBe("COFFEE")
  })

  it("count defaults to boxes", () => {
    expect(buildRequest("count", "i", with_({ query: "말" })).body!.mode).toBe("box")
  })

  it("refuses blank text and more than 300 code points", () => {
    expect(buildRequest("refer", "i", with_({ query: "   " })).missing).toBeDefined()
    expect(buildRequest("refer", "i", with_({ query: "가".repeat(300) })).body).toBeDefined()
    expect(buildRequest("refer", "i", with_({ query: "가".repeat(301) })).missing).toBe("문장은 300자까지입니다.")
    expect(textLength("😀".repeat(300))).toBe(300)
    expect(buildRequest("refer", "i", with_({ query: "😀".repeat(300) })).body).toBeDefined()
  })
})

describe("addCategories", () => {
  it("trims, splits on commas and drops blanks and repeats", () => {
    expect(addCategories(["개"], " 사람,  자동차 ,,개, ").list).toEqual(["개", "사람", "자동차"])
  })

  it("stops at 60 characters and 20 categories", () => {
    expect(addCategories([], "가".repeat(60)).list).toHaveLength(1)
    expect(addCategories([], "가".repeat(61))).toEqual({ list: [], error: "범주 하나는 60자까지입니다." })
    const twenty = Array.from({ length: 20 }, (_, i) => `c${i}`)
    expect(addCategories(twenty, "c0").error).toBeUndefined()
    expect(addCategories(twenty, "new")).toEqual({ list: twenty, error: "범주는 20개까지입니다." })
  })
})
