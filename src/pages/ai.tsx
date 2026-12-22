// Admin: AI classification (switchable, connection + how its answer is used), OCR + AI and result messages
// (switchable, same connection) and API keys for validation.
// Server: /v1/ai/config, /v1/ai/test, /v1/access (docs/API.md §9, docs/AI_CLASSIFICATION.md).
import * as React from "react"
import { Bot, CheckCircle2, FlaskConical, KeyRound, MessageSquareText, ScanText, Loader2, Plug, Plus, RotateCcw, Save, ShieldCheck, Trash2, XCircle } from "lucide-react"
import { toast } from "sonner"
import { useQueryClient } from "@tanstack/react-query"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AdminRequired, ConfirmDialog, CopyButton, ErrorState, LoadingRows, PageHeader } from "@/components/common"
import { qk, useAccess, useAiConfig } from "@/api/queries"
import { api } from "@/api/endpoints"
import type { AccessView, AiConfig, AiConfigPatch, AiConfigView, AiTestResult, ApiKeyCreated, MessageRequest, OcrAiRequest } from "@/api/types"
import { MessageOptions, RequestSettings, TryMessageDialog, TryOcrDialog } from "@/components/ai-request"
import { useConnection } from "@/auth/connection"
import { relTime } from "@/lib/format"

type Form = Pick<AiConfig, "provider" | "endpoint" | "model" | "mode" | "weight" | "min_confidence" | "min_evidence" |
  "max_candidates" | "review_ai_decisions" | "send_ocr_text" | "timeout_s">
const FORM_KEYS: (keyof Form)[] = ["provider", "endpoint", "model", "mode", "weight", "min_confidence", "min_evidence",
  "max_candidates", "review_ai_decisions", "send_ocr_text", "timeout_s"]

const pick = (c: AiConfig): Form => Object.fromEntries(FORM_KEYS.map((k) => [k, c[k]])) as Form

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export default function AiPage() {
  const { isAdmin } = useConnection()
  if (!isAdmin) return <AdminRequired what="AI classification and API keys" />
  return (
    <div className="space-y-6">
      <PageHeader
        title="AI & API keys"
        description="Optional AI classification, OCR + AI and result messages from a self-hosted model, and the API keys clients need for validation. Changes apply on every server within 5 seconds, without a restart."
      />
      <AiCard />
      <AiFieldsCard />
      <KeysCard />
    </div>
  )
}

// ======================================================================= AI classification
function AiCard() {
  const q = useAiConfig()
  if (q.isLoading) return <Card><CardContent className="pt-6"><LoadingRows rows={4} /></CardContent></Card>
  if (q.error || !q.data) return <Card><CardContent className="pt-6"><ErrorState error={q.error} onRetry={() => q.refetch()} /></CardContent></Card>
  return <AiForm view={q.data} />
}

