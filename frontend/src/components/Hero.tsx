import { healthBadge, type BadgeTone, type HealthState } from "@/lib/health"

const DOT: Record<BadgeTone, string> = {
  ok: "bg-[#5fc77a]",
  wait: "bg-hero-text",
  busy: "bg-mark",
  down: "bg-unselected",
}

/** Hero band: what the service does, its scope sentence and the model status. */
export function Hero({ health }: { health: HealthState }) {
  const badge = healthBadge(health)
  return (
    <header className="flex flex-col justify-between gap-6 rounded-2xl bg-hero px-7 py-6 text-white md:flex-row md:items-start">
      <div>
        <p className="mb-1.5 text-[13px] text-[#b9bdc4]">visualgrounding</p>
        <h1 className="mb-2 text-[26px] font-bold">문장으로 이미지 속 대상 찾기 · 오려 내기</h1>
        <p className="max-w-[760px] text-[14.5px] leading-relaxed text-hero-text">
          이미지에서 문장으로 대상을 찾아 위치(박스·점)와 마스크·오려 낸 이미지를 돌려줍니다. 개수
          세기와 글자 읽기도 하지만, 작은 대상이나 많은 대상, 한글 글자는 틀릴 수 있습니다. 영상
          파일은 넣을 수 없습니다. 문서 속 글자는 읽지만, 표나 문단을 나누어 정리하지는 않습니다.
        </p>
      </div>
      <div className="flex shrink-0 flex-col gap-2.5 md:items-end">
        <span
          role="status"
          className="inline-flex w-fit items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-[13px] font-semibold"
        >
          <i aria-hidden="true" className={`size-2 rounded-full ${DOT[badge.tone]}`} />
          {badge.text}
        </span>
      </div>
    </header>
  )
}
