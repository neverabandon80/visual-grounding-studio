// Status badge text for the hero band, from GET /health.
import type { Health } from "@/api/client"

export type HealthState = Health | null | "error"
export type BadgeTone = "ok" | "wait" | "busy" | "down"

/** null = no answer yet, "error" = no usable answer (connection failed, not JSON). */
export function healthBadge(health: HealthState): { text: string; tone: BadgeTone } {
  if (health === null) return { text: "상태 확인 중", tone: "wait" }
  if (health === "error") return { text: "서버에 연결하지 못함", tone: "down" }
  if (health.model === "loaded") {
    return { text: `모델 준비됨 · 대기 ${health.queue_length ?? 0}건`, tone: "ok" }
  }
  if (health.model === "loading") return { text: "모델 불러오는 중", tone: "busy" }
  return { text: "모델 서버 점검 중", tone: "down" }
}
