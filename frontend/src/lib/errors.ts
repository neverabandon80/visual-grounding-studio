// What the screen says for an API error (openapi Error.code). Codes the screen has no text for,
// and codes whose server message carries the detail, show the server's message.
import { ApiError, CONNECT_FAILED } from "@/api/client"

export const IMAGE_EXPIRED = "이미지 보관 시간(1시간)이 지나 서버에서 지워졌습니다. 이미지를 다시 올려 주세요."
export const MEDIA_ONLY = "JPEG, PNG, WebP 이미지만 넣을 수 있습니다."

const TEXT: Record<string, string> = {
  IMAGE_NOT_FOUND: IMAGE_EXPIRED,
  UNSUPPORTED_MEDIA: MEDIA_ONLY,
  INVALID_IMAGE: "이미지를 열 수 없습니다. 파일이 손상되지 않았는지 확인해 주세요.",
  BUSY: "기다리는 요청이 많습니다. 잠시 뒤 다시 눌러 주세요.",
  MODEL_NOT_READY: '모델이 아직 준비되지 않았습니다. 위 상태가 "모델 준비됨"이 되면 다시 눌러 주세요.',
  MODEL_ERROR: "모델 서버에서 오류가 났습니다. 다시 눌러도 같으면 이미지나 질의를 바꿔 보세요.",
  TIMEOUT: "제한 시간 안에 끝나지 않았습니다. 대상이 많은 이미지는 오래 걸릴 수 있습니다.",
}

export function errorText(error: unknown): string {
  if (!(error instanceof ApiError)) return CONNECT_FAILED
  if (error.code in TEXT) return TEXT[error.code]
  // A 413 without an error body is a reverse proxy's own limit.
  if (!error.code && error.status === 413) return "이미지가 너무 큽니다."
  return error.message
}
