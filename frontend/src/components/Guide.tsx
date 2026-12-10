import { useState, type ReactNode } from "react"
import { copyText } from "@/lib/copy"
import { settings } from "@/lib/settings"
import { TASKS } from "@/lib/tasks"

// Model time per task, measured on one RTX 3090 in December 2026 (eval/examples/run.py --repeat 3):
// median–max of the task's runs to 0.5 s, "약 N초" when the two match. The runs used the examples of
// that time (before 개수, 분할 and 매팅 got the egg and dog photos, and 여러 물체 its breakfast
// photo; its row came from a fruit plate with three categories), so the text says so.
const TIMES: readonly [string, string][] = [
  ["대상 찾기", "약 1.5초"],
  ["여러 물체", "약 3초"],
  ["점", "약 3초"],
  ["개수", "약 3.5초"],
  ["글자", "약 2초"],
  ["비슷한 것", "약 2초"],
  ["설명", "약 12초"],
  ["분할", "2.5–3초"],
  ["매팅", "2–2.5초"],
]

const LIMITS = [
  "영상 파일은 넣을 수 없습니다.",
  "문서 속 글자는 읽지만, 표나 문단을 나누어 정리하지는 않습니다.",
  "작은 대상: 멀리서 찍어 이미지에서 작게 보이는 대상은 빠질 수 있습니다.",
  "대상이 많을 때 개수: 수십 개가 넘으면 적게 셉니다.",
  "도면 기호: 도면 속 기호는 찾기·세기 모두 맞지 않을 때가 많습니다.",
  "특수 영상: 열화상 같은 특수 영상에서는 찾기와 개수가 실사보다 낮습니다.",
  '순서 지정 질의: "왼쪽에서 몇 번째" 같은 질의는 맞히지 못할 때가 많습니다.',
  "한글 글자: 가로로 크게 쓴 한글만 잘 읽습니다. 세로 글자, 작은 글자, 촘촘한 글자는 빠지거나 다르게 읽힐 수 있습니다. 크게 쓴 글자도 틀리게 읽거나 로마자로 나올 수 있습니다.",
  "설명: 문장 속 사람 수와 위치 관계(왼쪽·오른쪽, 앞·뒤)는 틀릴 수 있습니다.",
  "비슷한 것: 기준으로 그린 대상도 결과에 들어갑니다.",
]

function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group border-b border-line text-sm last:border-b-0">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold">
        <span aria-hidden="true" className="mr-2 text-xs text-text-2 transition-transform group-open:rotate-90">▶</span>
        {title}
      </summary>
      <div className="flex flex-col gap-2 pb-4 leading-relaxed text-text-2">{children}</div>
    </details>
  )
}

/** A command or address on its own line with a copy button. */
function Line({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 rounded-md bg-muted px-2.5 py-2 font-mono text-[13px] break-all text-foreground">{text}</code>
      <button
        type="button"
        aria-label={`${label} 복사`}
        onClick={async () => {
          await copyText(text)
          setCopied(true)
        }}
        className="min-h-11 shrink-0 rounded-lg px-2.5 text-xs hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        {copied ? "복사됨" : "복사"}
      </button>
    </div>
  )
}

function ClaudeCode() {
  const base = settings.publicUrl
  if (!base) return <p>MCP 주소가 설정되어 있지 않습니다.</p>
  const mcp = `${base}/mcp`
  return (
    <>
      <p>MCP 주소</p>
      <Line text={mcp} label="MCP 주소" />
      <p>
        한 번 연결하기(Claude Code 터미널). <code className="font-mono text-[13px]">--scope user</code>라 어느 폴더에서 연 세션에서도 보입니다. 이미 연결되어 있다면 다시 연결해야 새 도구 설명을 읽습니다.
      </p>
      <Line text={`claude mcp add --transport http --scope user visualgrounding ${mcp}`} label="claude mcp add 명령" />
      <ul className="list-disc pl-5">
        <li>
          내 PC의 이미지: 서버는 내 PC의 파일을 읽지 못합니다. Claude Code가 먼저{" "}
          <code className="font-mono text-[13px]">curl -F file=@&lt;경로&gt; {base}/api/v1/images</code>로 올려 image_id를 받은 뒤 도구를 부릅니다.
        </li>
        <li>업로드 명령은 실행 전에 승인을 묻습니다. 이미지를 이 서버로 보내도 될 때 승인합니다.</li>
        <li>이미지 경로는 붙여 넣지 말고 글자로 적으세요. 붙여 넣으면 이미지 첨부로 바뀌어 경로가 전달되지 않습니다.</li>
        <li>박스·점 결과 그림은 Claude Code 화면에서 보는 미리보기입니다. 파일로 받을 수 있는 것은 분할·매팅의 마스크와 오려 낸 이미지이고, 박스 결과 그림 파일은 이 화면의 "결과 PNG 내려받기"로 받습니다.</li>
        <li>결과 파일을 받을 때는 저장할 폴더를 요청에 적으세요. 적지 않으면 입력 사진과 같은 폴더에 저장될 수 있습니다.</li>
        <li>예: "~/photos/desk.jpg에서 공구를 모두 찾아 위치를 알려 줘", "~/photos/plant.jpg에서 화분을 오려 줘. 결과는 ~/vg_out에 저장해"</li>
        <li>결과 파일 링크는 1시간 뒤 사라집니다.</li>
      </ul>
    </>
  )
}

/** The folded guide under the examples: tasks, time, limits, Claude Code. */
export function Guide() {
  return (
    <section aria-label="안내" className="rounded-[14px] border border-line bg-surface px-[22px] py-2">
      <Fold title="작업별 설명">
        <dl className="flex flex-col gap-2">
          {TASKS.map((t) => (
            <div key={t.task}>
              <dt className="font-semibold text-foreground">
                {t.name} ({t.english})
              </dt>
              <dd>{t.detail}</dd>
            </div>
          ))}
        </dl>
      </Fold>
      <Fold title="처리 시간">
        <p>2026년 12월에 RTX 3090 한 장에서, 지금과 다른 예시 이미지로 3번씩 돌려 잰 모델 처리 시간입니다. 이미지와 찾은 수에 따라 달라지고, 다른 요청이 있으면 기다린 시간이 더해집니다.</p>
        <table className="w-fit text-left">
          <tbody>
            {TIMES.map(([name, time]) => (
              <tr key={name}>
                <th scope="row" className="pr-6 font-medium text-foreground">
                  {name}
                </th>
                <td className="font-mono">{time}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Fold>
      <Fold title="한계">
        <ul className="list-disc pl-5">
          {LIMITS.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </Fold>
      <Fold title="Claude Code에서 쓰기">
        <ClaudeCode />
      </Fold>
    </section>
  )
}
