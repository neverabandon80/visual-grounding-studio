// The /ground request body from the screen's inputs. The rules mirror docs/openapi.yaml
// GroundRequest and backend/app/services/ground.py check_fields: only the fields the task uses,
// the required one present, no blank text. The e2e tests send every task through the real check.
import type { components } from "@/api/schema"
import { taskInfo, type Task } from "./tasks"

export type GroundRequest = components["schemas"]["GroundRequest"]
export type Box = [number, number, number, number]

export const QUERY_MAX = 300
export const CATEGORY_MAX = 60
export const CATEGORIES_MAX = 20
export const BOXES_MAX = 5

export interface Inputs {
  query: string
  categories: string[]
  /** What is typed in the category field and not yet a chip: sent with the chips on 찾기. */
  categoryText: string
  countMode: "box" | "point"
  ocrMode: "all" | "find"
  boxes: Box[]
}

export const EMPTY_INPUTS: Inputs = { query: "", categories: [], categoryText: "", countMode: "box", ocrMode: "all", boxes: [] }

/** Length as the server counts it (code points, not UTF-16 units). */
export function textLength(text: string): number {
  return [...text].length
}

/** Whether the task shows the sentence field (ocr only when finding given text). */
export function usesQuery(task: Task, inputs: Pick<Inputs, "ocrMode">): boolean {
  return taskInfo(task).input === "query" && (task !== "ocr" || inputs.ocrMode === "find")
}

export function queryLabel(task: Task): string {
  if (task === "count") return "개수를 셀 대상"
  if (task === "ocr") return "찾을 글자"
  return "찾을 대상"
}

export type Built = { body: GroundRequest; missing?: undefined } | { body?: undefined; missing: string }

/** The request, or why the 찾기 button is off. */
export function buildRequest(task: Task, imageId: string | null, inputs: Inputs): Built {
  if (!imageId) return { missing: "이미지를 넣어 주세요." }
  const body: GroundRequest = { image_id: imageId, task }
  const input = taskInfo(task).input
  if (usesQuery(task, inputs)) {
    const query = inputs.query.trim()
    if (!query) return { missing: task === "ocr" ? "찾을 글자를 적어 주세요." : `${queryLabel(task)}을 적어 주세요.` }
    if (textLength(query) > QUERY_MAX) return { missing: `문장은 ${QUERY_MAX}자까지입니다.` }
    body.query = query
  }
  if (task === "count") body.mode = inputs.countMode
  if (input === "categories") {
    const r = addCategories(inputs.categories, inputs.categoryText)
    if (r.error) return { missing: r.error }
    if (r.list.length === 0) return { missing: "범주를 하나 이상 넣어 주세요." }
    body.categories = r.list
  }
  if (input === "boxes") {
    if (inputs.boxes.length === 0) return { missing: "이미지 위에 기준 박스를 그려 주세요." }
    body.reference_boxes = inputs.boxes.map((b) => [...b])
  }
  return { body }
}

/** Add typed or pasted categories (comma separated): trimmed, blanks and repeats dropped. */
export function addCategories(list: string[], raw: string): { list: string[]; error?: string } {
  const next = [...list]
  for (const part of raw.split(/[,，]/)) {
    const name = part.trim()
    if (!name || next.includes(name)) continue
    if (textLength(name) > CATEGORY_MAX) return { list: next, error: `범주 하나는 ${CATEGORY_MAX}자까지입니다.` }
    if (next.length >= CATEGORIES_MAX) return { list: next, error: `범주는 ${CATEGORIES_MAX}개까지입니다.` }
    next.push(name)
  }
  return { list: next }
}
