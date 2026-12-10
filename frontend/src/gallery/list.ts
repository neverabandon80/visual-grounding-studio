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
  { id: "refer_red_chairs", task: "refer", file: "wm_red_chairs.jpg", width: 2048, height: 1366, query: "가운데 빨간 의자" },
  { id: "detect_breakfast", task: "detect", file: "wp_breakfast.jpg", width: 2048, height: 1536, categories: ["바나나", "식빵", "소시지", "컵"] },
  { id: "point_apples", task: "point", file: "wm_apples_basket.jpg", width: 2048, height: 1781, categories: ["사과"] },
  { id: "count_eggs", task: "count", file: "wm_eggs.jpg", width: 2048, height: 1245, query: "달걀", countMode: "box" },
  { id: "ocr_caution_sign", task: "ocr", file: "wm_caution_sign.jpg", width: 2048, height: 1536, ocrMode: "all" },
  { id: "similar_screws", task: "similar", file: "wm_loose_screws.jpg", width: 2048, height: 1536, boxes: [[1884, 146, 1975, 237]] },
  { id: "caption_red_chairs", task: "caption", file: "wm_red_chairs.jpg", width: 2048, height: 1366 },
  { id: "segment_tless_0090", task: "segment", file: "tless_0090.jpg", width: 2560, height: 1920, query: "흰색 부품" },
  { id: "segment_dog", task: "segment", file: "wp_dog.jpg", width: 1536, height: 2048, query: "개" },
  { id: "matte_dog", task: "matte", file: "wp_dog.jpg", width: 1536, height: 2048, query: "개" },
  { id: "matte_plant", task: "matte", file: "wm_potted_plant.jpg", width: 2048, height: 1048, query: "화분의 식물" },
]

/** The first screen's cards (result panel empty); `field` is the second line before the task name. */
export const CARDS: readonly { id: string; field: string }[] = [
  { id: "refer_red_chairs", field: "가구" },
  { id: "matte_dog", field: "동물" },
  { id: "segment_tless_0090", field: "부품" },
]
