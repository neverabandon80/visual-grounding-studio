import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { ApiError, getHealth, ground, uploadImage, type GroundResult } from "@/api/client"
import { BoxDrawer, BoxList } from "@/components/BoxDrawer"
import { CategoryField } from "@/components/CategoryField"
import { Choice } from "@/components/Choice"
import { ExampleCards, ExampleList } from "@/components/ExampleList"
import { ImageFrame } from "@/components/ImageFrame"
import { ImageInput, type Picked } from "@/components/ImageInput"
import { ImageViewer } from "@/components/ImageViewer"
import { QueryField } from "@/components/QueryField"
import { RawOutput } from "@/components/RawOutput"
import { ResultCanvas } from "@/components/ResultCanvas"
import { ResultDownloads } from "@/components/ResultDownloads"
import { ResultList } from "@/components/ResultList"
import { StatTiles } from "@/components/StatTiles"
import { TaskPicker } from "@/components/TaskPicker"
import { imageUrl, inputsOf, type Example } from "@/gallery/examples"
import { errorText, MEDIA_ONLY } from "@/lib/errors"
import { ACCEPTED_TYPES, imageFile, isTextField, pasteAction } from "@/lib/paste"
import { buildRequest, EMPTY_INPUTS, queryLabel, usesQuery, type Inputs } from "@/lib/request"
import { defaultView, shapesOf, VIEWS, type Highlight, type View } from "@/lib/result"
import { appUrl } from "@/lib/settings"
import { DEFAULT_TASK, taskInfo, type Task } from "@/lib/tasks"

// While a request runs, /health is read this often for the number of other requests.
const QUEUE_EVERY_MS = 3_000

const COUNT_MODES = [
  { value: "box", label: "박스" },
  { value: "point", label: "점" },
] as const
const OCR_MODES = [
  { value: "all", label: "모든 글자" },
  { value: "find", label: "글자 찾기" },
] as const

