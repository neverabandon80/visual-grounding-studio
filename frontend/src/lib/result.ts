// What the result panel shows for a GroundResult (openapi): shapes in order, the found count, the
// time, the views of segment and matte, the download buttons and their file names.
import type { GroundResult } from "@/api/client"
import type { Task } from "./tasks"

export interface Shape {
  /** 1-based, in result order (items, then each item's boxes, then its points). */
  n: number
  item: number
  kind: "box" | "point"
  coords: number[]
  label: string
}

/** What is lit: one shape (a list row or the shape itself), or every shape of an item (its header). */
export type Highlight = { shape: number } | { item: number } | null

export const isLit = (h: Highlight, s: Shape) => h !== null && ("item" in h ? h.item === s.item : h.shape === s.n)

export function shapesOf(result: GroundResult): Shape[] {
  const out: Shape[] = []
  result.items.forEach((it, item) => {
    for (const coords of it.boxes ?? []) out.push({ n: out.length + 1, item, kind: "box", coords, label: it.label })
    for (const coords of it.points ?? []) out.push({ n: out.length + 1, item, kind: "point", coords, label: it.label })
  })
  return out
}

/** 찾은 개수: count's own number, otherwise the boxes and points. */
export function foundCount(result: GroundResult): number {
  if (!result.found) return 0
  return result.task === "count" && result.count !== undefined ? result.count : shapesOf(result).length
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}초`

/** 처리 시간: the model time large, the wait under it when it was a second or more. */
export function timeText(result: GroundResult): { main: string; waited: string | null } {
  const waited = result.waited_ms ?? 0
  return { main: seconds(result.elapsed_ms), waited: waited >= 1000 ? `+ 대기 ${seconds(waited)}` : null }
}

/** The coordinate basis in the list header. */
export function coordsHeader(shapes: Shape[]): string {
  const box = shapes.some((s) => s.kind === "box")
  const point = shapes.some((s) => s.kind === "point")
  if (box && point) return "원본 픽셀 · 박스 [x1, y1, x2, y2] · 점 [x, y]"
  return point ? "원본 픽셀 [x, y]" : "원본 픽셀 [x1, y1, x2, y2]"
}

export type View = "overlay" | "binary" | "cutout" | "green" | "alpha"

export const VIEWS: Partial<Record<Task, readonly { value: View; label: string }[]>> = {
  segment: [
    { value: "overlay", label: "겹쳐 보기" },
    { value: "binary", label: "이진 마스크" },
    { value: "cutout", label: "오려 낸 이미지" },
  ],
  matte: [
    { value: "cutout", label: "오려 낸 이미지" },
    { value: "green", label: "초록 배경" },
    { value: "overlay", label: "겹쳐 보기" },
    { value: "alpha", label: "알파" },
  ],
}

/** The first view of a result: matte opens on the cutout, everything else on the overlay. */
export function defaultView(result: GroundResult): View {
  return VIEWS[result.task as Task]?.[0].value ?? "overlay"
}

export type Download = "png" | "mask" | "cutout" | "alpha" | "json"

export const DOWNLOAD_LABEL: Record<Download, string> = {
  png: "결과 PNG 내려받기",
  mask: "이진 마스크 PNG 내려받기",
  cutout: "오려 낸 PNG 내려받기",
  alpha: "알파 PNG 내려받기",
  json: "JSON 내려받기",
}

/** The buttons a result gets. Without items only the JSON is worth having. */
export function downloadsFor(result: GroundResult): Download[] {
  if (!result.found || result.status === "invalid_output") return ["json"]
  const files = result.files ? true : false
  if (result.task === "matte") return files ? ["cutout", "alpha", "json"] : ["json"]
  if (result.task === "segment") return files ? ["png", "mask", "cutout", "json"] : ["png", "json"]
  return ["png", "json"]
}

/** The server file behind a download, or null for those the screen makes. */
export function serverFile(result: GroundResult, kind: Download): string | null {
  if (kind === "cutout") return result.files?.cutout_url ?? null
  if (kind === "alpha" || kind === "mask") return result.files?.alpha_url ?? null
  return null
}

/** `photo.jpg` + matte cutout -> `photo_matte_cutout.png`. */
export function fileName(original: string, task: string, kind: Download): string {
  const stem = original.replace(/\.[^.]*$/, "") || "image"
  if (kind === "json") return `${stem}_${task}.json`
  if (kind === "png") return `${stem}_${task}.png`
  return `${stem}_${task}_${kind}.png`
}
