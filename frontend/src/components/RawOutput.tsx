import type { GroundResult } from "@/api/client"

/** The folded "모델에 들어간 프롬프트 · 원본 출력"; open from the start when the output was not ok. */
export function RawOutput({ result }: { result: GroundResult }) {
  return (
    <details open={result.status !== "ok"} className="rounded-[10px] border border-line px-3 py-2 text-sm">
      <summary className="min-h-11 cursor-pointer content-center font-semibold">모델에 들어간 프롬프트 · 원본 출력</summary>
      <div className="flex flex-col gap-2 pb-1">
        <span className="text-xs text-text-2">프롬프트</span>
        <pre data-testid="prompt-used" className="max-h-40 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-all">
          {result.prompt_used}
        </pre>
        <span className="text-xs text-text-2">원본 출력</span>
        <pre data-testid="raw-output" className="max-h-60 overflow-auto rounded-md bg-muted p-2 font-mono text-xs whitespace-pre-wrap break-all">
          {result.raw_output}
        </pre>
      </div>
    </details>
  )
}
