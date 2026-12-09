// The example list (plain data, also read by the end-to-end tests). Each file is under images/
// with a thumbnail of the same name (.jpg) under thumbs/; width and height are the image's own.
// A task may have no example; the cards are at most three examples of different tasks.
import type { Box, Inputs } from "@/lib/request"
import type { Task } from "@/lib/tasks"

export interface Example {
  id: string
  task: Task
  /** The file name under images/ (and the name the upload gets). */
  file: string
  width: number
  height: number
  query?: string
  categories?: string[]
  countMode?: Inputs["countMode"]
  ocrMode?: Inputs["ocrMode"]
  boxes?: Box[]
}

export const EXAMPLES: readonly Example[] = [
  { id: "segment_tless_0090", task: "segment", file: "tless_0090.jpg", width: 2560, height: 1920, query: "흰색 부품" },
]

/** The first screen's cards (result panel empty); `field` is the second line before the task name. */
export const CARDS: readonly { id: string; field: string }[] = [{ id: "segment_tless_0090", field: "부품" }]
