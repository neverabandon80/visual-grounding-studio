import { describe, expect, it } from "vitest"
import type { GroundResult } from "@/api/client"
import { coordsHeader, defaultView, downloadsFor, fileName, foundCount, shapesOf, timeText } from "./result"

const base: GroundResult = {
  status: "ok",
  task: "detect",
  image: { width: 400, height: 300 },
  found: true,
  items: [
    { label: "사람", boxes: [[1, 2, 3, 4], [5, 6, 7, 8]] },
    { label: "개", points: [[9, 10]] },
  ],
  elapsed_ms: 1840,
  waited_ms: 0,
  prompt_used: "p",
  raw_output: "r",
}
const files = { alpha_url: "/api/v1/files/res_a_alpha.png", cutout_url: "/api/v1/files/res_a_cutout.png" }

describe("shapesOf", () => {
  it("numbers boxes then points, item by item, from 1", () => {
    expect(shapesOf(base).map((s) => [s.n, s.item, s.kind, s.label])).toEqual([
      [1, 0, "box", "사람"],
      [2, 0, "box", "사람"],
      [3, 1, "point", "개"],
    ])
  })
})

describe("foundCount", () => {
  it("counts the shapes, or count's own number", () => {
    expect(foundCount(base)).toBe(3)
    expect(foundCount({ ...base, task: "count", count: 16 })).toBe(16)
    expect(foundCount({ ...base, found: false, items: [] })).toBe(0)
  })
})

describe("timeText", () => {
  it("shows the model time, and the wait only from a second", () => {
    expect(timeText(base)).toEqual({ main: "1.8초", waited: null })
    expect(timeText({ ...base, waited_ms: 999 }).waited).toBeNull()
    expect(timeText({ ...base, waited_ms: 2340 }).waited).toBe("+ 대기 2.3초")
  })
})

describe("coordsHeader", () => {
  it("names the basis for boxes, points or both", () => {
    const s = shapesOf(base)
    expect(coordsHeader(s.slice(0, 2))).toBe("원본 픽셀 [x1, y1, x2, y2]")
    expect(coordsHeader(s.slice(2))).toBe("원본 픽셀 [x, y]")
    expect(coordsHeader(s)).toBe("원본 픽셀 · 박스 [x1, y1, x2, y2] · 점 [x, y]")
  })
})

describe("views and downloads", () => {
  it("opens matte on the cutout and the rest on the overlay", () => {
    expect(defaultView({ ...base, task: "matte" })).toBe("cutout")
    expect(defaultView({ ...base, task: "segment" })).toBe("overlay")
    expect(defaultView(base)).toBe("overlay")
  })

  it("gives each task its buttons", () => {
    expect(downloadsFor(base)).toEqual(["png", "json"])
    expect(downloadsFor({ ...base, task: "segment", files })).toEqual(["png", "mask", "cutout", "json"])
    expect(downloadsFor({ ...base, task: "matte", files })).toEqual(["cutout", "alpha", "json"])
    expect(downloadsFor({ ...base, found: false, items: [] })).toEqual(["json"])
    expect(downloadsFor({ ...base, status: "invalid_output", found: false, items: [] })).toEqual(["json"])
  })

  it("names the files after the upload", () => {
    expect(fileName("street.jpg", "refer", "png")).toBe("street_refer.png")
    expect(fileName("street.jpg", "refer", "json")).toBe("street_refer.json")
    expect(fileName("a.b.png", "matte", "cutout")).toBe("a.b_matte_cutout.png")
    expect(fileName("", "matte", "alpha")).toBe("image_matte_alpha.png")
  })
})
