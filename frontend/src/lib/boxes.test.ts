import { describe, expect, it } from "vitest"
import { toImageBox } from "./boxes"

// A 4000×3000 image shown at 400×300, 10 px from the left and 20 px from the top.
const RECT = { left: 10, top: 20, width: 400, height: 300 }
const IMAGE = { width: 4000, height: 3000 }

describe("toImageBox", () => {
  it("scales a drag on the shrunken image to original pixels", () => {
    expect(toImageBox({ x: 60, y: 70 }, { x: 160, y: 220 }, RECT, IMAGE)).toEqual([500, 500, 1500, 2000])
  })

  it("takes a drag in any direction", () => {
    expect(toImageBox({ x: 160, y: 220 }, { x: 60, y: 70 }, RECT, IMAGE)).toEqual([500, 500, 1500, 2000])
  })

  it("cuts a drag that leaves the image at its edge", () => {
    expect(toImageBox({ x: 360, y: 270 }, { x: 900, y: 900 }, RECT, IMAGE)).toEqual([3500, 2500, 4000, 3000])
    expect(toImageBox({ x: -50, y: -50 }, { x: 30, y: 40 }, RECT, IMAGE)).toEqual([0, 0, 200, 200])
  })

  it("drops a drag under 8 shown pixels on either side", () => {
    expect(toImageBox({ x: 60, y: 70 }, { x: 67, y: 200 }, RECT, IMAGE)).toBeNull()
    expect(toImageBox({ x: 60, y: 70 }, { x: 200, y: 77 }, RECT, IMAGE)).toBeNull()
    expect(toImageBox({ x: 60, y: 70 }, { x: 68, y: 78 }, RECT, IMAGE)).toEqual([500, 500, 580, 580])
  })

  it("keeps x1 < x2 and y1 < y2 inside the image when an enlarged image rounds them together", () => {
    // A 20×10 image shown at 400×200: 8 shown pixels are 0.4 original pixels.
    const tiny = { width: 20, height: 10 }
    const box = toImageBox({ x: 400, y: 210 }, { x: 410, y: 220 }, { left: 10, top: 20, width: 400, height: 200 }, tiny)!
    expect(box[0]).toBeLessThan(box[2])
    expect(box[1]).toBeLessThan(box[3])
    expect(box[2]).toBeLessThanOrEqual(20)
    expect(box[3]).toBeLessThanOrEqual(10)
  })
})
