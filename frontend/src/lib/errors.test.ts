import { describe, expect, it } from "vitest"
import { ApiError, CONNECT_FAILED } from "@/api/client"
import { errorText, IMAGE_EXPIRED } from "./errors"

describe("errorText", () => {
  it("has screen text for the codes a user can act on", () => {
    expect(errorText(new ApiError(404, "IMAGE_NOT_FOUND", "이미지를 찾을 수 없습니다."))).toBe(IMAGE_EXPIRED)
    expect(errorText(new ApiError(429, "BUSY", "x"))).toBe("기다리는 요청이 많습니다. 잠시 뒤 다시 눌러 주세요.")
    expect(errorText(new ApiError(503, "MODEL_NOT_READY", "x"))).toContain("모델이 아직 준비되지 않았습니다")
    expect(errorText(new ApiError(504, "TIMEOUT", "x"))).toContain("제한 시간")
  })

  it("shows the server's message where it carries the detail, and for unknown codes", () => {
    expect(errorText(new ApiError(413, "IMAGE_TOO_LARGE", "이미지가 너무 큽니다(상한 52,428,800바이트)."))).toBe(
      "이미지가 너무 큽니다(상한 52,428,800바이트).",
    )
    expect(errorText(new ApiError(400, "INVALID_REQUEST", "refer에는 query가 필요합니다."))).toBe(
      "refer에는 query가 필요합니다.",
    )
    expect(errorText(new ApiError(418, "SOMETHING_NEW", "새 오류입니다."))).toBe("새 오류입니다.")
  })

  it("reads a 413 without a body as a reverse proxy's size limit", () => {
    expect(errorText(new ApiError(413, "", CONNECT_FAILED))).toBe("이미지가 너무 큽니다.")
    expect(errorText(new ApiError(502, "", CONNECT_FAILED))).toBe(CONNECT_FAILED)
    expect(errorText(new Error("x"))).toBe(CONNECT_FAILED)
  })
})
