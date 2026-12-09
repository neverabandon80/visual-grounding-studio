import { describe, expect, it } from "vitest"
import { normPrefix, withPrefix } from "./prefix"
import { parseSettings } from "./settings"

describe("normPrefix", () => {
  it("gives '' or '/a/b'", () => {
    expect(normPrefix("")).toBe("")
    expect(normPrefix("/")).toBe("")
    expect(normPrefix(undefined)).toBe("")
    expect(normPrefix("visualgrounding/")).toBe("/visualgrounding")
    expect(normPrefix("//a//b/")).toBe("/a/b")
  })
})

describe("withPrefix", () => {
  it("prefixes our absolute paths", () => {
    expect(withPrefix("/api/v1/ground", "/visualgrounding")).toBe("/visualgrounding/api/v1/ground")
    expect(withPrefix("/health", "")).toBe("/health")
    // a file link as the API returns it
    expect(withPrefix("/api/v1/files/res_0123456789ab_cutout.png", "/visualgrounding/")).toBe(
      "/visualgrounding/api/v1/files/res_0123456789ab_cutout.png",
    )
  })

  it("leaves other addresses alone", () => {
    expect(withPrefix("./assets/a.js", "/p")).toBe("./assets/a.js")
    expect(withPrefix("http://192.0.2.10:8000/mcp", "/p")).toBe("http://192.0.2.10:8000/mcp")
    expect(withPrefix("//cdn.example.com/a", "/p")).toBe("//cdn.example.com/a")
  })
})

describe("parseSettings", () => {
  it("reads what the app wrote into index.html", () => {
    expect(parseSettings('{"prefix": "/visualgrounding", "public_url": "http://192.0.2.10:8000/"}')).toEqual({
      prefix: "/visualgrounding",
      publicUrl: "http://192.0.2.10:8000",
    })
  })

  it("takes only an http(s) public URL", () => {
    expect(parseSettings('{"prefix": "", "public_url": ""}').publicUrl).toBe("")
    expect(parseSettings('{"public_url": "javascript:alert(1)"}').publicUrl).toBe("")
    expect(parseSettings('{"public_url": 5}').publicUrl).toBe("")
  })

  it("falls back to no prefix", () => {
    expect(parseSettings("__VISUALGROUNDING_CONFIG__")).toEqual({ prefix: "", publicUrl: "" })
    expect(parseSettings(null)).toEqual({ prefix: "", publicUrl: "" })
    expect(parseSettings("null")).toEqual({ prefix: "", publicUrl: "" })
    expect(parseSettings('{"other": 1}')).toEqual({ prefix: "", publicUrl: "" })
  })
})
