import { describe, expect, it } from "vitest"
import { buildRequest } from "@/lib/request"
import { askText, CARDS, EXAMPLES, exampleById, imageUrl, inputsOf, thumbUrl } from "./examples"

describe("examples", () => {
  it("ids are unique", () => {
    expect(new Set(EXAMPLES.map((e) => e.id)).size).toBe(EXAMPLES.length)
  })

  it("each fills inputs the 찾기 button accepts", () => {
    for (const e of EXAMPLES) {
      const built = buildRequest(e.task, "img_x", inputsOf(e))
      expect(built.missing, e.id).toBeUndefined()
      expect(built.body!.task).toBe(e.task)
    }
  })

  it("each has its image and a thumbnail", () => {
    for (const e of EXAMPLES) {
      expect(imageUrl(e), e.id).toBeTruthy()
      expect(thumbUrl(e), e.id).toBeTruthy()
    }
  })

  it("reference boxes lie inside the image", () => {
    for (const e of EXAMPLES)
      for (const [x1, y1, x2, y2] of e.boxes ?? []) {
        expect(0 <= x1 && x1 < x2 && x2 <= e.width, e.id).toBe(true)
        expect(0 <= y1 && y1 < y2 && y2 <= e.height, e.id).toBe(true)
      }
  })

  it("the cards are at most three listed examples of different tasks", () => {
    expect(CARDS.length).toBeLessThanOrEqual(3)
    const tasks = CARDS.map((c) => exampleById(c.id)?.task)
    expect(tasks.every(Boolean)).toBe(true)
    expect(new Set(tasks).size).toBe(tasks.length)
  })

  it("inputs are copies, and the card text says what is asked", () => {
    const boxes = { ...EXAMPLES[0], boxes: [[1, 2, 3, 4]] as [number, number, number, number][] }
    inputsOf(boxes).boxes[0][0] = 0
    expect(boxes.boxes[0][0]).toBe(1)
    const base = { id: "x", file: "x.jpg", width: 10, height: 10 }
    expect(askText({ ...base, task: "similar", boxes: boxes.boxes })).toBe("기준 박스 1개")
    expect(askText({ ...base, task: "ocr", ocrMode: "all" })).toBe("모든 글자")
    expect(askText({ ...base, task: "caption" })).toBe("입력 없음")
    expect(askText({ ...base, task: "detect", categories: ["공구", "상자"] })).toBe("공구, 상자")
    expect(askText({ ...base, task: "refer", query: "빨간 자동차" })).toBe("빨간 자동차")
  })
})
