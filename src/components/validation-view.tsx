// The output side of a validation, shared by "Validate a card" (driven by the live stream) and
// "Live requests" (driven by /v1/live snapshots): the straightened photos with their field regions, and
// the pipeline card (flow strip, decision, result summary) with the Stages / Result / JSON tabs.
import * as React from "react"
import { ArrowLeftRight, FileJson, ImagePlus, ListTree } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { CopyButton, JsonBlock } from "@/components/common"
import { FlowStrip, StepTimeline } from "@/components/pipeline"
import { CardOverlay } from "@/components/card-overlay"
import { DecisionHeadline, ResultDetails, ResultSummary } from "@/components/result-view"
import { SideBadge } from "@/components/photos"
import { stageLabel, type StreamState } from "@/lib/use-validation-stream"
import type { PhotoInfo, Side } from "@/api/types"
import { ms } from "@/lib/format"
import { cn } from "@/lib/utils"

/** Why a photo has no straightened image after the result. */
function notStraightened(info?: PhotoInfo) {
  switch (info?.status) {
    case "retake": return `The photo as sent: it failed the quality check${info.quality?.issues?.length ? ` (${info.quality.issues.join(", ")})` : ""}, so it was not used.`
    case "invalid": return "The photo as sent: it could not be read as an image."
    case "not_used": return "The photo as sent: not used (the agent could not match it to a side of this card)."
    default: return "The photo as sent: no straightened image was returned for it."
  }
}

/** The straightened photos (as the agent sees them, with the field regions), or the photos as sent
 *  (sent: their URLs in the API's photo order; inputs: the photos picked, before a result). */
export function StraightenedPhotos({ s, sent, inputs }: { s: StreamState; sent: string[]; inputs: { key: string; url: string }[] }) {
  const stage = s.running ? stageLabel(s.steps) : undefined
  const r = s.result
  const fieldsDetail = s.steps.find((x) => x.id === "fields")?.detail as { fields?: { name: string; roi: number[]; ok: boolean; side?: Side; box?: number[] | null }[]; photos?: { photo: number; side: Side; fields: string[] }[] } | undefined
  // straightened photos: 2.1 sends one per photo; 2.0 sends one image
  // one entry per photo sent: a photo without a straightened image yet (still processing, or never straightened
  // because it failed the quality gate or no card edge was found) shows the photo as picked, never an empty box
  const straightened = s.photos.length
    ? Array.from({ length: Math.max(sent.length, ...s.photos.map((x) => x.photo + 1)) }, (_, i) => {
        const p = s.photos.find((x) => x.photo === i)
        const info = r?.photos?.find((x) => x.photo === i)
        const side = p?.side ?? info?.side ?? null
        const rows = fieldsDetail?.fields?.filter((f) => (f.side ?? "front") === (side ?? "front") && (fieldsDetail.photos?.find((x) => x.photo === i)?.fields.includes(f.name) ?? !f.side))
        return { key: i, label: p?.label ?? "", side, url: p?.normalisedUrl ?? null, original: sent[i] ?? null, info, rois: rows }
      })
    : [{ key: 0, label: "", side: null as Side | null, url: s.normalisedUrl ?? null, original: sent[0] ?? null, info: r?.photos?.[0], rois: s.normalisedUrl ? fieldsDetail?.fields : undefined }]
  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="text-sm">{straightened.some((x) => x.url) ? (straightened.length > 1 ? "Straightened photos" : "Straightened card") : "Input"}</CardTitle>
        <CardDescription>{straightened.some((x) => x.url) ? "As the agent sees them, with the field regions read from each side" : "The photos you selected"}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {straightened.some((x) => x.url)
          ? straightened.map((p) => (
              <div key={p.key} className="space-y-1">
                {straightened.length > 1 && (
                  <div className="flex items-center gap-1.5 text-xs">
                    Photo {p.key + 1} <SideBadge side={p.side} />
                    {r?.photos?.find((x) => x.photo === p.key)?.side_corrected && (
                      <Badge variant="outline" className="border-review/50 h-5 gap-1 px-1.5 text-[10px]"><ArrowLeftRight className="size-3" /> side corrected</Badge>
                    )}
                  </div>
                )}
                <CardOverlay src={p.url ?? p.original} rois={p.url ? p.rois?.map((f) => ({ name: f.name, roi: f.box ?? f.roi, ok: f.ok })) : undefined} scanning={s.running} stage={stage} />
                {!p.url && p.original && (
                  <div className={cn("text-[11px]", !s.running && p.info && p.info.status !== "used" ? "text-review" : "text-muted-foreground")} data-testid={`photo-${p.key}-original`}>
                    {s.running ? "The photo as sent; straightening…" : notStraightened(p.info)}
                  </div>
                )}
              </div>
            ))
          : inputs.length
            ? inputs.map((v) => <CardOverlay key={v.key} src={v.url} scanning={s.running} stage={stage} />)
            : <CardOverlay src={null} />}
      </CardContent>
    </Card>
  )
}

