// Admin: live requests (API /v1/live) — validations in progress and just finished, from every API server
// and client (the console's own and other callers). A request opens in the same view as "Validate a card",
// followed live until it finishes, also after leaving the Validate page or signing in afresh.
import * as React from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { ArrowLeft, ExternalLink, RadioTower } from "lucide-react"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AdminRequired, DecisionBadge, EmptyState, ErrorState, Kv, LoadingRows, PageHeader } from "@/components/common"
import { PipelineOutput, StraightenedPhotos } from "@/components/validation-view"
import { useLive, useLiveRun } from "@/api/queries"
import { ApiError } from "@/api/client"
import type { LiveDetail, LiveItem } from "@/api/types"
import { useConnection } from "@/auth/connection"
import { pendingSteps, STAGE_TEXT, type StreamState } from "@/lib/use-validation-stream"
import { ms, relTime } from "@/lib/format"
import { cn } from "@/lib/utils"

const sourceLabel = (x: Pick<LiveItem, "source" | "client">) =>
  x.source === "stream" ? (x.client ? `stream · ${x.client}` : "console / stream") : x.client ? `API · ${x.client}` : "API"

/** Running: the step in progress with a progress bar; finished: the decision or what went wrong. */
export function LiveProgress({ x }: { x: LiveItem }) {
  if (x.state === "running") {
    return (
      <div className="min-w-44 space-y-1" data-testid={`live-progress-${x.id}`}>
        <div className="flex items-center gap-1.5 text-xs">
          <span className="bg-chart-4 size-1.5 animate-pulse rounded-full" />
          {(x.current && STAGE_TEXT[x.current]) ?? "Processing…"}
        </div>
        <Progress value={(x.done_steps / 11) * 100} className="h-1.5" />
      </div>
    )
  }
  if (x.state === "done" && x.status) return <DecisionBadge status={x.status} />
  return (
    <Badge variant="outline" className={cn("text-[10px]", x.state === "failed" ? "border-reject/40 text-reject" : "border-review/50 text-review")} title={x.error ?? ""}>
      {x.state}
    </Badge>
  )
}

