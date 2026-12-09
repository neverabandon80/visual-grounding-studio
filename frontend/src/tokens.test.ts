// No shadcn defaults left: no Geist font, no shadcn colour values (oklch) in our CSS.
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf-8")

describe("design tokens", () => {
  it("has no Geist", () => {
    expect(read("./index.css")).not.toMatch(/geist/i)
    expect(read("../package.json")).not.toMatch(/geist/i)
  })

  it("defines no colour variable with a shadcn default value", () => {
    expect(read("./index.css")).not.toMatch(/--[\w-]+:\s*oklch\(/)
  })

  it("uses the light design tokens", () => {
    const css = read("./index.css").toLowerCase()
    for (const hex of ["#f5f5f2", "#ffffff", "#17181a", "#55585e", "#e2e2dc", "#1d2126", "#1f55b8", "#d9711c", "#8a4a0e", "#24572b", "#eef5ee", "#8e9198"]) {
      expect(css).toContain(hex)
    }
  })
})
