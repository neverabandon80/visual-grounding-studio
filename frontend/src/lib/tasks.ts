// The nine tasks as the screen shows them (openapi GroundRequest.task).
import type { components } from "@/api/schema"

export type Task = components["schemas"]["GroundRequest"]["task"]

/** What the task asks for on the screen: a sentence, category chips, reference boxes or nothing. */
export type TaskInput = "query" | "categories" | "boxes" | "none"

export interface TaskInfo {
  task: Task
  name: string
  english: string
  description: string
  /** The longer text of the guide "작업별 설명". */
  detail: string
  group: "position" | "pixel"
  input: TaskInput
}

export const TASKS: readonly TaskInfo[] = [
  {
    task: "refer",
    name: "대상 찾기",
    english: "Referring",
    description: "문장으로 말한 대상 하나를 박스로 찾습니다. 예: 빨간 모자를 쓴 사람",
    detail:
      "문장으로 말한 대상을 박스로 찾습니다. 한 대상을 가리키는 문장에 맞지만, 문장에 맞는 대상이 여럿이면 여럿을 찾기도 합니다. 예: 문 옆에 선 빨간 자동차",
    group: "position",
    input: "query",
  },
  {
    task: "detect",
    name: "여러 물체",
    english: "Detection",
    description: "입력한 종류의 물체를 모두 찾습니다. 예: 사람, 자동차, 개",
    detail:
      "입력한 범주마다 해당하는 물체를 모두 박스로 찾습니다. 범주는 1–20개, 하나에 60자까지입니다. 예: 드라이버, 렌치",
    group: "position",
    input: "categories",
  },
  {
    task: "point",
    name: "점",
    english: "Pointing",
    description: "대상마다 점 하나로 위치를 찍습니다.",
    detail:
      "대상마다 점 하나로 위치만 찍습니다. 개수를 따로 크게 보여 주지는 않습니다. 예: 화분",
    group: "position",
    input: "categories",
  },
  {
    task: "count",
    name: "개수",
    english: "Counting",
    description: "대상이 몇 개인지 셉니다.",
    detail:
      "대상이 몇 개인지 세어 \"N개\"를 크게 보여 줍니다. 위치 표시는 박스와 점 중에서 고릅니다. 예: 주차된 자동차",
    group: "position",
    input: "query",
  },
  {
    task: "ocr",
    name: "글자",
    english: "OCR",
    description: "이미지 속 글자를 읽고 위치를 표시합니다.",
    detail:
      "\"모든 글자\"는 이미지 속 글자를 읽어 위치와 함께 보여 줍니다. \"글자 찾기\"는 적은 글자가 있는 곳을 찾습니다. 찾을 글자는 이미지에 적힌 그대로 쓰세요. 예: COFFEE",
    group: "position",
    input: "query",
  },
  {
    task: "similar",
    name: "비슷한 것",
    english: "Similar",
    description: "이미지에 박스로 예시를 그리면 비슷한 것을 모두 찾습니다.",
    detail:
      "결과 칸의 이미지 위에 기준 박스를 1–5개 그리면, 그것과 비슷한 물체를 모두 찾습니다. 예: 나사 하나에 기준 박스 그리기",
    group: "position",
    input: "boxes",
  },
  {
    task: "caption",
    name: "설명",
    english: "Captioning",
    description: "사진을 한국어 문장으로 설명하고, 문장 속 대상을 표시합니다.",
    detail:
      "사진을 한국어 문장으로 설명하고, 문장에 나온 대상을 박스로 표시합니다. 입력은 없고 약 12초 걸립니다.",
    group: "position",
    input: "none",
  },
  {
    task: "segment",
    name: "분할",
    english: "Segmentation",
    description: "대상을 모양 그대로 칠해 영역을 나눕니다.",
    detail:
      "문장으로 말한 대상을 모양 그대로 칠해 영역을 나눕니다. 예: 지게차",
    group: "pixel",
    input: "query",
  },
  {
    task: "matte",
    name: "매팅",
    english: "Matting",
    description: "머리카락 같은 경계까지 살려 대상만 오려 냅니다.",
    detail:
      "머리카락 같은 경계까지 살려 대상만 오려 냅니다(투명 배경 PNG). 예: 화분의 식물",
    group: "pixel",
    input: "query",
  },
]

export const DEFAULT_TASK: Task = "refer"

export function taskInfo(task: Task): TaskInfo {
  return TASKS.find((t) => t.task === task)!
}
