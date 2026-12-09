import { describe, expect, it } from "vitest"
import type { GroundResult } from "@/api/client"
import { drawPlan, itemColor, itemTextColor } from "./render"

const result = (items: GroundResult["items"]): GroundResult => ({
  status: "ok",
  task: "detect",
  image: { width: 0, height: 0 },
  found: true,
  items,
  elapsed_ms: 1,
  prompt_used: "",
  raw_output: "",
})

describe("drawPlan", () => {
  it("keeps boxes and points in original pixels", () => {
    const plan = drawPlan(
      result([
        { label: "a", boxes: [[100, 200, 900, 700]] },
        { label: "b", points: [[3000, 1500]] },
      ]),
      { width: 4000, height: 3000 },
    )
    expect(plan.boxes).toEqual([{ item: 0, x1: 100, y1: 200, x2: 900, y2: 700 }])
    expect(plan.points).toEqual([{ item: 1, x: 3000, y: 1500 }])
  })

  it("grows the drawing with the long side past render.py's 1280px", () => {
    const big = drawPlan(result([]), { width: 2560, height: 1000 })
    expect([big.k, big.lineWidth, big.radius, big.font]).toEqual([2, 6, 12, 28])
    const small = drawPlan(result([]), { width: 640, height: 480 })
    expect([small.k, small.lineWidth, small.radius, small.font]).toEqual([1, 3, 6, 14])
  })

  it("puts the item number at its first box, or beside its first point", () => {
    const plan = drawPlan(
      result([
        { label: "a", boxes: [[10, 20, 30, 40], [50, 60, 70, 80]] },
        { label: "b", points: [[100, 100]] },
        { label: "c" },
      ]),
      { width: 640, height: 480 },
    )
    expect(plan.numbers).toEqual([
      { item: 0, text: "1", x: 10, y: 20 },
      { item: 1, text: "2", x: 106, y: 94 },
    ])
  })
})

describe("itemColor", () => {
  it("gives the items render.py's eight colours in order, then repeats", () => {
    const eight = Array.from({ length: 8 }, (_, i) => itemColor(i))
    expect(eight).toEqual([
      "rgb(230, 25, 75)",
      "rgb(60, 180, 75)",
      "rgb(0, 130, 200)",
      "rgb(245, 130, 48)",
      "rgb(145, 30, 180)",
      "rgb(70, 240, 240)",
      "rgb(240, 50, 230)",
      "rgb(210, 245, 60)",
    ])
    expect(itemColor(8)).toBe(itemColor(0))
    expect(itemColor(17)).toBe(itemColor(1))
  })

  it("writes black on the light colours and white on the others", () => {
    expect(Array.from({ length: 8 }, (_, i) => itemTextColor(i))).toEqual([
      "#ffffff",
      "#ffffff",
      "#ffffff",
      "#000000",
      "#ffffff",
      "#000000",
      "#ffffff",
      "#000000",
    ])
  })
})