function AiForm({ view }: { view: AiConfigView }) {
  const qc = useQueryClient()
  const saved = view.config
  const [form, setForm] = React.useState<Form>(() => pick(saved))
  const [key, setKey] = React.useState("")              // new secret typed by the admin ("" = unchanged)
  const [clearKey, setClearKey] = React.useState(false)
  const [busy, setBusy] = React.useState<"save" | "test" | "toggle" | null>(null)
  const [test, setTest] = React.useState<AiTestResult | null>(null)
  const [reset, setReset] = React.useState(false)

  const apply = (v: AiConfigView) => {
    qc.setQueryData(qk.ai, v)
    setForm(pick(v.config))
    setKey("")
    setClearKey(false)
  }

  const patch: AiConfigPatch = Object.fromEntries(FORM_KEYS.filter((k) => form[k] !== saved[k]).map((k) => [k, form[k]]))
  if (key.trim()) patch.api_key = key.trim()
  else if (clearKey) patch.api_key = ""
  const dirty = Object.keys(patch).length > 0
  const configured = !!(saved.endpoint && saved.model)
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm({ ...form, [k]: v })

  const save = async () => {
    setBusy("save")
    try {
      apply(await api.patchAiConfig(patch))
      toast.success("AI settings saved")
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setBusy(null)
    }
  }

  const toggle = async (on: boolean) => {
    setBusy("toggle")
    try {
      const v = await api.patchAiConfig({ enabled: on })
      qc.setQueryData(qk.ai, v)
      toast.success(on ? "AI classification switched on" : "AI classification switched off")
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setBusy(null)
    }
  }

  const runTest = async () => {
    setBusy("test")
    setTest(null)
    try {
      setTest(await api.testAi(patch))                 // tests the form as typed, unsaved changes included
    } catch (e) {
      setTest({ ok: false, detail: errText(e), latency_ms: 0, url: "", model: form.model })
    } finally {
      setBusy(null)
    }
  }

  const status = !saved.enabled ? (
    <Badge variant="outline">Off</Badge>
  ) : view.circuit_open ? (
    <Badge variant="destructive">On · endpoint failing (paused)</Badge>
  ) : view.active ? (
    <Badge className="bg-emerald-600 text-white">On</Badge>
  ) : (
    <Badge variant="destructive">On · not active</Badge>
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Bot className="size-5" /> AI classification {status}</CardTitle>
        <CardDescription>
          A self-hosted vision model gives an extra opinion on which card a photo shows. Off = no AI call and exactly the same results as without it.
        </CardDescription>
        <CardAction className="flex items-center gap-2">
          <Label htmlFor="ai-enabled" className="text-sm">Enabled</Label>
          <Switch id="ai-enabled" checked={saved.enabled} disabled={busy !== null || (!saved.enabled && !configured)}
                  onCheckedChange={toggle} aria-label="AI classification enabled" />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-6">
        {!configured && (
          <Alert>
            <Plug className="size-4" />
            <AlertTitle>Not connected yet</AlertTitle>
            <AlertDescription>Set the endpoint and model, test the connection and save. Then switch it on.</AlertDescription>
          </Alert>
        )}

        <section className="grid gap-4 md:grid-cols-2">
          <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase md:col-span-2">Connection</h3>
          <Field label="Provider" help="OpenAI-compatible covers vLLM, LM Studio, LocalAI, llama.cpp server and Ollama's /v1.">
            <Select value={form.provider} onValueChange={(v) => set("provider", v as Form["provider"])}>
              <SelectTrigger id="ai-provider" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="openai">OpenAI-compatible API</SelectItem>
                <SelectItem value="ollama">Ollama (native API)</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Model" help="Must accept images, e.g. qwen2.5vl:7b.">
            <Input id="ai-model" value={form.model} onChange={(e) => set("model", e.target.value)} placeholder="qwen2.5vl:7b" className="font-mono" />
          </Field>
          <Field label="Endpoint" className="md:col-span-2"
                 help={view.allow_public_endpoints ? "Public endpoints are allowed on this server (settings.yaml)." : "Must be inside the private network, e.g. http://vlm:11434/v1. Public AI services are refused."}>
            <Input id="ai-endpoint" value={form.endpoint} onChange={(e) => set("endpoint", e.target.value)} placeholder="http://vlm:11434/v1" className="font-mono" />
          </Field>
          <Field label="Secret key" className="md:col-span-2"
                 help={saved.api_key_set ? `A key is saved (${saved.api_key_hint}). Type a new one to replace it.` : "Optional. Sent as Authorization: Bearer <key>. Never shown again after saving."}>
            <div className="flex gap-2">
              <Input id="ai-key" type="password" autoComplete="off" value={key} disabled={clearKey}
                     onChange={(e) => setKey(e.target.value)} placeholder={saved.api_key_set ? `•••••••• ${saved.api_key_hint ?? ""}` : "none"} className="font-mono" />
              {saved.api_key_set && (
                <Button type="button" variant={clearKey ? "secondary" : "outline"} onClick={() => { setClearKey(!clearKey); setKey("") }}>
                  {clearKey ? "Keep key" : "Remove key"}
                </Button>
              )}
            </div>
          </Field>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase md:col-span-2">How the answer is used</h3>
          <Field label="Mode" className="md:col-span-2" help={view.modes[form.mode]}>
            <Select value={form.mode} onValueChange={(v) => set("mode", v as Form["mode"])}>
              <SelectTrigger id="ai-mode" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="tie_break">Tie-break — only when the evidence is ambiguous</SelectItem>
                <SelectItem value="signal">Signal — every request, weighted in the score</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          {form.mode === "signal" && (
            <Num label="Weight" k="weight" form={form} set={set} min={0} max={0.5} step={0.05} help="AI share of the family / variant score (0–0.5)." />
          )}
          <Num label="Minimum AI confidence" k="min_confidence" form={form} set={set} min={0} max={1} step={0.05} help="Answers below this are ignored." />
          <Num label="Minimum evidence" k="min_evidence" form={form} set={set} min={0} max={1} step={0.05} help="Tie-break: the AI may only pick a candidate that already scores at least this." />
          <Num label="Candidates shown" k="max_candidates" form={form} set={set} min={2} max={10} step={1} help="Top candidates from the evidence ranking." />
          <Num label="Timeout (s)" k="timeout_s" form={form} set={set} min={1} max={120} step={1} help="Per call. Repeated failures pause the AI for a minute." />
          <Toggle label="Send AI decisions to review" k="review_ai_decisions" form={form} set={set}
                  help="When the AI changes the decided card or variant: reason AI_ASSISTED, status REVIEW. Keep on until an evaluation shows the AI can be trusted." />
          <Toggle label="Include the OCR text" k="send_ocr_text" form={form} set={set} help="The text read from the card is added to the prompt." />
        </section>

        {test && (
          <Alert variant={test.ok ? "default" : "destructive"}>
            {test.ok ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
            <AlertTitle>{test.ok ? `Connected — ${test.model} answered in ${test.latency_ms} ms` : "Connection test failed"}</AlertTitle>
            <AlertDescription className="font-mono text-xs break-all">{test.ok ? test.url : test.detail}</AlertDescription>
          </Alert>
        )}
      </CardContent>
      <CardFooter className="flex flex-wrap justify-between gap-2">
        <Button variant="ghost" onClick={() => setReset(true)} disabled={busy !== null}><RotateCcw /> Reset to defaults</Button>
        <div className="flex flex-wrap gap-2">
          {dirty && <Button variant="ghost" onClick={() => { setForm(pick(saved)); setKey(""); setClearKey(false) }} disabled={busy !== null}>Discard</Button>}
          <Button variant="outline" onClick={runTest} disabled={busy !== null || !form.endpoint || !form.model}>
            {busy === "test" ? <Loader2 className="animate-spin" /> : <Plug />} Test connection
          </Button>
          <Button onClick={save} disabled={busy !== null || !dirty}>
            {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save
          </Button>
        </div>
      </CardFooter>
      <ConfirmDialog open={reset} onOpenChange={setReset} destructive title="Reset the AI settings?"
        description="Switches every AI feature off (classification, OCR + AI, result messages) and removes the endpoint, model and secret key."
        confirmLabel="Reset"
        onConfirm={async () => {
          apply(await api.resetAiConfig())
          setTest(null)
          toast.success("AI settings reset")
        }} />
    </Card>
  )
}

function Field({ label, help, className, children }: { label: string; help?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <Label>{label}</Label>
      {children}
      {help && <p className="text-muted-foreground text-xs">{help}</p>}
    </div>
  )
}

type NumKey = "weight" | "min_confidence" | "min_evidence" | "max_candidates" | "timeout_s"
function Num({ label, k, form, set, min, max, step, help }: {
  label: string; k: NumKey; form: Form; set: <K extends keyof Form>(k: K, v: Form[K]) => void
  min: number; max: number; step: number; help: string
}) {
  return (
    <Field label={label} help={help}>
      <Input id={`ai-${k}`} type="number" inputMode="decimal" min={min} max={max} step={step} value={String(form[k])}
             onChange={(e) => e.target.value !== "" && set(k, Number(e.target.value))} className="font-mono" />
    </Field>
  )
}

function Toggle({ label, k, form, set, help }: {
  label: string; k: "review_ai_decisions" | "send_ocr_text"; form: Form
  set: <K extends keyof Form>(k: K, v: Form[K]) => void; help: string
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-md border p-3">
      <div className="space-y-1">
        <Label htmlFor={`ai-${k}`}>{label}</Label>
        <p className="text-muted-foreground text-xs">{help}</p>
      </div>
      <Switch id={`ai-${k}`} checked={form[k]} onCheckedChange={(v) => set(k, v)} />
    </div>
  )
}

// ======================================================================= OCR + AI
type FieldsForm = Pick<AiConfig, "fields_min_confidence" | "fields_require_in_text" | "fields_review" | "fields_card_type">
const FIELDS_KEYS: (keyof FieldsForm)[] = ["fields_min_confidence", "fields_require_in_text", "fields_review", "fields_card_type"]
const pickFields = (c: AiConfig): FieldsForm => Object.fromEntries(FIELDS_KEYS.map((k) => [k, c[k]])) as FieldsForm

function AiFieldsCard() {
  const q = useAiConfig()
  if (q.isLoading || q.error || !q.data) return null                 // the classification card shows the state
  return (
    <>
      <AiFieldsForm key={`f-${q.data.updated_at ?? "defaults"}`} view={q.data} />
      <MessageCard key={`m-${q.data.updated_at ?? "defaults"}`} view={q.data} />
    </>
  )
}

function useAiPatch() {
  const qc = useQueryClient()
  const [busy, setBusy] = React.useState<string | null>(null)
  const run = async (what: string, body: AiConfigPatch, ok: string) => {
    setBusy(what)
    try {
      const v = await api.patchAiConfig(body)
      qc.setQueryData(qk.ai, v)
      toast.success(ok)
      return v
    } catch (e) {
      toast.error(errText(e))
      return null
    } finally {
      setBusy(null)
    }
  }
  return { busy, run }
}

function featureBadge(on: boolean, active: boolean | undefined, paused: boolean) {
  if (!on) return <Badge variant="outline">Off</Badge>
  if (paused) return <Badge variant="destructive">On · endpoint failing (paused)</Badge>
  return active ? <Badge className="bg-emerald-600 text-white">On</Badge> : <Badge variant="destructive">On · not active</Badge>
}

function ConnectionNote({ saved, testid }: { saved: AiConfig; testid: string }) {
  if (saved.endpoint && saved.model) {
    return (
      <p className="text-muted-foreground text-xs" data-testid={testid}>
        Uses the connection above: <span className="text-foreground font-mono">{saved.model}</span> at <span className="text-foreground font-mono">{saved.endpoint}</span>{saved.enabled ? "" : " (AI classification can stay off)"}. Only text is sent, no photo.
      </p>
    )
  }
  return (
    <Alert>
      <Plug className="size-4" />
      <AlertTitle>Not connected yet</AlertTitle>
      <AlertDescription>Set the endpoint and model in AI classification above and save. Then switch this on.</AlertDescription>
    </Alert>
  )
}

function AiFieldsForm({ view }: { view: AiConfigView }) {
  const saved = view.config
  const { busy, run } = useAiPatch()
  const [form, setForm] = React.useState<FieldsForm>(() => pickFields(saved))
  const [req, setReq] = React.useState<OcrAiRequest | undefined>(saved.ocr_ai_request)
  const [resetKey, setResetKey] = React.useState(0)
  const [trying, setTrying] = React.useState(false)
  const configured = !!(saved.endpoint && saved.model)
  const reqDirty = JSON.stringify(req) !== JSON.stringify(saved.ocr_ai_request)
  const patch: AiConfigPatch = {
    ...Object.fromEntries(FIELDS_KEYS.filter((k) => form[k] !== saved[k]).map((k) => [k, form[k]])),
    ...(reqDirty && req ? { ocr_ai_request: req } : {}),
  }
  const dirty = Object.keys(patch).length > 0
  const set = <K extends keyof FieldsForm>(k: K, v: FieldsForm[K]) => setForm({ ...form, [k]: v })
  const discard = () => { setForm(pickFields(saved)); setReq(saved.ocr_ai_request); setResetKey((n) => n + 1) }

  return (
    <Card data-testid="ai-fields-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ScanText className="size-5" /> OCR + AI {featureBadge(saved.fields_enabled, view.fields_active, view.circuit_open)}</CardTitle>
        <CardDescription>
          On top of the pipeline: fields the marked field box could not read are read by the connected model from the full-card OCR text, in the field's format. When classification cannot recognise the card, the model names the card type from the OCR text, and the card goes to review. Off = no call and exactly the same results.
        </CardDescription>
        <CardAction className="flex items-center gap-2">
          <Label htmlFor="ai-fields-enabled" className="text-sm">Enabled</Label>
          <Switch id="ai-fields-enabled" checked={saved.fields_enabled} disabled={busy !== null || (!saved.fields_enabled && !configured)}
                  aria-label="OCR + AI enabled"
                  onCheckedChange={(on) => run("toggle", { fields_enabled: on }, on ? "OCR + AI switched on" : "OCR + AI switched off")} />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <ConnectionNote saved={saved} testid="ai-fields-connection" />
        <section className="grid gap-4 md:grid-cols-2">
          <FieldsToggle label="Card type when classification fails" k="fields_card_type" form={form} set={set}
                        help="The model picks the programme from the OCR text. Such a card is never accepted automatically: reason AI_CARD_TYPE, status REVIEW." />
          <Field label="Minimum AI confidence" help="AI answers (fields and card type) below this are not used.">
            <Input id="ai-fields-min-confidence" type="number" inputMode="decimal" min={0} max={1} step={0.05} value={String(form.fields_min_confidence)}
                   onChange={(e) => e.target.value !== "" && set("fields_min_confidence", Number(e.target.value))} className="font-mono" />
          </Field>
          <FieldsToggle label="Value must be in the OCR text" k="fields_require_in_text" form={form} set={set}
                        help="The model may pick and clean text the OCR read, never invent a value. Recommended." />
          <FieldsToggle label="Send AI-read fields to review" k="fields_review" form={form} set={set}
                        help="A field filled or replaced by the AI adds reason AI_FIELDS (status REVIEW)." />
        </section>
        {req && <RequestSettings key={resetKey} section="ocr" value={req} onChange={(v) => setReq(v as OcrAiRequest)} view={view} />}
      </CardContent>
      <CardFooter className="flex flex-wrap gap-2">
        {req && view.recommended && (
          <>
            <Button variant="outline" disabled={busy !== null}
                    onClick={() => { setReq(view.recommended!.ocr_ai_request); setResetKey((n) => n + 1); toast.info("Recommended request settings filled in: Save to keep them") }}>
              <RotateCcw /> Recommended settings
            </Button>
            <Button variant="outline" disabled={!configured} onClick={() => setTrying(true)}><FlaskConical /> Try it…</Button>
          </>
        )}
        <span className="flex-1" />
        {dirty && <Button variant="ghost" onClick={discard} disabled={busy !== null}>Discard</Button>}
        <Button onClick={() => run("save", patch, "OCR + AI saved")} disabled={busy !== null || !dirty}>
          {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save
        </Button>
      </CardFooter>
      {trying && req && <TryOcrDialog settings={req} onClose={() => setTrying(false)} />}
    </Card>
  )
}

function MessageCard({ view }: { view: AiConfigView }) {
  const saved = view.config
  const { busy, run } = useAiPatch()
  const configured = !!(saved.endpoint && saved.model)
  const [req, setReq] = React.useState<MessageRequest | undefined>(saved.message_request)
  const [resetKey, setResetKey] = React.useState(0)
  const [trying, setTrying] = React.useState(false)
  const dirty = JSON.stringify(req) !== JSON.stringify(saved.message_request)
  const languages = view.languages ?? []
  return (
    <Card data-testid="ai-message-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><MessageSquareText className="size-5" /> Result message {featureBadge(saved.message_enabled, view.message_active, view.circuit_open)}</CardTitle>
        <CardDescription>
          Every result with a reason gets a <span className="font-mono">message</span> (rejected, sent to review, …): one text for the person who sent the card, from all the reasons (glare, low resolution, back side missing, failed custom rules …), worded for the status. On: the model writes it from the reasons and the status. Off, or if the model does not answer: it is built from the reasons.
        </CardDescription>
        <CardAction className="flex items-center gap-2">
          <Label htmlFor="ai-message-enabled" className="text-sm">AI writes it</Label>
          <Switch id="ai-message-enabled" checked={saved.message_enabled} disabled={busy !== null || (!saved.message_enabled && !configured)}
                  aria-label="AI result message enabled"
                  onCheckedChange={(on) => run("toggle", { message_enabled: on }, on ? "AI result messages switched on" : "AI result messages switched off")} />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        <ConnectionNote saved={saved} testid="ai-message-connection" />
        {req && (
          <>
            <MessageOptions value={req} onChange={setReq} languages={languages} />
            <RequestSettings key={resetKey} section="message" value={req} onChange={(v) => setReq(v as MessageRequest)} view={view} />
          </>
        )}
      </CardContent>
      {req && (
        <CardFooter className="flex flex-wrap gap-2">
          {view.recommended && (
            <Button variant="outline" disabled={busy !== null}
                    onClick={() => {
                      const r = view.recommended!.message_request
                      setReq({ ...r, languages: req.languages, tone: req.tone, max_chars: req.max_chars, next_step: req.next_step })
                      setResetKey((n) => n + 1)
                      toast.info("Recommended request settings filled in (languages and wording kept): Save to keep them")
                    }}>
              <RotateCcw /> Recommended settings
            </Button>
          )}
          <Button variant="outline" disabled={!configured} onClick={() => setTrying(true)}><FlaskConical /> Try it…</Button>
          <span className="flex-1" />
          {dirty && <Button variant="ghost" onClick={() => { setReq(saved.message_request); setResetKey((n) => n + 1) }} disabled={busy !== null}>Discard</Button>}
          <Button onClick={() => run("save", { message_request: req }, "Result message saved")} disabled={busy !== null || !dirty}>
            {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save
          </Button>
        </CardFooter>
      )}
      {trying && req && <TryMessageDialog settings={req} languages={languages} onClose={() => setTrying(false)} />}
    </Card>
  )
}

function FieldsToggle({ label, k, form, set, help }: {
  label: string; k: "fields_require_in_text" | "fields_review" | "fields_card_type"; form: FieldsForm
  set: <K extends keyof FieldsForm>(k: K, v: FieldsForm[K]) => void; help: string
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-md border p-3">
      <div className="space-y-1">
        <Label htmlFor={`ai-${k}`}>{label}</Label>
        <p className="text-muted-foreground text-xs">{help}</p>
      </div>
      <Switch id={`ai-${k}`} checked={form[k]} onCheckedChange={(v) => set(k, v)} />
    </div>
  )
}

// ======================================================================= API keys
function KeysCard() {
  const qc = useQueryClient()
  const q = useAccess()
  const [name, setName] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [created, setCreated] = React.useState<ApiKeyCreated | null>(null)
  const [revoke, setRevoke] = React.useState<{ id: string; name: string } | null>(null)
  const [requireOn, setRequireOn] = React.useState(false)

  const update = (v: AccessView) => qc.setQueryData(qk.access, v)

  if (q.isLoading) return <Card><CardContent className="pt-6"><LoadingRows rows={3} /></CardContent></Card>
  if (q.error || !q.data) return <Card><CardContent className="pt-6"><ErrorState error={q.error} onRetry={() => q.refetch()} /></CardContent></Card>
  const acc = q.data

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const k = await api.createApiKey(name.trim())
      setCreated(k)
      setName("")
      update(await api.access())
    } catch (err) {
      toast.error(errText(err))
    } finally {
      setBusy(false)
    }
  }

  const setRequired = async (on: boolean) => {
    setBusy(true)
    try {
      update(await api.setRequireApiKey(on))
      toast.success(on ? "API keys are now required for validation" : "Validation is open again (no key needed)")
    } catch (err) {
      toast.error(errText(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="size-5" /> API keys for validation
          {acc.require_api_key ? <Badge className="bg-emerald-600 text-white">Required</Badge> : <Badge variant="outline">Not required</Badge>}
        </CardTitle>
        <CardDescription>
          Clients send the key in the <span className="font-mono">{acc.header}</span> header on {acc.applies_to.join(" and ")}. The admin token always works too.
        </CardDescription>
        <CardAction className="flex items-center gap-2">
          <Label htmlFor="require-key" className="text-sm">Require a key</Label>
          <Switch id="require-key" checked={acc.require_api_key} disabled={busy || (!acc.require_api_key && acc.keys.length === 0)}
                  onCheckedChange={(on) => (on ? setRequireOn(true) : setRequired(false))} aria-label="Require an API key" />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-4">
        {!acc.require_api_key && (
          <p className="text-muted-foreground text-sm">
            Validation is open to anyone who can reach the API. Create a key for each client, hand them out, then switch “Require a key” on.
          </p>
        )}
        <form onSubmit={create} className="flex flex-wrap items-end gap-2">
          <div className="min-w-56 flex-1 space-y-1.5">
            <Label htmlFor="key-name">New key for</Label>
            <Input id="key-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. pos-terminals, mobile-app" maxLength={80} />
          </div>
          <Button type="submit" disabled={busy || !name.trim()}>{busy ? <Loader2 className="animate-spin" /> : <Plus />} Create key</Button>
        </form>
        {acc.keys.length === 0 ? (
          <p className="text-muted-foreground text-sm">No keys yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow><TableHead>Name</TableHead><TableHead>Key</TableHead><TableHead>Created</TableHead><TableHead className="w-0" /></TableRow>
            </TableHeader>
            <TableBody>
              {acc.keys.map((k) => (
                <TableRow key={k.id}>
                  <TableCell className="font-medium">{k.name}</TableCell>
                  <TableCell className="font-mono text-xs">{k.prefix}…</TableCell>
                  <TableCell className="text-muted-foreground text-xs">{relTime(k.created_at)}</TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" onClick={() => setRevoke({ id: k.id, name: k.name })} aria-label={`Revoke ${k.name}`}>
                      <Trash2 /> Revoke
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <Dialog open={!!created} onOpenChange={(o) => !o && setCreated(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ShieldCheck className="size-5" /> Key for “{created?.name}”</DialogTitle>
            <DialogDescription>Copy it now and give it to the client. It is not shown again.</DialogDescription>
          </DialogHeader>
          <div className="bg-muted rounded-md p-3 font-mono text-sm break-all" data-testid="new-api-key">{created?.key}</div>
          <DialogFooter className="gap-2">
            {created && <CopyButton text={created.key} label="Copy key" />}
            <Button onClick={() => setCreated(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog open={requireOn} onOpenChange={setRequireOn} title="Require an API key?"
        description="Within 5 seconds, validation requests without a valid key get HTTP 401. Make sure every client has its key first."
        confirmLabel="Require keys"
        onConfirm={() => setRequired(true)} />
      <ConfirmDialog open={!!revoke} onOpenChange={(o) => !o && setRevoke(null)} destructive
        title={`Revoke “${revoke?.name}”?`}
        description="Clients using this key get HTTP 401 within 5 seconds. This cannot be undone; create a new key instead."
        confirmLabel="Revoke"
        onConfirm={async () => {
          if (!revoke) return
          try {
            update(await api.revokeApiKey(revoke.id))
            toast.success(`Revoked “${revoke.name}”`)
          } catch (err) {
            toast.error(errText(err))
          }
        }} />
    </Card>
  )
}
