// Field boxes of one reference image: detect them from the image's OCR, or mark / adjust them by hand.
// Fields without their own box use the card definition's roi. Boxes are fractions of the card frame.
import * as React from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { AlertTriangle, Eye, EyeOff, Loader2, RotateCcw, Save, ScanText, Undo2 } from "lucide-react"
import { toast } from "sonner"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { AuthImage, ConfirmDialog, ErrorState, toastError } from "@/components/common"
import { SideBadge } from "@/components/photos"
import { api } from "@/api/endpoints"
import type { Box, CardFamily, LayoutDetectResult, ReferenceInfo, ReferenceLayoutView } from "@/api/types"
import { boxStyle, boxValid, type Handle, moveBox, normBox, resizeBox, sameBox, MIN_SIZE } from "@/lib/layout"
import { cn } from "@/lib/utils"

const withoutKey = <T,>(d: Record<string, T>, k: string) => Object.fromEntries(Object.entries(d).filter(([n]) => n !== k))

type Drag = { name: string; mode: "move" | "draw" | Handle; start: [number, number]; box: Box }
const HANDLES: Handle[] = ["nw", "ne", "sw", "se"]
const HANDLE_POS: Record<Handle, string> = {
  nw: "-top-1.5 -left-1.5 cursor-nwse-resize",
  ne: "-top-1.5 -right-1.5 cursor-nesw-resize",
  sw: "-bottom-1.5 -left-1.5 cursor-nesw-resize",
  se: "-bottom-1.5 -right-1.5 cursor-nwse-resize",
}

