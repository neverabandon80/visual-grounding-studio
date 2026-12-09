// The downloadable result PNG, drawn in the browser at the original resolution with the same
// drawing as the MCP picture (backend/app/services/render.py): colours by item, translucent masks,
// boxes, points and the item number at its first box or point. render.py draws on the image
// reduced to 1280px on the long side; here the line widths and sizes grow by the same factor so
// the picture looks the same, and coordinates stay in original pixels.
import type { GroundResult } from "@/api/client"
import type { Size } from "./boxes"

export const MAX_SIDE = 1280
export const MASK_OPACITY = 0.45
const BOX_WIDTH = 3
const POINT_RADIUS = 6
const POINT_EDGE = 2
const FONT_PX = 14
export const COLORS: readonly [number, number, number][] = [
  [230, 25, 75],
  [60, 180, 75],
  [0, 130, 200],
  [245, 130, 48],
  [145, 30, 180],
  [70, 240, 240],
  [240, 50, 230],
  [210, 245, 60],
]

export const rgb = ([r, g, b]: readonly number[]) => `rgb(${r}, ${g}, ${b})`

/** Item i's colour (in result order, repeating past eight): the screen overlay uses it too. */
export const itemColor = (item: number) => rgb(COLORS[item % COLORS.length])

/** Black or white, whichever reads on item i's colour (the screen's number badge). */
export function itemTextColor(item: number): string {
  const [r, g, b] = COLORS[item % COLORS.length]
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#000000" : "#ffffff"
}

export interface Plan {
  /** How much bigger than render.py's 1280px picture: line widths and sizes are multiplied by it. */
  k: number
  lineWidth: number
  radius: number
  edge: number
  font: number
  boxes: { item: number; x1: number; y1: number; x2: number; y2: number }[]
  points: { item: number; x: number; y: number }[]
  numbers: { item: number; text: string; x: number; y: number }[]
}

/** Where everything goes, in original pixels. */
export function drawPlan(result: GroundResult, size: Size): Plan {
  const k = Math.max(1, Math.max(size.width, size.height) / MAX_SIDE)
  const plan: Plan = {
    k,
    lineWidth: BOX_WIDTH * k,
    radius: POINT_RADIUS * k,
    edge: POINT_EDGE * k,
    font: FONT_PX * k,
    boxes: [],
    points: [],
    numbers: [],
  }
  result.items.forEach((it, item) => {
    const anchors: [number, number][] = []
    for (const [x1, y1, x2, y2] of it.boxes ?? []) {
      plan.boxes.push({ item, x1, y1, x2, y2 })
      anchors.push([x1, y1])
    }
    for (const [x, y] of it.points ?? []) {
      plan.points.push({ item, x, y })
      anchors.push([x + plan.radius, y - plan.radius])
    }
    if (anchors.length) plan.numbers.push({ item, text: String(item + 1), x: anchors[0][0], y: anchors[0][1] })
  })
  return plan
}

const load = (url: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`could not load ${url}`))
    img.src = url
  })

/** The result PNG. `imageUrl` is the uploaded file (the browser applies EXIF rotation, as the
 *  server did); `masks[i]` are item i's mask images (already fetched, so expiry does not matter). */
export async function renderPng(
  imageUrl: string,
  size: Size,
  result: GroundResult,
  masks: (string | null)[][],
): Promise<Blob> {
  const { width: W, height: H } = size
  const canvas = document.createElement("canvas")
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext("2d")!
  ctx.drawImage(await load(imageUrl), 0, 0, W, H)

  // A mask's grey value is the alpha of its colour, times MASK_OPACITY (render.py's paste).
  const layer = document.createElement("canvas")
  layer.width = W
  layer.height = H
  const lctx = layer.getContext("2d", { willReadFrequently: true })!
  for (const [i, urls] of masks.entries()) {
    const [r, g, b] = COLORS[i % COLORS.length]
    for (const url of urls) {
      if (!url) continue
      lctx.clearRect(0, 0, W, H)
      lctx.drawImage(await load(url), 0, 0, W, H)
      const data = lctx.getImageData(0, 0, W, H)
      const px = data.data
      for (let p = 0; p < px.length; p += 4) {
        const a = Math.round(px[p] * MASK_OPACITY)
        px[p] = r
        px[p + 1] = g
        px[p + 2] = b
        px[p + 3] = a
      }
      lctx.putImageData(data, 0, 0)
      ctx.drawImage(layer, 0, 0)
    }
  }

  const plan = drawPlan(result, size)
  // PIL draws the outline inside the box, so the stroke is inset by half its width.
  ctx.lineWidth = plan.lineWidth
  for (const b of plan.boxes) {
    const h = plan.lineWidth / 2
    ctx.strokeStyle = itemColor(b.item)
    ctx.strokeRect(b.x1 + h, b.y1 + h, b.x2 - b.x1 - plan.lineWidth, b.y2 - b.y1 - plan.lineWidth)
  }
  for (const p of plan.points) {
    ctx.beginPath()
    ctx.arc(p.x, p.y, plan.radius, 0, Math.PI * 2)
    ctx.fillStyle = itemColor(p.item)
    ctx.fill()
    ctx.lineWidth = plan.edge
    ctx.strokeStyle = "#ffffff"
    ctx.stroke()
  }
  ctx.font = `${plan.font}px "IBM Plex Mono", monospace`
  ctx.textBaseline = "top"
  const pad = 2 * plan.k
  for (const t of plan.numbers) {
    const w = ctx.measureText(t.text).width
    ctx.fillStyle = itemColor(t.item)
    ctx.fillRect(t.x - pad, t.y - pad, w + 2 * pad, plan.font + 2 * pad)
    ctx.fillStyle = "#ffffff"
    ctx.fillText(t.text, t.x, t.y)
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNG not made"))), "image/png"),
  )
}
