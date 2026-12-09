// Ctrl+V anywhere on the page puts an image in, except where it would take text the user meant
// to paste: copying from a web page or a document often carries both text and a picture.

export const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"]

export type PasteAction = "image" | "default"

/** "image": take the clipboard's image; "default": leave the paste to the browser. */
export function pasteAction(clip: { hasImage: boolean; hasText: boolean }, inTextField: boolean): PasteAction {
  if (inTextField && clip.hasText) return "default"
  return clip.hasImage ? "image" : "default"
}

/** The first image file in a clipboard or drop, any image type (unsupported ones get a message). */
export function imageFile(data: DataTransfer | null): File | null {
  for (const file of Array.from(data?.files ?? [])) {
    if (file.type.startsWith("image/")) return file
  }
  return null
}

/** Whether an element takes typed text (the sentence field, the category chip field). */
export function isTextField(el: Element | null): boolean {
  if (!el) return false
  if (el instanceof HTMLTextAreaElement) return true
  return el instanceof HTMLInputElement && ["text", "search", ""].includes(el.type)
}
