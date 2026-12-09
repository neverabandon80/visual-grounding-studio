import type { ReactNode } from "react"
import type { Size } from "@/lib/boxes"

/** The uploaded image in the result panel. The frame has the server's aspect ratio (after EXIF
 *  rotation) and the image fills it, so the frame's rectangle is the image: layers on top
 *  (reference boxes, the result) use fractions of it. */
export function ImageFrame({
  url,
  size,
  width,
  children,
}: {
  url: string
  size: Size
  /** CSS width; by default the panel width, at most 70% of the window height tall. */
  width?: string
  children?: ReactNode
}) {
  const ratio = size.width / size.height
  return (
    <div
      data-testid="image-frame"
      className="relative mx-auto overflow-hidden rounded-[10px] bg-muted"
      style={{ aspectRatio: `${size.width} / ${size.height}`, width: width ?? `min(100%, calc(70vh * ${ratio}))` }}
    >
      <img src={url} alt="올린 이미지" className="absolute inset-0 block size-full select-none" draggable={false} />
      {children}
    </div>
  )
}
