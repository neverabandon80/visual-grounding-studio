import { useRef, useState, type PointerEvent } from "react"
import { boxOnScreen, toImageBox, type Point, type Size } from "@/lib/boxes"
import { BOXES_MAX, type Box } from "@/lib/request"

const pct = (v: number) => `${v * 100}%`

function Outline({ box, size, n }: { box: Box; size: Size; n?: number }) {
  const r = boxOnScreen(box, size)
  return (
    <div
      className="pointer-events-none absolute border-2 border-dashed border-mark bg-mark/10"
      style={{ left: pct(r.left), top: pct(r.top), width: pct(r.width), height: pct(r.height) }}
    >
      {n !== undefined && (
        <span className="absolute -top-px -left-px bg-mark px-1.5 font-mono text-xs font-semibold text-white">기준 {n}</span>
      )}
    </div>
  )
}

/** Drawing layer over ImageFrame for `similar`: drag to add a reference box (mouse or touch). */
export function BoxDrawer({
  size,
  boxes,
  disabled,
  onAdd,
}: {
  size: Size
  boxes: Box[]
  disabled: boolean
  onAdd: (box: Box) => void
}) {
  const layer = useRef<HTMLDivElement>(null)
  const [start, setStart] = useState<Point | null>(null)
  const [draft, setDraft] = useState<Box | null>(null)
  const full = boxes.length >= BOXES_MAX

  const boxTo = (e: PointerEvent) =>
    start && layer.current ? toImageBox(start, { x: e.clientX, y: e.clientY }, layer.current.getBoundingClientRect(), size) : null

  return (
    <div
      ref={layer}
      data-testid="box-layer"
      className={`absolute inset-0 touch-none ${disabled || full ? "" : "cursor-crosshair"}`}
      onPointerDown={(e) => {
        if (disabled || full || e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setStart({ x: e.clientX, y: e.clientY })
      }}
      onPointerMove={(e) => start && setDraft(boxTo(e))}
      onPointerUp={(e) => {
        const box = boxTo(e)
        setStart(null)
        setDraft(null)
        if (box) onAdd(box)
      }}
      onPointerCancel={() => {
        setStart(null)
        setDraft(null)
      }}
    >
      {boxes.map((b, i) => (
        <Outline key={i} box={b} size={size} n={i + 1} />
      ))}
      {draft && <Outline box={draft} size={size} />}
    </div>
  )
}

/** The reference boxes in the input panel, in original pixels, each with a remove button. */
export function BoxList({ boxes, onChange }: { boxes: Box[]; onChange: (boxes: Box[]) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold">기준 박스</span>
      <p className="text-[13px] text-text-2">
        오른쪽 이미지 위를 끌어 비슷한 것을 찾을 예시를 박스로 그립니다({boxes.length} / {BOXES_MAX}).
        {boxes.length >= BOXES_MAX && ` 기준 박스는 ${BOXES_MAX}개까지입니다.`}
      </p>
      {boxes.length > 0 && (
        <>
          <ol className="flex flex-col gap-1" aria-label="기준 박스 목록">
            {boxes.map((b, i) => (
              <li key={i} className="flex items-center justify-between gap-2 text-sm">
                <span className="font-mono">
                  {i + 1} [{b.join(", ")}]
                </span>
                <button
                  type="button"
                  aria-label={`기준 박스 ${i + 1} 지우기`}
                  onClick={() => onChange(boxes.filter((_, j) => j !== i))}
                  className="inline-flex size-11 items-center justify-center rounded-lg hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  ×
                </button>
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={() => onChange([])}
            className="min-h-11 w-fit rounded-lg border border-line px-3.5 text-sm hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            모두 지우기
          </button>
        </>
      )}
    </div>
  )
}
