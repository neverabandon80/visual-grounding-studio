import type { GroundResult } from "@/api/client"
import type { Size } from "@/lib/boxes"
import { itemColor, itemTextColor } from "@/lib/render"
import { appUrl } from "@/lib/settings"
import { isLit, type Highlight, type Shape, type View } from "@/lib/result"

const pct = (v: number, of: number) => `${(v / of) * 100}%`

// While one shape or item is lit, the others keep their colour and fade.
const FADED = 0.35

const CHECKER = {
  backgroundImage: "repeating-conic-gradient(#d6d6d0 0 25%, #ffffff 0 50%)",
  backgroundSize: "16px 16px",
}

/** The result layers over ImageFrame. Everything is placed in fractions of the frame (which is the
 *  image), so a resized window needs no recalculation: masks are the server's grey PNGs used as
 *  CSS luminance masks at 100% of the frame, boxes and points an SVG in percent units whose line
 *  widths stay in screen pixels. Shapes and masks take their item's colour, the same as the
 *  result PNG (lib/render.ts). Cutout and alpha views show the server file and no shapes. */
export function ResultCanvas({
  result,
  size,
  shapes,
  view,
  masks,
  highlight,
  onHighlight,
}: {
  result: GroundResult
  size: Size
  shapes: Shape[]
  view: View
  masks: (string | null)[][] | null
  highlight: Highlight
  onHighlight: (h: Highlight) => void
}) {
  const file = (url: string | undefined) => (url ? appUrl(url) : undefined)
  if (view === "cutout" || view === "green") {
    return (
      <div data-testid="result-view" data-view={view} className="absolute inset-0" style={view === "green" ? { background: "#00b140" } : CHECKER}>
        <img src={file(result.files?.cutout_url)} alt="오려 낸 이미지" className="block size-full" draggable={false} />
      </div>
    )
  }
  if (view === "binary" || view === "alpha") {
    return (
      <div data-testid="result-view" data-view={view} className="absolute inset-0 bg-black">
        <img src={file(result.files?.alpha_url)} alt={view === "binary" ? "이진 마스크" : "알파"} className="block size-full" draggable={false} />
      </div>
    )
  }

  const anyLit = highlight !== null
  // A mask pairs with its item's box in the same position (openapi Item.mask_urls).
  const boxShapes = (item: number) => shapes.filter((s) => s.item === item && s.kind === "box")
  const bigFirst = [...shapes].sort((a, b) => area(b) - area(a))
  const lit = shapes.filter((s) => isLit(highlight, s))

  return (
    <div data-testid="result-view" data-view="overlay" className="absolute inset-0">
      {masks?.map((urls, item) =>
        urls.map((url, j) => {
          const s = boxShapes(item)[j]
          const on = s ? isLit(highlight, s) : false
          return (
            url && (
              <div
                key={`${item}-${j}`}
                data-testid="mask"
                className="pointer-events-none absolute inset-0"
                style={{
                  background: itemColor(item),
                  maskImage: `url(${url})`,
                  maskMode: "luminance",
                  maskSize: "100% 100%",
                  opacity: anyLit ? (on ? 0.6 : 0.15) : 0.45,
                }}
              />
            )
          )
        }),
      )}
      <svg className="absolute inset-0 size-full overflow-visible">
        {bigFirst.map((s) => {
          const on = isLit(highlight, s)
          const enter = () => onHighlight({ shape: s.n })
          const leave = () => onHighlight(null)
          const title = <title>{`${s.n}. ${s.label} [${s.coords.join(", ")}]`}</title>
          if (s.kind === "box") {
            const [x1, y1, x2, y2] = s.coords
            return (
              <rect
                key={s.n}
                data-testid="shape"
                data-n={s.n}
                data-lit={on || undefined}
                x={pct(x1, size.width)}
                y={pct(y1, size.height)}
                width={pct(x2 - x1, size.width)}
                height={pct(y2 - y1, size.height)}
                fill="transparent"
                pointerEvents="all"
                stroke={itemColor(s.item)}
                strokeWidth={on ? 3 : 2}
                opacity={anyLit && !on ? FADED : 1}
                onPointerEnter={enter}
                onPointerLeave={leave}
              >
                {title}
              </rect>
            )
          }
          const [x, y] = s.coords
          return (
            <circle
              key={s.n}
              data-testid="shape"
              data-n={s.n}
              data-lit={on || undefined}
              cx={pct(x, size.width)}
              cy={pct(y, size.height)}
              r={on ? 8 : 6}
              fill={itemColor(s.item)}
              opacity={anyLit && !on ? FADED : 1}
              stroke="#ffffff"
              strokeWidth={2}
              onPointerEnter={enter}
              onPointerLeave={leave}
            >
              {title}
            </circle>
          )
        })}
      </svg>
      {lit.map((s) => (
        <span
          key={s.n}
          data-testid="shape-number"
          className="pointer-events-none absolute px-1.5 font-mono text-xs font-semibold"
          style={{
            background: itemColor(s.item),
            color: itemTextColor(s.item),
            left: pct(s.coords[0], size.width),
            top: pct(s.coords[1], size.height),
            transform: s.kind === "point" ? "translate(8px, -100%)" : undefined,
          }}
        >
          {s.n}
        </span>
      ))}
    </div>
  )
}

function area(s: Shape): number {
  if (s.kind === "point") return 0
  const [x1, y1, x2, y2] = s.coords
  return (x2 - x1) * (y2 - y1)
}
