import { useEffect, useRef, type ReactNode, type RefObject } from "react"

/** 크게 보기: a modal dialog fitting the image to the window, a small image enlarged too. Esc and
 *  the backdrop close it like 닫기; the focus goes to 닫기 on open and back to `opener` on close. */
export function ImageViewer({
  open,
  onClose,
  opener,
  toolbar,
  children,
}: {
  open: boolean
  onClose: () => void
  opener: RefObject<HTMLButtonElement | null>
  toolbar?: ReactNode
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const close = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const d = dialog.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      close.current?.focus()
    } else if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog
      ref={dialog}
      aria-label="크게 보기"
      onClose={() => {
        onClose()
        opener.current?.focus()
      }}
      onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
      className="m-auto max-h-none max-w-none rounded-[14px] bg-surface p-0 text-text backdrop:bg-black/70"
    >
      {open && (
        <div className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <h2 className="pb-2.5 text-sm font-semibold">크게 보기</h2>
              {toolbar}
            </div>
            <button
              ref={close}
              type="button"
              onClick={() => dialog.current?.close()}
              className="min-h-11 rounded-lg border border-line px-3.5 text-sm font-medium hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              닫기 (Esc)
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  )
}
