import { useEffect, useState } from "react"
import { getHealth } from "@/api/client"
import { Guide } from "@/components/Guide"
import { Hero } from "@/components/Hero"
import { KnowFirst } from "@/components/KnowFirst"
import type { HealthState } from "@/lib/health"
import { Studio } from "@/pages/Studio"

// Often enough for the badge to follow a model reload soon.
const HEALTH_EVERY_MS = 15_000

/** App frame: hero band, 알아 두실 것, the Studio page and the folded guide. */
export default function App() {
  const [health, setHealth] = useState<HealthState>(null)

  useEffect(() => {
    let alive = true
    const load = () =>
      getHealth().then(
        (h) => alive && setHealth(h),
        () => alive && setHealth("error"),
      )
    load()
    const timer = setInterval(load, HEALTH_EVERY_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-5 px-6 pt-5 pb-12">
      <Hero health={health} />
      <KnowFirst />
      <main>
        <Studio />
      </main>
      <Guide />
      <p className="text-center text-[13px] text-text-2">예시는 기능 소개용이며 정확도 측정 결과가 아닙니다.</p>
    </div>
  )
}
