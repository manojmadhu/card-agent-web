// Field boxes on a reference image: [x0, y0, x1, y1] as fractions of the 1012 × 638 card frame.
import type { Box } from "@/api/types"

/** Smallest box the API accepts (1 % of the card in each direction). */
export const MIN_SIZE = 0.01

export type Handle = "nw" | "ne" | "sw" | "se"

const clamp = (v: number) => Math.min(1, Math.max(0, v))
const r4 = (v: number) => Math.round(v * 10000) / 10000

/** Ordered (x0 < x1, y0 < y1), inside the card, rounded to 4 decimals. */
export function normBox(b: readonly number[]): Box {
  const [a, c] = b[0] <= b[2] ? [b[0], b[2]] : [b[2], b[0]]
  const [d, e] = b[1] <= b[3] ? [b[1], b[3]] : [b[3], b[1]]
  return [r4(clamp(a)), r4(clamp(d)), r4(clamp(c)), r4(clamp(e))]
}

export const boxValid = (b: readonly number[]) =>
  b.length === 4 && b.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) && b[2] - b[0] >= MIN_SIZE && b[3] - b[1] >= MIN_SIZE

/** Move a box by (dx, dy) without leaving the card or changing its size. */
export function moveBox(b: Box, dx: number, dy: number): Box {
  const w = b[2] - b[0]
  const h = b[3] - b[1]
  const x0 = Math.min(1 - w, Math.max(0, b[0] + dx))
  const y0 = Math.min(1 - h, Math.max(0, b[1] + dy))
  return [r4(x0), r4(y0), r4(x0 + w), r4(y0 + h)]
}

/** Drag one corner to point p; the opposite corner stays. Never smaller than MIN_SIZE. */
export function resizeBox(b: Box, handle: Handle, p: [number, number]): Box {
  let [x0, y0, x1, y1] = b
  const [px, py] = [clamp(p[0]), clamp(p[1])]
  if (handle.includes("w")) x0 = Math.min(px, x1 - MIN_SIZE)
  else x1 = Math.max(px, x0 + MIN_SIZE)
  if (handle.includes("n")) y0 = Math.min(py, y1 - MIN_SIZE)
  else y1 = Math.max(py, y0 + MIN_SIZE)
  return normBox([x0, y0, x1, y1])
}

export const sameBox = (a?: readonly number[] | null, b?: readonly number[] | null) =>
  !!a && !!b && a.length === 4 && b.length === 4 && a.every((v, i) => Math.abs(v - b[i]) < 1e-4)

/** CSS position of a box inside a relatively positioned card frame. */
export const boxStyle = (b: readonly number[]) => ({
  left: `${b[0] * 100}%`,
  top: `${b[1] * 100}%`,
  width: `${(b[2] - b[0]) * 100}%`,
  height: `${(b[3] - b[1]) * 100}%`,
})

/** Readable name of a field-value source (FieldResult.source). */
export function sourceLabel(source?: string | null) {
  switch (source) {
    case "ocr_layout": return "layout box"
    case "ocr_roi": return "box crop OCR"
    case "ocr_label": return "next to label"
    case "ocr_fulltext": return "anywhere on card"
    case "vlm": return "vision model"
    case "ai": return "AI from OCR text"
    case "none": return "—"
    default: return source ?? "—"
  }
}
