import { askText, CARDS, exampleById, examplesOf, thumbUrl, type Example } from "@/gallery/examples"
import { taskInfo, type Task } from "@/lib/tasks"

const PICK =
  "flex min-h-11 flex-col overflow-hidden rounded-[10px] border border-line bg-surface text-left hover:border-select focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"

/** One example as a button: thumbnail, what it asks, and an optional second line. */
function Pick({ example, note, disabled, onPick }: { example: Example; note?: string; disabled: boolean; onPick: (e: Example) => void }) {
  return (
    <button type="button" data-example={example.id} disabled={disabled} onClick={() => onPick(example)} className={PICK}>
      <img src={thumbUrl(example)} alt="" className="aspect-[4/3] w-full bg-muted object-cover" />
      <span className="flex flex-col gap-0.5 px-3 py-2 text-[13px] leading-snug">
        <b className="font-semibold">{askText(example)}</b>
        {note && <span className="text-text-2">{note}</span>}
      </span>
    </button>
  )
}

/** The first screen's cards in the empty result panel: fill like the list does. */
export function ExampleCards({ disabled, onPick }: { disabled: boolean; onPick: (e: Example) => void }) {
  if (CARDS.length === 0) return null
  return (
    <div role="group" aria-label="처음 예시" className="grid grid-cols-3 gap-3">
      {CARDS.map((c) => {
        const e = exampleById(c.id)
        return <Pick key={c.id} example={e} note={`${c.field} · ${taskInfo(e.task).name}`} disabled={disabled} onPick={onPick} />
      })}
    </div>
  )
}

/** The examples of the chosen task under the two panels (no source names on screen). */
export function ExampleList({ task, disabled, onPick }: { task: Task; disabled: boolean; onPick: (e: Example) => void }) {
  const examples = examplesOf(task)
  return (
    <section aria-label="예시" className="mt-5 flex flex-col gap-3 rounded-[14px] border border-line bg-surface px-[22px] py-5">
      <h2 className="text-sm font-semibold">예시 · {taskInfo(task).name}</h2>
      {examples.length === 0 ? (
        <p className="text-[13px] text-text-2">이 작업의 예시는 아직 없습니다.</p>
      ) : (
        <>
          <p className="text-[13px] text-text-2">누르면 이미지·작업·질의가 채워집니다. 결과는 "찾기"를 눌러야 나옵니다.</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {examples.map((e) => (
              <Pick key={e.id} example={e} disabled={disabled} onPick={onPick} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}