export function FieldLayoutEditor({
  family,
  def,
  reference,
  open,
  onOpenChange,
}: {
  family: string
  def: CardFamily
  reference: (ReferenceInfo & { variant: string }) | null
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const refId = reference?.ref_id ?? ""
  const view = useQuery({
    queryKey: ["cards", family, "references", refId, "layout"],
    queryFn: () => api.getReferenceLayout(family, refId),
    enabled: open && !!refId,
    staleTime: Infinity, // changes only through this editor; a background refetch must not reset the draft
    refetchOnWindowFocus: false,
  })
  const [dirty, setDirty] = React.useState(false)
  const close = (o: boolean) => {
    if (!o && dirty && !window.confirm("Discard the unsaved field boxes?")) return
    if (!o) setDirty(false)
    onOpenChange(o)
  }
  // remount the editor whenever the stored layout changes (opened, saved, reset): the draft starts from it
  const version = `${refId}:${view.data?.layout?.updated_at ?? "card"}:${view.dataUpdatedAt}`

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[94vh] overflow-y-auto sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            Field layout <SideBadge side={reference?.side ?? "front"} />
            {view.data?.layout && <Badge variant="outline" className="text-[10px]">{view.data.layout.source}</Badge>}
          </DialogTitle>
          <DialogDescription>
            {family}/{reference?.variant} · <span className="font-mono">{reference?.filename}</span>. Each field is read from the OCR text inside its box. Drag a box to move it, its corners to resize, or drag on the image to draw a new box for the selected field. Arrow keys move the selected box (Shift: resize).
          </DialogDescription>
        </DialogHeader>
        {view.isError ? (
          <ErrorState error={view.error} onRetry={() => view.refetch()} />
        ) : view.data ? (
          <LayoutBody key={version} family={family} def={def} refId={refId} view={view.data} onDirty={setDirty} onClose={() => close(false)} />
        ) : (
          <div className="bg-muted flex aspect-[1012/638] w-full items-center justify-center rounded-lg border lg:w-[calc(100%-18rem)]"><Loader2 className="text-muted-foreground animate-spin" /></div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function LayoutBody({
  family,
  def,
  refId,
  view,
  onDirty,
  onClose,
}: {
  family: string
  def: CardFamily
  refId: string
  view: ReferenceLayoutView
  onDirty: (d: boolean) => void
  onClose: () => void
}) {
  const qc = useQueryClient()
  const stored = view.layout?.fields
  const fields = Object.keys(view.effective)
  const [draft, setDraftRaw] = React.useState<Record<string, Box>>(() => ({ ...(stored ?? {}) }))
  const [selected, setSelected] = React.useState<string | null>(() => fields[0] ?? null)
  const [suggest, setSuggest] = React.useState<LayoutDetectResult | null>(null)
  const [showLines, setShowLines] = React.useState(false)
  const [manual, setManual] = React.useState(false)
  const [busy, setBusy] = React.useState<"detect" | "save" | null>(null)
  const [confirmReset, setConfirmReset] = React.useState(false)
  const [drag, setDrag] = React.useState<Drag | null>(null)
  const frame = React.useRef<HTMLDivElement>(null)

  const cardRoi = (name: string) => def.fields.find((f) => f.name === name)?.roi as Box | undefined
  const boxOf = (name: string): Box | undefined => draft[name] ?? cardRoi(name)
  const isDirty = (d: Record<string, Box>) => fields.some((n) => !sameBox(d[n], stored?.[n]) && !(d[n] == null && stored?.[n] == null))
  const dirty = isDirty(draft)
  const setDraft = (fn: (d: Record<string, Box>) => Record<string, Box>) =>
    setDraftRaw((d) => {
      const next = fn(d)
      onDirty(isDirty(next))
      return next
    })

  const point = (e: React.PointerEvent): [number, number] => {
    const r = frame.current!.getBoundingClientRect()
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]
  }
  const begin = (e: React.PointerEvent, name: string, mode: Drag["mode"]) => {
    e.preventDefault()
    e.stopPropagation()
    const p = point(e)
    const box = mode === "draw" ? ([p[0], p[1], p[0], p[1]] as Box) : boxOf(name)
    if (!box) return
    frame.current?.setPointerCapture(e.pointerId)
    setSelected(name)
    setDrag({ name, mode, start: p, box })
  }
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return
    const p = point(e)
    let next: Box
    if (drag.mode === "move") next = moveBox(drag.box, p[0] - drag.start[0], p[1] - drag.start[1])
    else if (drag.mode === "draw") next = normBox([drag.start[0], drag.start[1], p[0], p[1]])
    else next = resizeBox(drag.box, drag.mode, p)
    if (drag.mode === "draw" && (next[2] - next[0] < MIN_SIZE || next[3] - next[1] < MIN_SIZE)) return
    setDraft((d) => ({ ...d, [drag.name]: next }))
    setManual(true)
  }
  const end = (e: React.PointerEvent) => {
    if (!drag) return
    frame.current?.releasePointerCapture(e.pointerId)
    setDrag(null)
  }
  const nudge = (e: React.KeyboardEvent) => {
    if (!selected) return
    const step = e.altKey ? 0.001 : 0.005
    const d = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, number[]>)[e.key]
    const b = boxOf(selected)
    if (!d || !b) return
    e.preventDefault()
    const next = e.shiftKey ? resizeBox(b, "se", [b[2] + d[0], b[3] + d[1]]) : moveBox(b, d[0], d[1])
    setDraft((x) => ({ ...x, [selected]: next }))
    setManual(true)
  }

  const refresh = () => qc.invalidateQueries({ queryKey: ["cards", family, "references"] })

  const detect = async () => {
    setBusy("detect")
    try {
      const out = await api.detectReferenceLayout(family, refId, false)
      setSuggest(out)
      const found = Object.fromEntries(Object.entries(out.suggested).filter(([, v]) => v.found).map(([k, v]) => [k, v.box]))
      setDraft((d) => ({ ...d, ...found }))
      if (out.found < out.fields) {
        toast.warning(`Found ${out.found} of ${out.fields} fields`, { description: "Mark the others by hand, or leave them on the card's box." })
      } else toast.success(`Found all ${out.fields} fields`, { description: "Check the boxes, then save." })
    } catch (e) {
      toastError(e, "Detection failed")
    } finally {
      setBusy(null)
    }
  }

  const save = async () => {
    const bad = Object.entries(draft).find(([, b]) => !boxValid(b))
    if (bad) return toast.error(`The box of ${bad[0]} is too small or outside the card`)
    setBusy("save")
    try {
      const allDetected = !manual && !!suggest && Object.entries(draft).every(([k, b]) => sameBox(b, suggest.suggested[k]?.box) || sameBox(b, stored?.[k]))
      const out = Object.keys(draft).length
        ? await api.putReferenceLayout(family, refId, draft, allDetected ? "detected" : "manual")
        : await api.deleteReferenceLayout(family, refId)
      onDirty(false)
      qc.setQueryData(["cards", family, "references", refId, "layout"], out)
      refresh()
      toast.success(Object.keys(draft).length ? `Field boxes saved for this reference image` : "This reference image uses the card's boxes again", {
        description: "Photos matched to this image are read with these boxes.",
      })
    } catch (e) {
      toastError(e, "Save failed")
    } finally {
      setBusy(null)
    }
  }

  const sel = selected ? boxOf(selected) : undefined

  return (
    <>
            <div className="grid gap-4 lg:grid-cols-[1fr_17rem]">
              <div className="space-y-2">
                <div
                  ref={frame}
                  role="application"
                  aria-label="reference image with field boxes"
                  tabIndex={0}
                  onKeyDown={nudge}
                  onPointerDown={(e) => selected && begin(e, selected, "draw")}
                  onPointerMove={onMove}
                  onPointerUp={end}
                  onPointerCancel={end}
                  className={cn("bg-muted relative aspect-[1012/638] w-full touch-none overflow-hidden rounded-lg border outline-none select-none focus-visible:ring-2", selected && "cursor-crosshair")}
                  data-testid="layout-frame"
                >
                  {refId && <AuthImage path={api.referenceImagePath(family, refId, "card")} alt="reference image" className="pointer-events-none absolute inset-0 size-full object-fill" />}
                  {showLines &&
                    suggest?.lines.map((l, i) => (
                      <div key={i} className="pointer-events-none absolute border border-sky-400/80 bg-sky-400/10" style={boxStyle(l.box)} title={l.text} />
                    ))}
                  {fields.map((name) => {
                    const b = boxOf(name)
                    if (!b) return null
                    const own = !!draft[name]
                    const isSel = name === selected
                    return (
                      <div
                        key={name}
                        data-field={name}
                        onPointerDown={(e) => begin(e, name, "move")}
                        className={cn(
                          "absolute cursor-move rounded-[2px] border-2",
                          own ? "border-chart-4 bg-chart-4/10" : "border-muted-foreground/70 bg-background/10 border-dashed",
                          isSel && "border-primary bg-primary/10 z-10 ring-primary/30 ring-2"
                        )}
                        style={boxStyle(b)}
                      >
                        <span className={cn("absolute -top-[18px] left-0 rounded-t-sm px-1 font-mono text-[10px] leading-[18px] whitespace-nowrap text-white", isSel ? "bg-primary" : own ? "bg-chart-4" : "bg-muted-foreground")}>{name}</span>
                        {isSel && HANDLES.map((h) => <span key={h} onPointerDown={(e) => begin(e, name, h)} className={cn("bg-background border-primary absolute size-3 rounded-full border-2", HANDLE_POS[h])} data-handle={h} />)}
                      </div>
                    )
                  })}
                </div>
                <div className="text-muted-foreground flex flex-wrap items-center gap-3 text-[11px]">
                  <span className="flex items-center gap-1"><span className="border-chart-4 bg-chart-4/10 inline-block h-2.5 w-4 border-2" /> this image's box</span>
                  <span className="flex items-center gap-1"><span className="border-muted-foreground/70 inline-block h-2.5 w-4 border-2 border-dashed" /> card definition's box</span>
                  {suggest && (
                    <button type="button" className="hover:text-foreground flex items-center gap-1" onClick={() => setShowLines((v) => !v)}>
                      {showLines ? <EyeOff className="size-3" /> : <Eye className="size-3" />} OCR lines ({suggest.lines.length})
                    </button>
                  )}
                  {sel && <span className="ml-auto font-mono">{selected}: [{sel.map((v) => v.toFixed(3)).join(", ")}]</span>}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium">Fields on this side</div>
                <div className="space-y-1.5">
                  {fields.map((name) => {
                    const own = !!draft[name]
                    const s = suggest?.suggested[name]
                    return (
                      <div
                        key={name}
                        onClick={() => setSelected(name)}
                        className={cn("hover:bg-accent/60 cursor-pointer rounded-md border p-2 text-xs", name === selected && "border-primary bg-primary/5")}
                        data-testid={`layout-field-${name}`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono">{name}</span>
                          <Badge variant="outline" className={cn("ml-auto h-4 px-1 text-[9px]", own ? "border-chart-4/60 text-chart-4" : "text-muted-foreground")}>{own ? "this image" : "card"}</Badge>
                          {own && (
                            <button type="button" title="Use the card definition's box" className="text-muted-foreground hover:text-foreground" onClick={(e) => { e.stopPropagation(); setDraft((d) => withoutKey(d, name)); setManual(true) }}>
                              <Undo2 className="size-3.5" />
                            </button>
                          )}
                        </div>
                        {s && (
                          <div className={cn("mt-1 truncate", s.found ? "text-muted-foreground" : "text-review")}>
                            {s.found ? <>found <span className="text-foreground font-mono">{s.text}</span> · {s.method}</> : "not found: mark it by hand"}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
                {!!view.unknown_fields.length && (
                  <p className="text-review flex items-start gap-1 text-[11px]"><AlertTriangle className="mt-0.5 size-3 shrink-0" /> Stored boxes of removed fields are ignored: {view.unknown_fields.join(", ")}. Saving drops them.</p>
                )}
                <p className="text-muted-foreground text-[11px]">Detection reads this image with OCR and places each field on the text that matches its format (or follows its label). Programme names and other design text are skipped. Nothing is stored until you save.</p>
              </div>
            </div>

          <DialogFooter className="flex-wrap gap-2 sm:justify-between">
            <div className="flex gap-2">
              <Button variant="outline" onClick={detect} disabled={busy !== null}>
                {busy === "detect" ? <Loader2 className="animate-spin" /> : <ScanText />} Detect
              </Button>
              <Button variant="ghost" onClick={() => setConfirmReset(true)} disabled={busy !== null || !view.layout}>
                <RotateCcw /> Use card layout
              </Button>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={onClose}>Close</Button>
              <Button onClick={save} disabled={busy !== null || !dirty}>
                {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save
              </Button>
            </div>
          </DialogFooter>
      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Use the card's boxes for this image?"
        description="This reference image's own field boxes are removed. Photos matched to it are read with the boxes of the card definition again."
        confirmLabel="Use card layout"
        onConfirm={async () => {
          const out = await api.deleteReferenceLayout(family, refId)
          qc.setQueryData(["cards", family, "references", refId, "layout"], out)
          onDirty(false)
          refresh()
          toast.success("This reference image uses the card's boxes again")
        }}
      />
    </>
  )
}