/** Studio: input (left 5) and result (right 7), and the examples of the chosen task below. */
export function Studio() {
  const [image, setImage] = useState<Picked | null>(null)
  const [uploading, setUploading] = useState(false)
  const [imageError, setImageError] = useState<string | null>(null)
  const [expired, setExpired] = useState(false)
  const [task, setTask] = useState<Task>(DEFAULT_TASK)
  const [inputs, setInputs] = useState<Inputs>(EMPTY_INPUTS)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [now, setNow] = useState(0)
  const [others, setOthers] = useState(0)
  const [result, setResult] = useState<GroundResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<View>("overlay")
  const [highlight, setHighlight] = useState<Highlight>(null)
  const [loaded, setLoaded] = useState<{ of: GroundResult; masks: (string | null)[][] } | null>(null)
  const [viewer, setViewer] = useState(false)
  const changeRef = useRef<HTMLButtonElement>(null)
  const viewerRef = useRef<HTMLButtonElement>(null)

  const busy = startedAt !== null
  const set = (over: Partial<Inputs>) => setInputs((v) => ({ ...v, ...over }))
  const built = buildRequest(task, image?.info.image_id ?? null, inputs)

  /** Upload a picked, dropped or pasted file. `keep`: the same image again (after it expired). */
  const put = useCallback(async (file: File, keep = false) => {
    if (!ACCEPTED_TYPES.includes(file.type)) {
      setImageError(MEDIA_ONLY)
      return false
    }
    setUploading(true)
    setImageError(null)
    try {
      const info = await uploadImage(file, file.name || "image")
      setImage((old) => {
        if (old && old.file !== file) URL.revokeObjectURL(old.url)
        return { file, url: old?.file === file ? old.url : URL.createObjectURL(file), info }
      })
      setExpired(false)
      setError(null)
      if (!keep) {
        setInputs((v) => ({ ...v, boxes: [] }))
        setResult(null)
      }
      return true
    } catch (e) {
      setImageError(errorText(e))
      return false
    } finally {
      setUploading(false)
    }
  }, [])

  // After an upload the focus goes to 바꾸기 (the field it came from may be gone).
  const imageId = image?.info.image_id
  useEffect(() => {
    if (imageId) changeRef.current?.focus()
  }, [imageId])

  // Ctrl+V anywhere (lib/paste.ts): text a focused text field takes stays text.
  const locked = busy || uploading
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = imageFile(e.clipboardData)
      const clip = { hasImage: file !== null, hasText: Array.from(e.clipboardData?.types ?? []).includes("text/plain") }
      if (pasteAction(clip, isTextField(document.activeElement)) !== "image" || locked) return
      e.preventDefault()
      put(file!)
    }
    // A file dropped outside the image field must not make the browser leave the page.
    const stopDrop = (e: DragEvent) => {
      if (Array.from(e.dataTransfer?.types ?? []).includes("Files")) e.preventDefault()
    }
    document.addEventListener("paste", onPaste)
    window.addEventListener("dragover", stopDrop)
    window.addEventListener("drop", stopDrop)
    return () => {
      document.removeEventListener("paste", onPaste)
      window.removeEventListener("dragover", stopDrop)
      window.removeEventListener("drop", stopDrop)
    }
  }, [put, locked])

  // Elapsed time and the other requests while one runs.
  useEffect(() => {
    if (startedAt === null) return
    const tick = setInterval(() => setNow(Date.now()), 1_000)
    const queue = () =>
      getHealth().then(
        (h) => setOthers(Math.max(0, (h.queue_length ?? 0) - 1)),
        () => {},
      )
    queue()
    const poll = setInterval(queue, QUEUE_EVERY_MS)
    return () => {
      clearInterval(tick)
      clearInterval(poll)
    }
  }, [startedAt])

  /** An example: upload its image like a picked file, then fill the task and its inputs (no model call). */
  const pickExample = async (example: Example) => {
    if (locked) return
    let file: File
    try {
      const response = await fetch(imageUrl(example)!)
      if (!response.ok) throw new Error(String(response.status))
      // Every example is a JPEG; the type is set so the file passes the type check as a picked one.
      file = new File([await response.blob()], example.file, { type: "image/jpeg" })
    } catch {
      setImageError("예시 이미지를 받지 못했습니다. 다시 눌러 주세요.")
      return
    }
    if (!(await put(file))) return
    setTask(example.task)
    setInputs(inputsOf(example))
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!built.body || busy || uploading) return
    // Text left in the category field goes as chips (buildRequest already added it to the body).
    if (built.body.categories && inputs.categoryText) set({ categories: built.body.categories, categoryText: "" })
    const t = Date.now()
    setStartedAt(t)
    setNow(t)
    setOthers(0)
    setError(null)
    setResult(null)
    try {
      const r = await ground(built.body)
      setView(defaultView(r))
      setHighlight(null)
      setResult(r)
    } catch (err) {
      if (err instanceof ApiError && err.code === "IMAGE_NOT_FOUND") setExpired(true)
      setError(errorText(err))
    } finally {
      setStartedAt(null)
    }
  }

  // The masks are fetched once per result: shown from memory, drawn into the result PNG, and
  // still there after the server deletes its files.
  useEffect(() => {
    if (!result) return
    let alive = true
    const made: string[] = []
    const one = async (url: string | null) => {
      if (!url) return null
      try {
        const response = await fetch(appUrl(url), { cache: "no-store" })
        if (!response.ok) return null
        const local = URL.createObjectURL(await response.blob())
        made.push(local)
        return local
      } catch {
        return null
      }
    }
    Promise.all(result.items.map((it) => Promise.all((it.mask_urls ?? []).map(one)))).then((all) => {
      if (alive) setLoaded({ of: result, masks: all })
      else made.forEach((u) => URL.revokeObjectURL(u))
    })
    return () => {
      alive = false
      made.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [result])

  const masks = loaded && loaded.of === result ? loaded.masks : null
  // Masks the server listed but the screen could not fetch: missing from the image and the PNG.
  const lostMasks =
    result && masks ? result.items.reduce((n, it, i) => n + (it.mask_urls ?? []).filter((u, j) => u && !masks[i]?.[j]).length, 0) : 0
  const shapes = useMemo(() => (result ? shapesOf(result) : []), [result])
  const input = taskInfo(task).input
  const seconds = startedAt === null ? 0 : Math.floor((now - startedAt) / 1000)
  const views = result && result.found ? VIEWS[result.task as Task] : undefined

  /** The view switch of segment and matte (in the panel and in 크게 보기, as two radio groups). */
  const viewChoice = (name: string) =>
    views ? <Choice legend="보기" name={name} value={view} options={views} onChange={setView} /> : null

  /** The image with the result layers and, for similar, the drawing layer. */
  const picture = (width?: string) =>
    image && (
      <ImageFrame url={image.url} size={image.info} width={width}>
        {result && (
          <ResultCanvas
            result={result}
            size={image.info}
            shapes={shapes}
            view={views ? view : "overlay"}
            masks={masks}
            highlight={highlight}
            onHighlight={setHighlight}
          />
        )}
        {task === "similar" && (
          <BoxDrawer size={image.info} boxes={inputs.boxes} disabled={busy} onAdd={(b) => set({ boxes: [...inputs.boxes, b] })} />
        )}
      </ImageFrame>
    )

  return (
    <>
      <div className="grid items-start gap-5 lg:grid-cols-[5fr_7fr]">
        <form
          aria-label="입력"
          onSubmit={onSubmit}
          className="flex min-h-[420px] flex-col gap-4 rounded-[14px] border border-line bg-surface px-[22px] py-5"
        >
          <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
            <ImageInput
              image={image}
              uploading={uploading}
              expired={expired}
              error={imageError}
              onFile={(f) => !locked && put(f)}
              onReupload={() => image && put(image.file, true)}
              changeRef={changeRef}
            />
            <TaskPicker task={task} onChange={setTask} />
            {task === "count" && (
              <Choice legend="표시" name="count-mode" value={inputs.countMode} options={COUNT_MODES} onChange={(v) => set({ countMode: v })} />
            )}
            {task === "ocr" && (
              <Choice legend="읽을 글자" name="ocr-mode" value={inputs.ocrMode} options={OCR_MODES} onChange={(v) => set({ ocrMode: v })} />
            )}
            {usesQuery(task, inputs) && <QueryField label={queryLabel(task)} value={inputs.query} onChange={(v) => set({ query: v })} />}
            {input === "categories" && (
              <CategoryField
                value={inputs.categories}
                onChange={(v) => set({ categories: v })}
                text={inputs.categoryText}
                onText={(t) => set({ categoryText: t })}
              />
            )}
            {input === "boxes" && <BoxList boxes={inputs.boxes} onChange={(v) => set({ boxes: v })} />}
          </fieldset>
          <div className="flex flex-col gap-2">
            <button
              type="submit"
              disabled={!built.body || busy || uploading}
              aria-describedby="go-state"
              className="h-[52px] w-full rounded-xl bg-[var(--button)] text-base font-bold text-[var(--on-button)] focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:cursor-not-allowed disabled:bg-[#c9cac6] disabled:text-white dark:disabled:bg-line dark:disabled:text-text-2"
            >
              {busy ? `찾는 중… ${seconds}초` : "찾기"}
            </button>
            <p id="go-state" aria-live="polite" className="text-[13px] text-text-2">
              {busy ? (others > 0 ? `다른 요청 ${others}건` : "") : (built.missing ?? "")}
            </p>
            {error && (
              <p role="alert" className="text-[13px] text-destructive">
                {error}
              </p>
            )}
          </div>
        </form>
        <section
          aria-label="결과"
          data-result-status={result?.status}
          className="flex min-w-0 flex-col gap-4 rounded-[14px] border border-line bg-surface px-[22px] py-5"
        >
          {image ? (
            <>
              <div className="flex flex-wrap items-end justify-between gap-3">
                {viewChoice("view") ?? <span />}
                <button
                  ref={viewerRef}
                  type="button"
                  onClick={() => setViewer(true)}
                  className="min-h-11 rounded-lg border border-line px-3.5 text-sm font-medium hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  크게 보기
                </button>
              </div>
              {picture()}
              <ImageViewer open={viewer} onClose={() => setViewer(false)} opener={viewerRef} toolbar={viewChoice("view-big")}>
                {picture(`min(calc(100vw - 64px), calc((100vh - 140px) * ${image.info.width / image.info.height}))`)}
              </ImageViewer>
              {result && (
                <>
                  <StatTiles result={result} />
                  <Notice result={result} />
                  {lostMasks > 0 && (
                    <p data-testid="mask-notice" role="status" className="rounded-[10px] bg-[#fdf3e7] px-3 py-2.5 text-sm text-mark-text dark:bg-[#2c2216]">
                      마스크 {lostMasks}개를 받지 못해 화면과 결과 PNG에서 빠졌습니다. 다시 찾기를 눌러 주세요.
                    </p>
                  )}
                  {result.task === "count" && result.found && (
                    <p data-testid="count-big" className="text-2xl font-semibold">
                      {result.query} <span className="font-mono text-4xl">{result.count}</span>개
                      {result.status === "truncated" && <span className="block text-sm font-normal text-text-2">개수는 실제보다 적을 수 있습니다.</span>}
                    </p>
                  )}
                  {result.task === "caption" && result.caption && (
                    <div className="flex flex-col gap-1.5">
                      {result.translation === "failed" && (
                        <p className="text-[13px] text-mark-text">번역하지 못해 영어 원문으로 보입니다.</p>
                      )}
                      <p data-testid="caption" className="leading-relaxed">
                        {result.caption}
                      </p>
                    </div>
                  )}
                  {result.task === "similar" && result.found && (
                    <p className="text-[13px] text-text-2">점선은 기준 박스, 실선은 찾은 것입니다.</p>
                  )}
                  <ResultList result={result} shapes={shapes} highlight={highlight} onHighlight={setHighlight} />
                  <ResultDownloads result={result} name={image.file.name} imageUrl={image.url} size={image.info} masks={masks} />
                  <RawOutput key={result.raw_output + result.status} result={result} />
                </>
              )}
            </>
          ) : (
            <>
              <div className="flex aspect-[9/5] flex-col items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-[#cfcfc8] bg-muted text-sm text-text-2 dark:border-line">
                <span>여기에 이미지와 결과가 나옵니다</span>
              </div>
              <ExampleCards disabled={locked} onPick={pickExample} />
            </>
          )}
        </section>
      </div>
      <ExampleList task={task} disabled={locked} onPick={pickExample} />
    </>
  )
}

/** 찾지 못함 · 잘림 · 형식 오류. */
function Notice({ result }: { result: GroundResult }) {
  let text: string | null = null
  if (result.status === "invalid_output") text = "모델 출력 형식을 읽지 못했습니다. 아래 원본 출력을 확인해 주세요."
  else if (result.status === "truncated")
    text = `출력이 길어 중간에 잘렸습니다. 끝까지 읽힌 ${shapesOf(result).length}개만 보입니다.`
  else if (!result.found) text = "찾지 못했습니다. 질의를 바꾸거나 다른 작업을 써 보세요."
  if (!text) return null
  return (
    <p data-testid="result-notice" role="status" className="rounded-[10px] bg-[#fdf3e7] px-3 py-2.5 text-sm text-mark-text dark:bg-[#2c2216]">
      {text}
    </p>
  )
}
