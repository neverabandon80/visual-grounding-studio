import { useRef, useState, type DragEvent, type RefObject } from "react"
import type { ImageInfo } from "@/api/client"
import { ACCEPTED_TYPES, imageFile } from "@/lib/paste"

export interface Picked {
  file: File
  url: string
  info: ImageInfo
}

interface Props {
  image: Picked | null
  uploading: boolean
  expired: boolean
  error: string | null
  onFile: (file: File) => void
  onReupload: () => void
  changeRef: RefObject<HTMLButtonElement | null>
}

function size(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))}KB` : `${(bytes / 1024 / 1024).toFixed(1)}MB`
}

const SECONDARY =
  "min-h-11 shrink-0 rounded-lg border border-line bg-surface px-3.5 text-sm font-medium hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

/** The image field: drop here or pick a file (Ctrl+V anywhere is in Studio), then the image card. */
export function ImageInput({ image, uploading, expired, error, onFile, onReupload, changeRef }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    const file = imageFile(e.dataTransfer) ?? e.dataTransfer.files[0]
    if (file) onFile(file)
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold">이미지</span>
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_TYPES.join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) onFile(file)
        }}
      />
      <div
        data-testid="image-drop"
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={over ? "rounded-[10px] ring-2 ring-select" : undefined}
      >
        {image ? (
          <div className="flex items-center gap-3 rounded-[10px] border border-line p-2.5">
            <img src={image.url} alt="" className="size-14 shrink-0 rounded-md bg-muted object-cover" />
            <span className="flex min-w-0 flex-1 flex-col text-[13px] leading-snug">
              <b className="truncate font-semibold">{image.file.name}</b>
              <span className="font-mono text-text-2">
                {image.info.width}×{image.info.height} · {size(image.file.size)}
              </span>
              <span className="text-text-2">1시간 뒤 서버에서 삭제됩니다</span>
            </span>
            {expired && (
              <button type="button" className={SECONDARY} onClick={onReupload}>
                다시 올리기
              </button>
            )}
            <button type="button" ref={changeRef} className={SECONDARY} onClick={() => input.current?.click()}>
              바꾸기
            </button>
          </div>
        ) : (
          <div className="flex h-[150px] flex-col items-center justify-center gap-1.5 rounded-[10px] border-[1.5px] border-dashed border-[#bdbdb6] text-center text-sm text-text-2 dark:border-line">
            <span>
              이미지를 끌어 놓거나{" "}
              <button
                type="button"
                className="min-h-11 rounded-md px-1 font-semibold text-select underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                onClick={() => input.current?.click()}
              >
                파일 선택
              </button>{" "}
              · 붙여 넣기(Ctrl+V)
            </span>
            <small className="text-xs">JPEG · PNG · WebP</small>
          </div>
        )}
      </div>
      {uploading && <p className="text-[13px] text-text-2">올리는 중…</p>}
      {error && (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
