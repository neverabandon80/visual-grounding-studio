// The examples: each image under images/ with a 320px thumbnail under thumbs/ for the list and
// the cards. The list itself (EXAMPLES, CARDS) is plain data in list.ts, so the end-to-end tests
// read the same list. Sources and licenses are in NOTICE and the README, not on the screen.
import { EMPTY_INPUTS, type Box, type Inputs } from "@/lib/request"
import type { Task } from "@/lib/tasks"
import { CARDS, EXAMPLES, type Example } from "./list"

export { CARDS, EXAMPLES, type Example }

const IMAGES = import.meta.glob<string>("./images/*", { eager: true, query: "?url", import: "default" })
const THUMBS = import.meta.glob<string>("./thumbs/*", { eager: true, query: "?url", import: "default" })

export function exampleById(id: string): Example {
  return EXAMPLES.find((e) => e.id === id)!
}

export function examplesOf(task: Task): Example[] {
  return EXAMPLES.filter((e) => e.task === task)
}

export function imageUrl(e: Example): string | undefined {
  return IMAGES[`./images/${e.file}`]
}

export function thumbUrl(e: Example): string | undefined {
  return THUMBS[`./thumbs/${e.file.replace(/\.[^.]+$/, "")}.jpg`]
}

/** The task inputs an example fills (the rest as on a fresh page). */
export function inputsOf(e: Example): Inputs {
  return {
    ...EMPTY_INPUTS,
    query: e.query ?? "",
    categories: e.categories ? [...e.categories] : [],
    countMode: e.countMode ?? EMPTY_INPUTS.countMode,
    ocrMode: e.ocrMode ?? EMPTY_INPUTS.ocrMode,
    boxes: e.boxes ? e.boxes.map((b) => [...b] as Box) : [],
  }
}

/** What an example asks, as its card shows it. */
export function askText(e: Example): string {
  if (e.query) return e.query
  if (e.categories) return e.categories.join(", ")
  if (e.task === "ocr") return "모든 글자"
  if (e.boxes) return `기준 박스 ${e.boxes.length}개`
  return "입력 없음"
}
