import { useState } from "react"
import { addCategories, CATEGORIES_MAX } from "@/lib/request"

/** Category chips: Enter or a comma adds what was typed; Enter on an empty field submits. An
 *  Enter that ends a Korean syllable (IME composition) only ends it. What is left typed is the
 *  caller's (`text`), so 찾기 can send it with the chips. */
export function CategoryField({
  value,
  onChange,
  text,
  onText,
}: {
  value: string[]
  onChange: (v: string[]) => void
  text: string
  onText: (t: string) => void
}) {
  const [error, setError] = useState<string | null>(null)

  const add = (raw: string) => {
    const r = addCategories(value, raw)
    onChange(r.list)
    setError(r.error ?? null)
    onText(r.error ? raw : "")
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="categories" className="text-sm font-semibold">
        찾을 범주
      </label>
      {value.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="넣은 범주">
          {value.map((c) => (
            <li
              key={c}
              className="inline-flex items-center gap-1 rounded-full border border-select bg-select-soft pl-3 text-sm text-select"
            >
              {c}
              <button
                type="button"
                aria-label={`${c} 빼기`}
                onClick={() => onChange(value.filter((x) => x !== c))}
                className="inline-flex size-11 items-center justify-center rounded-full focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        id="categories"
        type="text"
        value={text}
        placeholder="예) 사람, 자동차, 개"
        aria-describedby="categories-help"
        onChange={(e) => {
          const v = e.target.value
          if (/[,，]/.test(v)) add(v)
          else onText(v)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === "Enter" && text.trim()) {
            e.preventDefault()
            add(text)
          } else if (e.key === "Backspace" && !text && value.length > 0) {
            onChange(value.slice(0, -1))
          }
        }}
        className="min-h-11 rounded-[10px] border border-input bg-surface px-3 text-[15px] focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      />
      <div id="categories-help" className="text-xs text-text-2">
        {error ? (
          <span role="alert" className="text-destructive">
            {error}
          </span>
        ) : (
          <span>
            Enter나 쉼표로 하나씩 넣습니다 · <span className="font-mono">{value.length} / {CATEGORIES_MAX}</span>
          </span>
        )}
      </div>
    </div>
  )
}
