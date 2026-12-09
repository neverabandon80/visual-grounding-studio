// Reference boxes for `similar`: a drag on the shown image becomes original pixels.
// The image frame has the server's aspect ratio and the image fills it, so the frame's rectangle
// is the image. The server's width and height are after EXIF rotation, as <img> shows it.
import type { Box } from "./request"

/** A drag shorter than this (shown pixels) on either side is a click, not a box. */
export const MIN_DRAG_PX = 8

export interface Point {
  x: number
  y: number
}

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** The drag from `a` to `b` (client coordinates, either direction) in original pixels, or null. */
export function toImageBox(a: Point, b: Point, rect: Rect, image: Size): Box | null {
  const x = [a.x, b.x].map((v) => clamp(v - rect.left, 0, rect.width))
  const y = [a.y, b.y].map((v) => clamp(v - rect.top, 0, rect.height))
  if (Math.abs(x[1] - x[0]) < MIN_DRAG_PX || Math.abs(y[1] - y[0]) < MIN_DRAG_PX) return null
  const sx = image.width / rect.width
  const sy = image.height / rect.height
  const [x1, x2] = ordered(x.map((v) => Math.round(v * sx)), image.width)
  const [y1, y2] = ordered(y.map((v) => Math.round(v * sy)), image.height)
  return [x1, y1, x2, y2]
}

/** Low then high, at least one pixel apart, inside [0, max]. */
function ordered([p, q]: number[], max: number): [number, number] {
  let lo = Math.min(p, q)
  let hi = Math.max(p, q)
  if (hi === lo) {
    if (hi < max) hi += 1
    else lo -= 1
  }
  return [lo, hi]
}

/** Where a box in original pixels sits on the shown image, as fractions of the frame. */
export function boxOnScreen(box: Box, image: Size): { left: number; top: number; width: number; height: number } {
  return {
    left: box[0] / image.width,
    top: box[1] / image.height,
    width: (box[2] - box[0]) / image.width,
    height: (box[3] - box[1]) / image.height,
  }
}
