import { describe, expect, it } from "vitest"
import { boxValid, moveBox, normBox, resizeBox, sameBox, sourceLabel, MIN_SIZE } from "@/lib/layout"
import type { Box } from "@/api/types"

describe("field boxes", () => {
  it("orders, clamps and rounds a drawn box", () => {
    expect(normBox([0.7, 0.9, 0.1, -0.2])).toEqual([0.1, 0, 0.7, 0.9])
    expect(normBox([0.123456, 0.2, 0.5, 1.4])).toEqual([0.1235, 0.2, 0.5, 1])
  })

  it("moves without leaving the card or changing size", () => {
    const b: Box = [0.1, 0.1, 0.3, 0.2]
    expect(moveBox(b, 0.1, 0.05)).toEqual([0.2, 0.15, 0.4, 0.25])
    expect(moveBox(b, 0.9, -1)).toEqual([0.8, 0, 1, 0.1])
  })

  it("resizes from a corner, keeping the opposite one and a minimum size", () => {
    const b: Box = [0.2, 0.2, 0.6, 0.4]
    expect(resizeBox(b, "se", [0.7, 0.5])).toEqual([0.2, 0.2, 0.7, 0.5])
    expect(resizeBox(b, "nw", [0.1, 0.1])).toEqual([0.1, 0.1, 0.6, 0.4])
    const tiny = resizeBox(b, "se", [0.0, 0.0])
    expect(tiny[2] - tiny[0]).toBeCloseTo(MIN_SIZE)
    expect(tiny[3] - tiny[1]).toBeCloseTo(MIN_SIZE)
  })

  it("accepts only boxes the API accepts", () => {
    expect(boxValid([0.1, 0.1, 0.5, 0.2])).toBe(true)
    expect(boxValid([0.1, 0.1, 0.105, 0.2])).toBe(false)
    expect(boxValid([0.1, 0.1, 1.2, 0.2])).toBe(false)
    expect(boxValid([0.1, 0.1, 0.5])).toBe(false)
  })

  it("compares boxes with rounding tolerance", () => {
    expect(sameBox([0.1, 0.2, 0.3, 0.4], [0.10001, 0.2, 0.3, 0.4])).toBe(true)
    expect(sameBox([0.1, 0.2, 0.3, 0.4], [0.11, 0.2, 0.3, 0.4])).toBe(false)
    expect(sameBox(undefined, [0.1, 0.2, 0.3, 0.4])).toBe(false)
  })

  it("names value sources", () => {
    expect(sourceLabel("ocr_layout")).toBe("layout box")
    expect(sourceLabel("ocr_label")).toBe("next to label")
    expect(sourceLabel("something_new")).toBe("something_new")
  })
})
