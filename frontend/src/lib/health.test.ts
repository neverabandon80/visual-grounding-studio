import { describe, expect, it } from "vitest"
import { healthBadge } from "./health"

describe("healthBadge", () => {
  it("covers every state", () => {
    expect(healthBadge(null)).toEqual({ text: "상태 확인 중", tone: "wait" })
    expect(healthBadge("error")).toEqual({ text: "서버에 연결하지 못함", tone: "down" })
    expect(healthBadge({ status: "ok", model: "loaded", queue_length: 3 })).toEqual({
      text: "모델 준비됨 · 대기 3건",
      tone: "ok",
    })
    expect(healthBadge({ status: "ok", model: "loaded" }).text).toBe("모델 준비됨 · 대기 0건")
    expect(healthBadge({ status: "degraded", model: "loading" })).toEqual({ text: "모델 불러오는 중", tone: "busy" })
    expect(healthBadge({ status: "degraded", model: "unavailable" })).toEqual({
      text: "모델 서버 점검 중",
      tone: "down",
    })
  })
})
