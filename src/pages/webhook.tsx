// Admin: the result webhook (API /v1/webhook). When on, every finished validation is also POSTed to a URL
// with an API key header, in the background; the real-time response is unchanged. Settings, a test
// POST with the values on the page (saved or not), and the delivery log with resend.
import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import { CheckCircle2, KeyRound, Loader2, RefreshCw, RotateCcw, Save, Send, Webhook, XCircle } from "lucide-react"
import { toast } from "sonner"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AdminRequired, ConfirmDialog, EmptyState, ErrorState, LoadingRows, PageHeader, toastError } from "@/components/common"
import { useWebhook, useWebhookDeliveries } from "@/api/queries"
import { api } from "@/api/endpoints"
import type { WebhookConfig, WebhookDelivery, WebhookPatch, WebhookStatus, WebhookTestResult, WebhookView } from "@/api/types"
import { useConnection } from "@/auth/connection"
import { relTime } from "@/lib/format"
import { cn } from "@/lib/utils"

const STATUSES: WebhookStatus[] = ["ACCEPT", "REVIEW", "REJECT"]
type Form = Omit<WebhookConfig, "api_key_set" | "api_key_hint">
const FIELDS: (keyof Form)[] = ["enabled", "url", "auth_header", "auth_prefix", "timeout_s", "retries", "statuses"]
const pick = (c: WebhookConfig): Form => Object.fromEntries(FIELDS.map((k) => [k, c[k]])) as Form

const STATE_TONE: Record<WebhookDelivery["state"], string> = {
  delivered: "border-accept/40 text-accept",
  failed: "border-reject/40 text-reject",
  retrying: "border-review/50 text-review",
  queued: "",
}

export default function WebhookPage() {
  const { isAdmin } = useConnection()
  const q = useWebhook(isAdmin)
  if (!isAdmin) return <AdminRequired what="Result webhook" />
  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Result webhook"
        description="Share every finished validation with another system: the result is POSTed to your URL with an API key header. The real-time response to the caller stays exactly as it is — the webhook is sent in the background, with retries."
      />
      {q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data ? <LoadingRows rows={6} /> : (
        <WebhookForm key={q.data.updated_at ?? "defaults"} view={q.data} />
      )}
      <Deliveries enabled={!!q.data?.config.enabled} />
    </div>
  )
}

