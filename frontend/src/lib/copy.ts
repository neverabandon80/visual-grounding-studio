/** Clipboard text. On a plain-http address navigator.clipboard does not exist, so this falls back. */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return
  } catch {
    // not a secure context: the old way
  }
  const back = document.activeElement as HTMLElement | null
  const area = document.createElement("textarea")
  area.value = text
  area.style.position = "fixed"
  area.style.opacity = "0"
  document.body.appendChild(area)
  area.select()
  document.execCommand("copy")
  area.remove()
  back?.focus()
}
