import { useEffect, useRef, useState } from "react"
import type { GroundResult } from "@/api/client"
import { copyText } from "@/lib/copy"
import { itemColor } from "@/lib/render"
import { coordsHeader, isLit, type Highlight, type Shape } from "@/lib/result"

/** The item's colour, as on the image (a legend). */
const Swatch = ({ item }: { item: number }) => (
  <span data-testid="swatch" aria-hidden className="size-3 shrink-0 self-center rounded-[3px]" style={{ background: itemColor(item) }} />
)

/** The result list: labels first, coordinates small, one copy button per shape. Rows and shapes
 *  light each other (Highlight); a shape lit on the image scrolls its row into the list's view.
 *  An item with a single shape (a refer box, most ocr words) is one row, its label in the row. */
export function ResultList({
  result,
  shapes,
  highlight,
  onHighlight,
}: {
  result: GroundResult
  shapes: Shape[]
  highlight: Highlight
  onHighlight: (h: Highlight) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState<number | null>(null)

  useEffect(() => {
    if (!highlight || !("shape" in highlight) || !box.current) return
    const row = box.current.querySelector<HTMLElement>(`[data-n="${highlight.shape}"]`)
    if (!row) return
    const list = box.current
    const top = row.offsetTop // the list is the row's offset parent (relative)
    if (top < list.scrollTop) list.scrollTop = top
    else if (top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + row.offsetHeight - list.clientHeight
  }, [highlight])

  useEffect(() => {
    if (copied === null) return
    const t = setTimeout(() => setCopied(null), 1500)
    return () => clearTimeout(t)
  }, [copied])

  if (shapes.length === 0) return null

  /** One shape's row: its number (or, alone in its item, the item's colour and label), coordinates, copy. */
  const row = (s: Shape, alone: boolean) => {
    const on = isLit(highlight, s)
    return (
      <li
        key={s.n}
        data-testid="result-row"
        data-n={s.n}
        data-lit={on || undefined}
        className={`flex items-center gap-3 px-3 ${on ? "bg-select-soft" : ""}`}
        onPointerEnter={() => onHighlight({ shape: s.n })}
        onPointerLeave={() => onHighlight(null)}
        onFocus={() => onHighlight({ shape: s.n })}
        onBlur={() => onHighlight(null)}
      >
        <span className={`w-8 shrink-0 font-mono text-xs ${on ? "font-semibold text-select" : "text-text-2"}`}>{s.n}</span>
        {alone && (
          <>
            <Swatch item={s.item} />
            <span className="min-w-0 shrink text-sm font-semibold break-words whitespace-pre-wrap">{s.label}</span>
          </>
        )}
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-text-2">[{s.coords.join(", ")}]</span>
        <button
          type="button"
          aria-label={`${s.n}번 좌표 복사`}
          onClick={async () => {
            await copyText(`[${s.coords.join(", ")}]`)
            setCopied(s.n)
          }}
          className="min-h-11 shrink-0 rounded-lg px-2.5 text-xs text-text-2 hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          {copied === s.n ? "복사됨" : "좌표 복사"}
        </button>
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">
        찾은 위치 <span className="font-normal text-text-2">· {coordsHeader(shapes)}</span>
      </h3>
      <div ref={box} className="relative max-h-[70vh] overflow-y-auto rounded-[10px] border border-line">
        <ul aria-label="결과 목록">
          {result.items.map((it, item) => {
            const rows = shapes.filter((s) => s.item === item)
            if (rows.length === 0) return null
            if (rows.length === 1)
              return (
                <li key={item} className="border-b border-line last:border-b-0">
                  <ol>{row(rows[0], true)}</ol>
                </li>
              )
            return (
              <li key={item} className="border-b border-line last:border-b-0">
                <div
                  data-testid="item-header"
                  className="flex items-baseline gap-2 bg-muted px-3 py-2 text-sm font-semibold"
                  onPointerEnter={() => onHighlight({ item })}
                  onPointerLeave={() => onHighlight(null)}
                >
                  <Swatch item={item} />
                  <span className="break-words whitespace-pre-wrap">{it.label}</span>
                  <span className="font-mono text-xs font-normal text-text-2">· {rows.length}</span>
                </div>
                <ol>{rows.map((s) => row(s, false))}</ol>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