function WebhookForm({ view }: { view: WebhookView }) {
  const saved = view.config
  const qc = useQueryClient()
  const [form, setForm] = React.useState<Form>(() => pick(saved))
  const [key, setKey] = React.useState("")              // a new key; "" = keep the saved one
  const [removeKey, setRemoveKey] = React.useState(false)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [test, setTest] = React.useState<WebhookTestResult | null>(null)
  const [resetting, setResetting] = React.useState(false)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v })

  const patch: WebhookPatch = Object.fromEntries(FIELDS.filter((k) => JSON.stringify(form[k]) !== JSON.stringify(saved[k])).map((k) => [k, form[k]]))
  if (key.trim()) patch.api_key = key.trim()
  else if (removeKey) patch.api_key = ""
  const dirty = Object.keys(patch).length > 0
  const urlOk = !form.url || /^https?:\/\/[^\s/]+/i.test(form.url.trim())

  const save = async () => {
    setBusy("save")
    try {
      const v = await api.patchWebhook(patch)
      toast.success(v.config.enabled ? "Webhook saved — results are being sent" : "Webhook saved (switched off)")
      qc.setQueryData(["webhook", "config"], v)
    } catch (e) {
      toastError(e, "Not saved")
    } finally {
      setBusy(null)
    }
  }
  const sendTest = async () => {
    setBusy("test")
    setTest(null)
    try {
      setTest(await api.testWebhook({ ...patch, url: form.url.trim() }))
    } catch (e) {
      toastError(e, "Test not sent")
    } finally {
      setBusy(null)
    }
  }

  return (
    <Card data-testid="webhook-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Webhook className="size-5" /> Webhook
          {saved.enabled
            ? <Badge variant="outline" className="border-accept/40 text-accept" data-testid="webhook-state">on</Badge>
            : <Badge variant="outline" className="text-muted-foreground" data-testid="webhook-state">off</Badge>}
        </CardTitle>
        <CardDescription>
          A <span className="font-mono">POST</span> with the JSON result after each validation (<span className="font-mono">/v1/cards/validate</span> and the live stream), after custom rules and the message.
          {view.queued > 0 && <> {view.queued} waiting to be sent.</>}
        </CardDescription>
        <CardAction>
          <Button variant="ghost" size="sm" onClick={() => setResetting(true)} disabled={busy !== null}><RotateCcw /> Reset</Button>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-start justify-between gap-4 rounded-lg border p-3">
          <div>
            <Label htmlFor="webhook-enabled" className="text-sm">Send results to the webhook</Label>
            <p className="text-muted-foreground text-xs">Off: nothing is sent. Validation works the same either way.</p>
          </div>
          <Switch id="webhook-enabled" checked={form.enabled} onCheckedChange={(v) => set("enabled", v)} />
        </div>

        <div className="grid gap-4 md:grid-cols-[1fr_auto]">
          <div className="space-y-1.5">
            <Label htmlFor="webhook-url">URL</Label>
            <Input id="webhook-url" value={form.url} onChange={(e) => set("url", e.target.value)} placeholder="https://backend.example.com/card-results" className="font-mono" />
            {!urlOk && <p className="text-reject text-xs">An http:// or https:// address.</p>}
            <p className="text-muted-foreground text-xs">
              Outside the private network the address must be <span className="font-mono">https://</span>{view.allow_insecure_public ? " (allowed over http on this server)" : ""}: results contain personal data. Redirects are not followed.
            </p>
          </div>
          <div className="flex gap-3">
            <div className="w-24 space-y-1.5">
              <Label htmlFor="webhook-timeout">Timeout (s)</Label>
              <Input id="webhook-timeout" type="number" min={1} max={60} value={form.timeout_s} onChange={(e) => set("timeout_s", Number(e.target.value))} />
            </div>
            <div className="w-24 space-y-1.5">
              <Label htmlFor="webhook-retries">Retries</Label>
              <Input id="webhook-retries" type="number" min={0} max={5} value={form.retries} onChange={(e) => set("retries", Number(e.target.value))} />
            </div>
          </div>
        </div>

        <div className="space-y-2 rounded-lg border p-3" data-testid="webhook-auth">
          <div className="flex items-center gap-2 text-sm font-medium"><KeyRound className="size-4" /> API key</div>
          <div className="grid gap-3 md:grid-cols-[180px_120px_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="webhook-auth-header" className="text-xs">Header</Label>
              <Input id="webhook-auth-header" value={form.auth_header} onChange={(e) => set("auth_header", e.target.value)} className="font-mono text-xs" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="webhook-auth-prefix" className="text-xs">Prefix</Label>
              <Input id="webhook-auth-prefix" value={form.auth_prefix} onChange={(e) => set("auth_prefix", e.target.value)} placeholder="e.g. Bearer " className="font-mono text-xs" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="webhook-api-key" className="text-xs">
                Key {saved.api_key_set && !removeKey && <span className="text-muted-foreground" data-testid="webhook-key-hint">— saved ({saved.api_key_hint}); type a new one to replace it</span>}
              </Label>
              <div className="flex gap-2">
                <Input id="webhook-api-key" type="password" autoComplete="new-password" value={key} disabled={removeKey}
                       onChange={(e) => setKey(e.target.value)} placeholder={saved.api_key_set ? "••••••••" : "the key your endpoint expects"} className="font-mono text-xs" />
                {saved.api_key_set && (
                  <Button variant="outline" size="sm" onClick={() => { setRemoveKey(!removeKey); setKey("") }} data-testid="webhook-key-remove">
                    {removeKey ? "Keep key" : "Remove key"}
                  </Button>
                )}
              </div>
            </div>
          </div>
          <p className="text-muted-foreground text-xs">
            Sent as <span className="font-mono">{form.auth_header || "X-API-Key"}: {form.auth_prefix}&lt;key&gt;</span>. The key is stored on the server and never shown again.
          </p>
        </div>

        <div className="space-y-2">
          <Label className="text-sm">Send results with status</Label>
          <div className="flex flex-wrap gap-4">
            {STATUSES.map((s) => (
              <label key={s} className="flex items-center gap-2 text-sm">
                <Checkbox aria-label={`Send ${s}`} data-testid={`webhook-status-${s}`} checked={form.statuses.includes(s)}
                          onCheckedChange={(on) => set("statuses", on ? STATUSES.filter((x) => x === s || form.statuses.includes(x)) : form.statuses.filter((x) => x !== s))} />
                {s}
              </label>
            ))}
          </div>
          {form.statuses.length === 0 && <p className="text-reject text-xs">Choose at least one status.</p>}
        </div>

        <details className="text-muted-foreground rounded-lg border p-3 text-xs">
          <summary className="text-foreground cursor-pointer text-sm">What is sent</summary>
          <pre className="bg-muted mt-2 overflow-x-auto rounded p-2 font-mono text-[11px]">{`POST ${form.url || "<url>"}
Content-Type: application/json
${form.auth_header || "X-API-Key"}: ${form.auth_prefix}<key>
X-CardAgent-Event: validation.completed
X-CardAgent-Delivery: dlv_…   (same on every attempt: ignore duplicates)
X-CardAgent-Attempt: 1

{"event": "validation.completed", "delivery_id": "dlv_…", "created_at": "…",
 "source": "api" | "stream" | "resend", "request_id": "…", "run_id": "…",
 "status": "ACCEPT" | "REVIEW" | "REJECT",
 "result": { …the response the caller got… }}`}</pre>
          <p className="mt-2">Answer with any 2xx. A network error, a timeout, 429 or 5xx is tried again (after 1, 4, 10, 30, 60 s); other answers fail at once.</p>
        </details>

        {test && <TestResult r={test} />}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={sendTest} disabled={busy !== null || !form.url.trim() || !urlOk} data-testid="webhook-test">
          {busy === "test" ? <Loader2 className="animate-spin" /> : <Send />} Send test
        </Button>
        <span className="flex-1" />
        {dirty && <Button variant="ghost" onClick={() => { setForm(pick(saved)); setKey(""); setRemoveKey(false) }} disabled={busy !== null}>Discard</Button>}
        <Button onClick={save} disabled={busy !== null || !dirty || !urlOk || form.statuses.length === 0 || (form.enabled && !form.url.trim())} data-testid="webhook-save">
          {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save
        </Button>
      </CardFooter>
      <ConfirmDialog
        open={resetting}
        onOpenChange={setResetting}
        title="Reset the webhook?"
        description="The webhook is switched off and its URL and key are removed. The delivery log is kept."
        confirmLabel="Reset"
        destructive
        onConfirm={async () => {
          const v = await api.resetWebhook()
          qc.setQueryData(["webhook", "config"], v)
          toast.success("Webhook reset (off)")
        }}
      />
    </Card>
  )
}

function TestResult({ r }: { r: WebhookTestResult }) {
  return (
    <div className={cn("space-y-2 rounded-lg border p-3", r.ok ? "border-accept/40 bg-accept/5" : "border-reject/40 bg-reject/5")} data-testid="webhook-test-result">
      <div className="flex items-center gap-2 text-sm font-medium">
        {r.ok ? <CheckCircle2 className="text-accept size-4" /> : <XCircle className="text-reject size-4" />}
        {r.ok ? "Test delivered" : "Test failed"}
        <span className="text-muted-foreground font-normal">{r.http_status ? `HTTP ${r.http_status}` : r.error} · {r.ms} ms</span>
      </div>
      {r.response && <div className="text-xs"><span className="text-muted-foreground">Answer: </span><span className="font-mono break-all">{r.response}</span></div>}
      {!r.ok && r.error && r.http_status && <div className="text-reject text-xs">{r.error}</div>}
      <details className="text-xs">
        <summary className="cursor-pointer">Request sent</summary>
        <pre className="bg-muted mt-1 overflow-x-auto rounded p-2 font-mono text-[11px]">{`${r.request.method} ${r.request.url}\n${Object.entries(r.request.headers).map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${JSON.stringify(r.payload, null, 2)}`}</pre>
      </details>
    </div>
  )
}

function Deliveries({ enabled }: { enabled: boolean }) {
  const [only, setOnly] = React.useState<"all" | "failed">("all")
  const d = useWebhookDeliveries(only === "failed" ? "failed" : undefined)
  const [busy, setBusy] = React.useState<string | null>(null)
  const resend = async (x: WebhookDelivery) => {
    setBusy(x.id)
    try {
      const r = await api.resendDelivery(x.id)
      toast.success(`Sent again as ${r.delivery_id}`)
      d.refetch()
    } catch (e) {
      toastError(e, "Not sent again")
    } finally {
      setBusy(null)
    }
  }
  return (
    <Card data-testid="deliveries-card">
      <CardHeader>
        <CardTitle>Deliveries</CardTitle>
        <CardDescription>The latest deliveries from every API server, newest first (updated every 5 s). No result data is kept here; a failed delivery can be sent again from its stored run.</CardDescription>
        <CardAction className="flex items-center gap-2">
          <div role="radiogroup" aria-label="Show" className="bg-muted inline-flex gap-0.5 rounded-md p-0.5">
            {(["all", "failed"] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={only === v} data-testid={`deliveries-${v}`}
                      className={cn("rounded px-2.5 py-1 text-xs", only === v ? "bg-background font-medium shadow-sm" : "text-muted-foreground")}
                      onClick={() => setOnly(v)}>{v === "all" ? "All" : "Failed"}</button>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={() => d.refetch()} disabled={d.isFetching}><RefreshCw className={cn(d.isFetching && "animate-spin")} /> Refresh</Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {d.error ? <ErrorState error={d.error} onRetry={() => d.refetch()} compact /> : !d.data ? <LoadingRows rows={3} /> :
          d.data.items.length === 0 ? (
            <EmptyState icon={<Webhook />} title={only === "failed" ? "No failed deliveries" : "No deliveries yet"}>
              {enabled ? "Results appear here as cards are validated." : "Switch the webhook on and save; results then appear here as cards are validated."}
            </EmptyState>
          ) : (
            <Table data-testid="deliveries-table">
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Request</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead>Delivery</TableHead>
                  <TableHead className="text-right">HTTP</TableHead>
                  <TableHead className="text-right">Attempts</TableHead>
                  <TableHead className="text-right">Time</TableHead>
                  <TableHead>Error</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.data.items.map((x) => (
                  <TableRow key={x.id} data-testid={`delivery-${x.id}`}>
                    <TableCell className="whitespace-nowrap">
                      <div className="text-sm">{relTime(x.created_at)}</div>
                      <div className="text-muted-foreground font-mono text-[10px]">{x.id}</div>
                    </TableCell>
                    <TableCell className="font-mono text-[11px]">
                      <div>{x.request_id ?? "—"}</div>
                      <div className="text-muted-foreground">{x.source}{x.resend_of ? " · resend" : ""}</div>
                    </TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px]">{x.status}</Badge></TableCell>
                    <TableCell><Badge variant="outline" className={cn("text-[10px]", STATE_TONE[x.state])} data-testid={`delivery-state-${x.id}`}>{x.state}</Badge></TableCell>
                    <TableCell className="text-right tabular-nums">{x.http_status ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{x.attempts}</TableCell>
                    <TableCell className="text-right tabular-nums whitespace-nowrap">{x.ms != null ? `${x.ms} ms` : "—"}</TableCell>
                    <TableCell className="text-reject max-w-64 truncate text-xs" title={x.error ?? ""}>{x.error ?? ""}</TableCell>
                    <TableCell className="text-right">
                      {x.state === "failed" && x.run_id && (
                        <Button variant="ghost" size="sm" onClick={() => resend(x)} disabled={busy !== null || !enabled} data-testid={`delivery-resend-${x.id}`}>
                          {busy === x.id ? <Loader2 className="animate-spin" /> : <Send />} Resend
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
      </CardContent>
    </Card>
  )
}
