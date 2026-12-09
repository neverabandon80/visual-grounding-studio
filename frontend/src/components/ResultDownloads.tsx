import { useState } from "react"
import { errorFrom, type GroundResult } from "@/api/client"
import type { Size } from "@/lib/boxes"
import { renderPng } from "@/lib/render"
import { DOWNLOAD_LABEL, downloadsFor, fileName, serverFile, type Download } from "@/lib/result"
import { appUrl } from "@/lib/settings"

export const FILE_EXPIRED = "결과 파일 보관 시간(1시간)이 지나 지워졌습니다. 다시 찾기를 눌러 주세요."

function save(blob: Blob, name: string) {
  const a = document.createElement("a")
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

/** The download buttons of a result. The result PNG and the JSON are made here (they never
 *  expire); cutout, alpha and mask are the server's files, kept for an hour. */
export function ResultDownloads({
  result,
  name,
  imageUrl,
  size,
  masks,
}: {
  result: GroundResult
  name: string
  imageUrl: string
  size: Size
  masks: (string | null)[][] | null
}) {
  const [making, setMaking] = useState<Download | null>(null)
  const [error, setError] = useState<string | null>(null)
  const kinds = downloadsFor(result)
  const onServer = kinds.filter((k) => serverFile(result, k))

  const get = async (kind: Download) => {
    setError(null)
    setMaking(kind)
    try {
      if (kind === "json") {
        save(new Blob([JSON.stringify(result, null, 2)], { type: "application/json" }), fileName(name, result.task, kind))
      } else if (kind === "png") {
        save(await renderPng(imageUrl, size, result, masks ?? []), fileName(name, result.task, kind))
      } else {
        let response: Response
        try {
          response = await fetch(appUrl(serverFile(result, kind)!), { cache: "no-store" })
        } catch {
          setError("서버에 연결하지 못했습니다.")
          return
        }
        if (response.status === 404) setError(FILE_EXPIRED)
        else if (!response.ok) setError((await errorFrom(response)).message)
        else save(await response.blob(), fileName(name, result.task, kind))
      }
    } finally {
      setMaking(null)
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {kinds.map((kind) => (
          <button
            key={kind}
            type="button"
            disabled={making !== null || (kind === "png" && masks === null)}
            onClick={() => get(kind)}
            className="min-h-11 rounded-lg border border-line bg-surface px-3.5 text-sm font-medium hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:text-text-2"
          >
            {making === kind ? "만드는 중…" : DOWNLOAD_LABEL[kind]}
          </button>
        ))}
      </div>
      {onServer.length > 0 && (
        <p className="text-[13px] text-text-2">
          {onServer.map((k) => DOWNLOAD_LABEL[k].replace(" 내려받기", "")).join("·")}는 1시간 뒤 서버에서 삭제됩니다.
        </p>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
