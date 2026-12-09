import type { GroundResult } from "@/api/client"
import { foundCount, timeText } from "@/lib/result"
import { taskInfo, type Task } from "@/lib/tasks"

/** 작업 · 찾은 개수 · 처리 시간 (the model's time; the wait under it from a second). */
export function StatTiles({ result }: { result: GroundResult }) {
  const time = timeText(result)
  const tiles: [string, string, string | null][] = [
    ["작업", taskInfo(result.task as Task).name, null],
    ["찾은 개수", String(foundCount(result)), null],
    ["처리 시간", time.main, time.waited],
  ]
  return (
    <dl className="grid grid-cols-3 gap-2">
      {tiles.map(([name, value, sub]) => (
        <div key={name} data-testid={`stat-${name}`} className="flex flex-col-reverse gap-0.5 rounded-[10px] border border-line px-3 py-2.5">
          <dt className="text-xs text-text-2">{name}</dt>
          <dd className="flex flex-col">
            <span className="font-mono text-lg font-semibold">{value}</span>
            {sub && <span className="font-mono text-xs text-text-2">{sub}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
