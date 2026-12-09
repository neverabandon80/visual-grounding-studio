import { describe, expect, it } from "vitest"
import { pasteAction } from "./paste"

describe("pasteAction", () => {
  it("leaves text to a focused text field even when an image comes with it", () => {
    expect(pasteAction({ hasImage: true, hasText: true }, true)).toBe("default")
    expect(pasteAction({ hasImage: false, hasText: true }, true)).toBe("default")
  })

  it("takes the image otherwise", () => {
    expect(pasteAction({ hasImage: true, hasText: false }, true)).toBe("image")
    expect(pasteAction({ hasImage: true, hasText: true }, false)).toBe("image")
    expect(pasteAction({ hasImage: true, hasText: false }, false)).toBe("image")
  })

  it("does nothing special without an image", () => {
    expect(pasteAction({ hasImage: false, hasText: true }, false)).toBe("default")
    expect(pasteAction({ hasImage: false, hasText: false }, true)).toBe("default")
  })
})