/** The pipeline card and the Stages / Result / JSON tabs. Follows the live step until a stage is picked;
 *  give it a new key for a new run (key={s.startedAt}) to follow the live step again. */
export function PipelineOutput({ s, photoCount, onAddMissingSide, description }: {
  s: StreamState; photoCount: number; onAddMissingSide?: (side: Side) => void; description?: React.ReactNode
}) {
  const r = s.result
  const missing = r?.missing_sides ?? []
  // the stage shown: the one the operator picked, else the live step (after the result: the first problem)
  const [picked, setPicked] = React.useState<{ id: string | null } | null>(null)   // null = not picked yet
  const bad = s.result ? s.steps.find((x) => (x.status === "fail" || x.status === "warn") && x.detail && x.id !== "decision") : null
  const live = [...s.steps].reverse().find((x) => !["pending", "skip"].includes(x.status) && x.detail)
  const selected = picked ? picked.id : (bad ?? live)?.id ?? null
  const pick = (id: string | null) => setPicked({ id })

  return (
    <>
      <Card className={cn(r && (r.status === "ACCEPT" ? "border-accept/40" : r.status === "REVIEW" ? "border-review/50" : "border-reject/40"))}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Pipeline {s.running && <Badge variant="outline" className="text-chart-4 animate-pulse">live</Badge>}
            {s.photos.length > 1 && <Badge variant="secondary">{s.photos.length} photos</Badge>}
          </CardTitle>
          <CardDescription>{description ?? <>Server-sent events from <span className="font-mono">/v1/cards/validate/stream</span>. Click a stage for its evidence.</>}</CardDescription>
          {r && (
            <CardAction className="text-muted-foreground tabular text-xs">
              server {ms(r.processing_ms)} · end-to-end {ms(s.elapsedMs)}
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <FlowStrip steps={s.steps} selected={selected} onSelect={pick} />
          {s.error && (
            <Alert variant="destructive">
              <AlertTitle>Validation did not complete</AlertTitle>
              <AlertDescription>
                {s.error}
                {photoCount > 1 && /front|back|images|at most|send a card photo/i.test(s.error) && <div className="mt-1 text-xs">Two-photo validation needs a card agent with two-sided support (schema 2.1). Use “One photo” with older servers.</div>}
              </AlertDescription>
            </Alert>
          )}
          {r && (
            <>
              <DecisionHeadline r={r} />
              {missing.length > 0 && (
                <div className="border-reject/40 bg-reject/5 flex flex-wrap items-center gap-3 rounded-lg border p-3">
                  <ImagePlus className="text-reject size-5" />
                  <div className="min-w-0 flex-1 text-sm">
                    <b>This programme needs the {missing.join(" and ")} of the card.</b>
                    <div className="text-muted-foreground text-xs">Add that photo and validate again — both photos go in one new request; the agent keeps no partial state.</div>
                  </div>
                  {onAddMissingSide && missing.map((m) => (
                    <Button key={m} size="sm" onClick={() => onAddMissingSide(m)}><ImagePlus /> Add a photo of the {m}</Button>
                  ))}
                </div>
              )}
              <ResultSummary r={r} />
            </>
          )}
        </CardContent>
      </Card>

      <Tabs defaultValue="steps">
        <TabsList>
          <TabsTrigger value="steps"><ListTree /> Stages</TabsTrigger>
          <TabsTrigger value="result" disabled={!r}>Result</TabsTrigger>
          <TabsTrigger value="json" disabled={!r}><FileJson /> JSON</TabsTrigger>
        </TabsList>
        <TabsContent value="steps" className="mt-3">
          <StepTimeline steps={s.steps} selected={selected} setSelected={pick} />
        </TabsContent>
        <TabsContent value="result" className="mt-3">{r && <ResultDetails r={r} />}</TabsContent>
        <TabsContent value="json" className="mt-3">
          {r && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Response · schema {r.schema_version}</CardTitle>
                <CardAction><CopyButton text={JSON.stringify(r, null, 2)} /></CardAction>
              </CardHeader>
              <CardContent><JsonBlock value={r} /></CardContent>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </>
  )
}