export function LiveListPage() {
  const { isAdmin } = useConnection()
  const q = useLive(isAdmin, 1500)
  const nav = useNavigate()
  if (!isAdmin) return <AdminRequired what="Live requests" />
  const items = q.data?.items ?? []
  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Live requests"
        description="Validations in progress and just finished, from every API server and client — the console's own and other callers. Open one to follow it step by step, in the same view as Validate a card. Finished requests stay here for about 10 minutes; the run history keeps them."
      />
      <Card data-testid="live-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <RadioTower className="size-5" /> Requests
            {!!q.data?.running && <Badge variant="outline" className="text-chart-4 animate-pulse" data-testid="live-running">{q.data.running} running</Badge>}
          </CardTitle>
          <CardDescription>Updated every 1.5 s.</CardDescription>
        </CardHeader>
        <CardContent>
          {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} compact /> : !q.data ? <LoadingRows rows={4} /> :
            q.data.enabled === false ? (
              <EmptyState icon={<RadioTower />} title="Live requests are switched off">Set <span className="font-mono">live.enabled: true</span> in the API's settings.yaml.</EmptyState>
            ) : items.length === 0 ? (
              <EmptyState icon={<RadioTower />} title="Nothing running">Validations appear here while they run, from this console and from other clients.</EmptyState>
            ) : (
              <Table data-testid="live-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Started</TableHead>
                    <TableHead>Request</TableHead>
                    <TableHead>Progress / decision</TableHead>
                    <TableHead className="text-right">Photos</TableHead>
                    <TableHead className="text-right">Time</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((x) => (
                    <TableRow key={x.id} data-testid={`live-${x.id}`} className="cursor-pointer" onClick={() => nav(`/live/${x.id}`)}>
                      <TableCell className="whitespace-nowrap text-sm">{relTime(x.started_at)}</TableCell>
                      <TableCell>
                        <div className="font-mono text-xs">{x.request_id ?? "—"}</div>
                        <div className="text-muted-foreground text-[11px]">{sourceLabel(x)}{x.family ? ` · ${x.family}` : ""}</div>
                      </TableCell>
                      <TableCell><LiveProgress x={x} /></TableCell>
                      <TableCell className="text-right tabular-nums">{x.photos}</TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap">{ms(x.elapsed_ms)}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" asChild onClick={(e) => e.stopPropagation()}>
                          <Link to={`/live/${x.id}`} data-testid={`live-open-${x.id}`}>{x.state === "running" ? "Follow live" : "Open"}</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
        </CardContent>
      </Card>
    </div>
  )
}

/** The live request as the Validate page's stream state, so the same view renders it. */
function asStream(d: LiveDetail): StreamState {
  const snap = d.snapshot ?? { steps: [] }
  return {
    steps: snap.steps?.length ? snap.steps : pendingSteps(),
    normalisedUrl: snap.normalisedUrl ?? undefined,
    photos: snap.photos ?? [],
    result: snap.result,
    running: d.state === "running",
    error: d.state === "failed" ? `The validation failed: ${d.error ?? "unknown error"}`
      : d.state === "interrupted" ? "Interrupted: the API process stopped before the request finished." : undefined,
    startedAt: Date.parse(d.started_at),
    elapsedMs: d.elapsed_ms,
  }
}

export function LiveRequestPage() {
  const { id } = useParams()
  const { isAdmin } = useConnection()
  const q = useLiveRun(isAdmin ? id : undefined)
  if (!isAdmin) return <AdminRequired what="Live requests" />
  const back = (
    <Button variant="ghost" size="sm" asChild>
      <Link to="/live"><ArrowLeft /> Live requests</Link>
    </Button>
  )
  if (q.error) {
    const gone = q.error instanceof ApiError && q.error.status === 404
    return (
      <div className="mx-auto max-w-[1440px] space-y-4">
        {back}
        {gone
          ? <EmptyState icon={<RadioTower />} title="No longer kept here">Finished requests stay in Live requests for about 10 minutes. Find it in the <Link to="/runs" className="underline">run history</Link>.</EmptyState>
          : <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      </div>
    )
  }
  if (!q.data) return <LoadingRows rows={8} />
  const d = q.data
  const s = asStream(d)
  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      <div className="flex items-center gap-2">{back}</div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card data-testid="live-request">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Request {d.state === "running" ? <Badge variant="outline" className="text-chart-4 animate-pulse" data-testid="live-state">live</Badge>
                  : <Badge variant="outline" data-testid="live-state">{d.state}</Badge>}
              </CardTitle>
              <CardDescription>Followed from the server: it keeps running when this page is closed.</CardDescription>
              {d.run_id && (
                <CardAction>
                  <Button variant="outline" size="sm" asChild><Link to={`/runs/${d.run_id}`} data-testid="live-run-link"><ExternalLink /> Run</Link></Button>
                </CardAction>
              )}
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-3">
              <Kv k="Request id" v={d.request_id ?? "—"} mono />
              <Kv k="Source" v={sourceLabel(d)} />
              <Kv k="Started" v={relTime(d.started_at)} />
              <Kv k="Time" v={ms(d.elapsed_ms)} />
              <Kv k="Photos" v={d.labels?.join(" · ") || String(d.photos)} />
              <Kv k="Progress" v={<LiveProgress x={d} />} />
            </CardContent>
          </Card>
          <StraightenedPhotos s={s} sent={[]} inputs={[]} />
        </div>
        <div className="min-w-0 space-y-4">
          <PipelineOutput key={d.id} s={s} photoCount={d.photos}
                          description={<>Followed live from the server (<span className="font-mono">/v1/live</span>) — the same view as Validate a card. Click a stage for its evidence.</>} />
        </div>
      </div>
    </div>
  )
}

export default LiveListPage
