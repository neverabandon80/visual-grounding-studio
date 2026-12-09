import { QUERY_MAX, textLength } from "@/lib/request"

/** The sentence field. Enter submits the form; the counter counts as the server does. */
export function QueryField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const length = textLength(value)
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="query" className="text-sm font-semibold">
        {label}
      </label>
      <input
        id="query"
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={length > QUERY_MAX || undefined}
        aria-describedby="query-count"
        className="min-h-11 rounded-[10px] border border-input bg-surface px-3 text-[15px] focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none aria-invalid:border-destructive"
      />
      <div className="flex justify-between text-xs text-text-2">
        <span>한국어 · 영어 모두 됩니다</span>
        <span id="query-count" className={`font-mono ${length > QUERY_MAX ? "text-destructive" : ""}`}>
          {length} / {QUERY_MAX}
        </span>
      </div>
    </div>
  )
}
