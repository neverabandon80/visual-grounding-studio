/** A row of radio buttons styled as segments (count: 박스/점, ocr: 모든 글자/글자 찾기). */
export function Choice<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string
  name: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <label
            key={o.value}
            className="inline-flex min-h-11 cursor-pointer items-center rounded-[10px] border border-[#d6d6d0] px-3.5 text-sm has-checked:border-[1.5px] has-checked:border-select has-checked:bg-select-soft has-checked:font-semibold has-checked:text-select has-focus-visible:ring-3 has-focus-visible:ring-ring/50 dark:border-line"
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
