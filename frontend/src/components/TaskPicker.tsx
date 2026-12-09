import { TASKS, taskInfo, type Task } from "@/lib/tasks"

const GROUPS = [
  { group: "position", title: "위치 · 개수 · 글자" },
  { group: "pixel", title: "픽셀 (마스크 · 오려 내기)" },
] as const

/** The nine tasks as one radio group in two rows; the chosen task's line is under them. */
export function TaskPicker({ task, onChange }: { task: Task; onChange: (task: Task) => void }) {
  return (
    <fieldset className="flex flex-col gap-2.5" aria-describedby="task-description">
      <legend className="mb-2 text-sm font-semibold">작업</legend>
      {GROUPS.map(({ group, title }) => (
        <div key={group} className="flex flex-col gap-1.5">
          <small className="text-xs text-text-2">{title}</small>
          <div className="flex flex-wrap gap-1.5">
            {TASKS.filter((t) => t.group === group).map((t) => (
              <label
                key={t.task}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-[#d6d6d0] bg-surface px-3 text-sm has-checked:border-[1.5px] has-checked:border-select has-checked:bg-select-soft has-checked:font-semibold has-checked:text-select has-focus-visible:ring-3 has-focus-visible:ring-ring/50 dark:border-line"
              >
                <input
                  type="radio"
                  name="task"
                  value={t.task}
                  checked={task === t.task}
                  onChange={() => onChange(t.task)}
                  className="sr-only"
                />
                {t.name} ({t.english})
              </label>
            ))}
          </div>
        </div>
      ))}
      <p id="task-description" className="text-[12.5px] text-text-2">
        {taskInfo(task).description}
      </p>
    </fieldset>
  )
}
