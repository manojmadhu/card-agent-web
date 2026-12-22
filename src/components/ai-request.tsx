// Request settings for OCR + AI and the result message, the message's languages, and the Try it dialogs.
// Server: /v1/ai/config (ocr_ai_request, message_request), /v1/ai/try/* (docs/AI_CLASSIFICATION.md).
import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { ChevronDown, FlaskConical, Loader2, Plus, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { api } from "@/api/endpoints"
import { useCards } from "@/api/queries"
import type { AiConfigView, AiLanguage, AiTryCardType, AiTryFields, AiTryMessage, MessageRequest, OcrAiRequest } from "@/api/types"
import { cn } from "@/lib/utils"

type Section = "ocr" | "message"
type Req = OcrAiRequest | MessageRequest
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** Keys that differ from the recommended values. */
function changedKeys(value: Req, rec: Req | undefined): string[] {
  if (!rec) return []
  return (Object.keys(rec) as (keyof Req)[]).filter((k) => JSON.stringify(value[k]) !== JSON.stringify(rec[k])) as string[]
}

function NumberBox({ id, label, value, onChange, help, optional, step = "any" }: {
  id: string; label: string; value: number | null; onChange: (v: number | null) => void; help: string; optional?: boolean; step?: string
}) {
  const [text, setText] = React.useState(value === null ? "" : String(value))
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} inputMode="decimal" className="font-mono" value={text} placeholder={optional ? "Off" : undefined} step={step}
             onChange={(e) => {
               setText(e.target.value)
               const t = e.target.value.trim()
               if (t === "" && optional) onChange(null)
               else if (t !== "" && Number.isFinite(Number(t))) onChange(Number(t))
             }} />
      <p className="text-muted-foreground text-xs">{help}</p>
    </div>
  )
}

function Instructions({ id, label, value, recommended, fixed, onChange }: {
  id: string; label: string; value: string | null; recommended: string; fixed: string; onChange: (v: string | null) => void
}) {
  const text = value ?? recommended
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        <span className="text-muted-foreground text-xs">{value === null ? "recommended · " : ""}{text.length} / 4000</span>
      </div>
      <Textarea id={id} rows={5} value={text} maxLength={4000} className="text-sm leading-relaxed"
                onChange={(e) => onChange(e.target.value.trim() === recommended.trim() || !e.target.value.trim() ? null : e.target.value)} />
      <div className="bg-muted/60 space-y-1 rounded-md border border-dashed p-2.5" data-testid={`${id}-fixed`}>
        <p className="text-muted-foreground text-[11px] font-semibold tracking-wide">ALWAYS ADDED BY THE SERVER · READ-ONLY</p>
        <pre className="text-foreground/80 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">{fixed}</pre>
      </div>
    </div>
  )
}

/** The collapsible Request settings of one section. */
export function RequestSettings({ section, value, onChange, view }: {
  section: Section; value: Req; onChange: (v: Req) => void; view: AiConfigView
}) {
  const rec = section === "ocr" ? view.recommended?.ocr_ai_request : view.recommended?.message_request
  const changed = changedKeys(value, rec).filter((k) => !["languages", "tone", "max_chars", "next_step"].includes(k))
  const set = <K extends keyof Req>(k: K, v: Req[K]) => onChange({ ...value, [k]: v } as Req)
  const p = section === "ocr" ? "ocr" : "msg"
  const ri = view.recommended_instructions
  const fixed = view.fixed_prompt
  const ocr = section === "ocr" ? (value as OcrAiRequest) : null
  const msg = section === "message" ? (value as MessageRequest) : null
  return (
    <Collapsible className="rounded-lg border" data-testid={`${p}-request-settings`}>
      <CollapsibleTrigger className="hover:bg-accent/50 group flex w-full items-center gap-2 rounded-lg p-3 text-left">
        <ChevronDown className="size-4 transition-transform group-data-[state=closed]:-rotate-90" />
        <span className="text-sm font-medium">Request settings</span>
        <span className="text-muted-foreground hidden flex-1 text-xs sm:block">
          {section === "ocr" ? "How the request to the model is made, for fields and for the card type." : "One request writes every language."}
        </span>
        {changed.length ? (
          <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200" data-testid={`${p}-changed`}>
            {changed.length} changed from recommended
          </Badge>
        ) : (
          <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">Recommended</Badge>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-4 border-t p-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor={`${p}-model`}>Model for this section</Label>
            <Input id={`${p}-model`} className="font-mono" value={value.model ?? ""} placeholder={`${view.config.model || "the connection's model"} (the connection's model)`}
                   onChange={(e) => set("model", e.target.value.trim() ? e.target.value : null)} />
            <p className="text-muted-foreground text-xs">
              Empty = the connection's model. Same endpoint and key; the model must be served there.{section === "ocr" ? " A text-only model is enough here." : " For Arabic or Urdu, a model that writes them well."}
            </p>
          </div>
          <NumberBox id={`${p}-temperature`} label="Temperature" value={value.temperature} onChange={(v) => set("temperature", v ?? 0)}
                     help={`0 to 2. Recommended ${rec?.temperature ?? "—"}${section === "ocr" ? ": the same answer every time." : ": natural, still steady."}`} />
          <NumberBox id={`${p}-top-p`} label="Top P" value={value.top_p} onChange={(v) => set("top_p", v ?? 1)} help={`0 to 1. Recommended ${rec?.top_p ?? "—"}.`} />
          <NumberBox id={`${p}-top-k`} label="Top K" value={value.top_k} optional onChange={(v) => set("top_k", v)} step="1"
                     help={`Empty = not sent.${rec?.top_k ? ` Recommended ${rec.top_k}.` : ""} Some OpenAI-compatible servers refuse it.`} />
          <NumberBox id={`${p}-seed`} label="Seed" value={value.seed} optional onChange={(v) => set("seed", v)} step="1" help="Repeatable answers, where the server supports it." />
          {ocr ? (
            <>
              <NumberBox id="ocr-tokens-fields" label="Max tokens · fields" value={ocr.max_tokens_fields} step="1"
                         onChange={(v) => set("max_tokens_fields" as keyof Req, (v ?? 600) as never)} help="16 to 4096. Recommended 600." />
              <NumberBox id="ocr-tokens-card-type" label="Max tokens · card type" value={ocr.max_tokens_card_type} step="1"
                         onChange={(v) => set("max_tokens_card_type" as keyof Req, (v ?? 120) as never)} help="16 to 4096. Recommended 120." />
            </>
          ) : (
            <NumberBox id="msg-tokens" label="Max tokens" value={msg!.max_tokens} step="1"
                       onChange={(v) => set("max_tokens" as keyof Req, (v ?? 400) as never)} help="16 to 4096. Recommended 400 (about 200 a language)." />
          )}
          <NumberBox id={`${p}-timeout`} label="Timeout (seconds)" value={value.timeout_s} onChange={(v) => set("timeout_s", v ?? 10)}
                     help={`1 to 120. Recommended ${rec?.timeout_s ?? "—"}.`} />
          <div className="flex items-start justify-between gap-3 rounded-md border p-3">
            <div className="space-y-1">
              <Label htmlFor={`${p}-json`}>JSON mode</Label>
              <p className="text-muted-foreground text-xs">Ask the server for JSON only. Off if it refuses.</p>
            </div>
            <Switch id={`${p}-json`} checked={value.json_mode} onCheckedChange={(v) => set("json_mode", v)} aria-label="JSON mode" />
          </div>
        </div>
        {ocr ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <Instructions id="ocr-ins-fields" label="Instructions · reading fields (system prompt)" value={ocr.instructions_fields}
                          recommended={ri?.fields ?? ""} fixed={fixed?.fields ?? ""} onChange={(v) => set("instructions_fields" as keyof Req, v as never)} />
            <Instructions id="ocr-ins-card-type" label="Instructions · card type (system prompt)" value={ocr.instructions_card_type}
                          recommended={ri?.card_type ?? ""} fixed={fixed?.card_type ?? ""} onChange={(v) => set("instructions_card_type" as keyof Req, v as never)} />
          </div>
        ) : (
          <Instructions id="msg-ins" label="Instructions (system prompt)" value={msg!.instructions} recommended={ri?.message ?? ""}
                        fixed={fixed?.message ?? ""} onChange={(v) => set("instructions" as keyof Req, v as never)} />
        )}
        <p className="text-muted-foreground text-xs">
          The answer checks do not change: {section === "ocr" ? "the field's format, the minimum confidence, the value in the OCR text, a registered programme id." : "every language at most the maximum length; a missing language uses the built-in text."}
        </p>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Languages, tone, length and next step of the result message. */
export function MessageOptions({ value, onChange, languages }: { value: MessageRequest; onChange: (v: MessageRequest) => void; languages: AiLanguage[] }) {
  const set = <K extends keyof MessageRequest>(k: K, v: MessageRequest[K]) => onChange({ ...value, [k]: v })
  const byCode = Object.fromEntries(languages.map((l) => [l.code, l]))
  const langs = value.languages
  const free = languages.filter((l) => !langs.includes(l.code))
  return (
    <div className="space-y-4 rounded-lg border p-4" data-testid="msg-options">
      <div className="space-y-2">
        <span className="text-sm font-medium">Languages</span>
        <div className="flex flex-wrap items-center gap-2" data-testid="msg-languages">
          {langs.map((c, i) => {
            const l = byCode[c]
            return (
              <span key={c} className={cn("inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm", i === 0 && "bg-primary text-primary-foreground border-primary")}
                    data-testid={`msg-lang-${c}`}>
                {i + 1} · {l?.native && l.native !== l.name ? `${l.native} ${l.name}` : l?.name ?? c} <span className="font-mono text-xs opacity-70">{c}</span>
                {i === 0 ? <span className="bg-background text-foreground rounded-full px-2 text-[11px]">main</span> : (
                  <button type="button" className="bg-muted text-foreground rounded-full px-2 text-[11px]" aria-label={`Make ${l?.name ?? c} the main language`}
                          onClick={() => set("languages", [c, ...langs.filter((x) => x !== c)])}>make main</button>
                )}
                {l && !l.builtin && <span className="text-[11px] text-amber-600 dark:text-amber-400">AI only</span>}
                {langs.length > 1 && (
                  <button type="button" aria-label={`Remove ${l?.name ?? c}`} onClick={() => set("languages", langs.filter((x) => x !== c))}><X className="size-3.5" /></button>
                )}
              </span>
            )
          })}
          {langs.length < 5 && free.length > 0 && (
            <Select value="" onValueChange={(c) => set("languages", [...langs, c])}>
              <SelectTrigger id="msg-add-lang" size="sm" className="w-auto rounded-full border-dashed" aria-label="Add a language"><Plus className="size-3.5" /> Add language</SelectTrigger>
              <SelectContent position="popper" align="start">
                {free.map((l) => <SelectItem key={l.code} value={l.code}>{l.name}{l.native !== l.name ? ` · ${l.native}` : ""}{l.builtin ? "" : " (AI only)"}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
        </div>
        <p className="text-muted-foreground text-xs">
          Up to 5. The main language fills <span className="font-mono">message</span>; every language is in <span className="font-mono">messages</span>. A caller can ask for others with <span className="font-mono">message_lang=ar</span>. Built in without AI: English and Arabic. The others need the model; when it does not answer they are left out.
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="space-y-1.5">
          <span className="text-sm font-medium">Tone</span>
          <div className="flex gap-1.5" role="radiogroup" aria-label="Tone">
            {(["formal", "friendly"] as const).map((t) => (
              <Button key={t} type="button" variant={value.tone === t ? "default" : "outline"} className="flex-1" role="radio" aria-checked={value.tone === t}
                      onClick={() => set("tone", t)}>{t === "formal" ? "Polite, formal" : "Friendly"}</Button>
            ))}
          </div>
        </div>
        <NumberBox id="msg-max-chars" label="Maximum length (characters, each language)" value={value.max_chars} step="1"
                   onChange={(v) => set("max_chars", v ?? 300)} help="80 to 1000. Longer answers are not used." />
        <div className="flex items-start justify-between gap-3 rounded-md border p-3">
          <div className="space-y-1">
            <Label htmlFor="msg-next-step">Say what to do next</Label>
            <p className="text-muted-foreground text-xs">e.g. “please take a new photo of the back of the card”.</p>
          </div>
          <Switch id="msg-next-step" checked={value.next_step} onCheckedChange={(v) => set("next_step", v)} aria-label="Say what to do next" />
        </div>
      </div>
    </div>
  )
}

function RequestDetails({ out }: { out: { request?: { body: Record<string, unknown> } | null; raw?: string | null } }) {
  return (
    <>
      <details className="rounded-md border px-3 py-2" data-testid="try-request">
        <summary className="cursor-pointer text-sm font-medium">Request sent</summary>
        <pre className="text-foreground/80 mt-2 max-h-64 overflow-auto font-mono text-[11px] leading-relaxed whitespace-pre-wrap">{JSON.stringify(out.request?.body ?? null, null, 2)}</pre>
      </details>
      <details className="rounded-md border px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium">Raw answer</summary>
        <pre className="text-foreground/80 mt-2 max-h-48 overflow-auto font-mono text-[11px] leading-relaxed whitespace-pre-wrap">{out.raw ?? "(none)"}</pre>
      </details>
    </>
  )
}

function Answered({ ok, ms, text }: { ok: boolean; ms?: number; text: string }) {
  return (
    <div className={cn("flex items-center gap-2 border-b px-3 py-2 text-sm", ok ? "bg-emerald-50 dark:bg-emerald-950/40" : "bg-amber-50 dark:bg-amber-950/40")}>
      <span className={cn("font-semibold", ok ? "text-emerald-800 dark:text-emerald-300" : "text-amber-800 dark:text-amber-300")}>
        {ok ? `Answered in ${ms ?? 0} ms` : "No usable answer"}
      </span>
      <span className="text-muted-foreground">· {text}</span>
    </div>
  )
}

/** Try OCR + AI: fields of a programme, or the card type, from pasted OCR text. Nothing is stored. */
export function TryOcrDialog({ settings, onClose }: { settings: OcrAiRequest; onClose: () => void }) {
  const cards = useCards()
  const items = cards.data?.items ?? []
  const [tab, setTab] = React.useState<"fields" | "card_type">("fields")
  const [family, setFamily] = React.useState("")
  const fam = family || items[0]?.family || ""
  const card = useQuery({ queryKey: ["cards", fam, "for-try"], queryFn: () => api.getCard(fam), enabled: !!fam })
  const names = card.data?.definition.fields.map((f) => f.name) ?? []
  const [off, setOff] = React.useState<string[]>([])
  const [text, setText] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [fieldsOut, setFieldsOut] = React.useState<AiTryFields | null>(null)
  const [typeOut, setTypeOut] = React.useState<AiTryCardType | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const asked = names.filter((n) => !off.includes(n))

  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      if (tab === "fields") setFieldsOut(await api.tryAiFields({ family: fam, ocr_text: text, fields: asked, settings }))
      else setTypeOut(await api.tryAiCardType({ ocr_text: text, settings }))
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  const used = fieldsOut?.fields.filter((f) => f.used).length ?? 0

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl" data-testid="try-ocr-dialog">
        <DialogHeader>
          <DialogTitle>Try OCR + AI</DialogTitle>
          <DialogDescription>Sends one request with the settings on the card, saved or not. Nothing is stored and no run is made.</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => setTab(v as "fields" | "card_type")}>
          <TabsList><TabsTrigger value="fields">Read fields</TabsTrigger><TabsTrigger value="card_type">Card type</TabsTrigger></TabsList>
        </Tabs>
        {tab === "fields" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="try-family">Programme</Label>
              <Select value={fam} onValueChange={(v) => { setFamily(v); setOff([]) }}>
                <SelectTrigger id="try-family" className="w-full"><SelectValue placeholder="Choose a programme" /></SelectTrigger>
                <SelectContent>{items.map((c) => <SelectItem key={c.family} value={c.family}>{c.name} <span className="text-muted-foreground font-mono text-xs">{c.family}</span></SelectItem>)}</SelectContent>
              </Select>
              <p className="text-muted-foreground text-xs">Its field definitions are sent.</p>
            </div>
            <div className="space-y-1.5">
              <span className="text-sm font-medium">Fields to ask</span>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Fields to ask">
                {names.map((n) => (
                  <button key={n} type="button" aria-pressed={!off.includes(n)} onClick={() => setOff(off.includes(n) ? off.filter((x) => x !== n) : [...off, n])}
                          className={cn("rounded-md border px-2 py-1 font-mono text-xs", off.includes(n) ? "text-muted-foreground line-through" : "bg-muted")}>{n}</button>
                ))}
              </div>
              <p className="text-muted-foreground text-xs">Click a field to leave it out.</p>
            </div>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="try-ocr-text">OCR text</Label>
          <Textarea id="try-ocr-text" rows={5} className="font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)}
                    placeholder={"[front side]\nFAZAA\n2210 4577 83\nMARIAM YOUSEF\nEXP 05/27"} />
          <p className="text-muted-foreground text-xs">One line per text row, as the OCR read it (Stages › OCR in a validation shows it).</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={send} disabled={busy || !text.trim() || (tab === "fields" && (!fam || asked.length === 0))}>
            {busy ? <Loader2 className="animate-spin" /> : <FlaskConical />} Send request
          </Button>
          <span className="text-muted-foreground text-xs">
            {settings.model || "the connection's model"} · temperature {settings.temperature}{settings.seed !== null ? ` · seed ${settings.seed}` : ""}{settings.json_mode ? " · JSON mode" : ""}
          </span>
        </div>
        {error && <p className="text-reject text-sm" role="alert">{error}</p>}
        {tab === "fields" && fieldsOut && (
          <div className="space-y-2" data-testid="try-fields-result">
            <div className="overflow-hidden rounded-md border">
              <Answered ok={fieldsOut.status === "ok"} ms={fieldsOut.ms} text={fieldsOut.status === "ok" ? `${used} of ${fieldsOut.fields.length} would be used` : `${fieldsOut.status}${fieldsOut.error ? `: ${fieldsOut.error}` : ""}`} />
              <table className="w-full text-sm">
                <thead><tr className="text-muted-foreground text-left text-xs"><th className="px-3 py-2 font-medium">Field</th><th className="px-3 py-2 font-medium">AI answer</th><th className="px-3 py-2 font-medium">Confidence</th><th className="px-3 py-2 font-medium">Result</th></tr></thead>
                <tbody>
                  {fieldsOut.fields.map((f) => (
                    <tr key={f.name} className="border-t" data-testid={`try-field-${f.name}`}>
                      <td className="px-3 py-2 font-mono">{f.name}</td>
                      <td className="px-3 py-2 font-mono">{f.value === null || f.value === undefined ? "—" : String(f.value)}</td>
                      <td className="px-3 py-2 font-mono">{typeof f.confidence === "number" ? f.confidence.toFixed(2) : "—"}</td>
                      <td className={cn("px-3 py-2", f.used ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400")}>
                        {f.used ? `would be used: ${f.result}` : `not used: ${f.why ?? "no answer"}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <RequestDetails out={fieldsOut} />
          </div>
        )}
        {tab === "card_type" && typeOut && (
          <div className="space-y-2" data-testid="try-card-type-result">
            <div className="overflow-hidden rounded-md border">
              <Answered ok={typeOut.status === "ok" || typeOut.status === "no_match" || typeOut.status === "low_confidence"} ms={typeOut.ms}
                        text={typeOut.used ? `would be used: ${typeOut.family} (${typeOut.confidence.toFixed(2)}), card sent to review` : `not used: ${typeOut.why ?? typeOut.status}`} />
              <p className="px-3 py-2 text-sm">The model answered <span className="font-mono">{JSON.stringify(typeOut.answered ?? null)}</span>{typeOut.error ? ` · ${typeOut.error}` : ""}</p>
            </div>
            <RequestDetails out={typeOut} />
          </div>
        )}
        <DialogFooter><Button variant="outline" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const COMMON_REASONS = ["GLARE", "LOW_RESOLUTION", "IMAGE_BLURRY", "SIDE_REQUIRED:back", "CARD_EXPIRED", "UNKNOWN_CARD_TYPE", "INVALID_CARD_TYPE"]
const REVIEW_REASONS = ["AMBIGUOUS_CARD_TYPE", "AMBIGUOUS_VARIANT", "LOW_CONFIDENCE:card_number", "SIDES_MISMATCH", "AI_CARD_TYPE", "AI_ASSISTED"]

/** Try the result message for some reasons and a status. Nothing is stored. */
export function TryMessageDialog({ settings, languages, onClose }: { settings: MessageRequest; languages: AiLanguage[]; onClose: () => void }) {
  const [status, setStatus] = React.useState<"REJECT" | "REVIEW">("REJECT")
  const [picked, setPicked] = React.useState<string[]>(["GLARE", "SIDE_REQUIRED:back"])
  const [extra, setExtra] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [out, setOut] = React.useState<AiTryMessage | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const byCode = Object.fromEntries(languages.map((l) => [l.code, l]))
  const all = [...new Set([...(status === "REVIEW" ? REVIEW_REASONS : COMMON_REASONS), ...picked])]
  const toggle = (r: string) => setPicked(picked.includes(r) ? picked.filter((x) => x !== r) : [...picked, r])

  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      setOut(await api.tryAiMessage({ reasons: picked, status, settings }))
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl" data-testid="try-message-dialog">
        <DialogHeader>
          <DialogTitle>Try the result message</DialogTitle>
          <DialogDescription>Pick a status and the reasons a card would have. Uses the settings on the card, saved or not. Nothing is stored.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <span className="text-sm font-medium">Status</span>
          <div role="radiogroup" aria-label="Status" className="bg-muted inline-flex gap-0.5 rounded-md p-0.5">
            {([["REJECT", "Rejected"], ["REVIEW", "Sent to review"]] as const).map(([v, label]) => (
              <button key={v} type="button" role="radio" aria-checked={status === v} data-testid={`try-status-${v}`}
                      className={cn("rounded px-3 py-1 text-xs", status === v ? "bg-background font-medium shadow-sm" : "text-muted-foreground")}
                      onClick={() => {
                        setStatus(v)
                        setPicked(v === "REVIEW" ? ["AMBIGUOUS_CARD_TYPE"] : ["GLARE", "SIDE_REQUIRED:back"])
                        setOut(null)
                      }}>{label}</button>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <span className="text-sm font-medium">Reasons</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Reasons">
            {all.map((r) => (
              <button key={r} type="button" aria-pressed={picked.includes(r)} onClick={() => toggle(r)}
                      className={cn("rounded-full border px-3 py-1 font-mono text-xs", picked.includes(r) && "bg-primary text-primary-foreground border-primary")}>{r}</button>
            ))}
            <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); const r = extra.trim().toUpperCase(); if (r && !picked.includes(r)) setPicked([...picked, r]); setExtra("") }}>
              <Input aria-label="Other reason code" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="other code" className="h-8 w-40 font-mono text-xs" />
              <Button type="submit" size="sm" variant="outline" disabled={!extra.trim()}>Add</Button>
            </form>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={send} disabled={busy || picked.length === 0}>{busy ? <Loader2 className="animate-spin" /> : <FlaskConical />} Send request</Button>
          <span className="text-muted-foreground text-xs">Languages {settings.languages.join(", ")} · {settings.tone === "formal" ? "polite, formal" : "friendly"} · {settings.max_chars} characters · temperature {settings.temperature}</span>
        </div>
        {error && <p className="text-reject text-sm" role="alert">{error}</p>}
        {out && (
          <div className="space-y-3" data-testid="try-message-result">
            <div className="overflow-hidden rounded-md border">
              <Answered ok={out.ai.status === "ok"} ms={out.ai.ms}
                        text={out.ai.status === "ok" ? `${out.ai.used.length} of ${settings.languages.length} languages would be used` : `${out.ai.status}${out.ai.error ? `: ${out.ai.error}` : ""} — built from the reasons`} />
              {settings.languages.map((c, i) => {
                const l = byCode[c]
                const text = out.ai.used.includes(c) ? out.messages[c] : null
                return (
                  <div key={c} className="grid grid-cols-[6rem_1fr_6rem] items-start gap-3 border-t px-3 py-2" data-testid={`try-msg-${c}`}>
                    <span className="text-xs font-semibold">{l?.name ?? c} <span className="text-muted-foreground font-mono font-normal">{c}</span>{i === 0 && <span className="text-primary block text-[11px]">main</span>}</span>
                    {text ? <p lang={c} dir={l?.rtl ? "rtl" : "ltr"} className="text-sm leading-relaxed">{text}</p> : <p className="text-muted-foreground text-sm">not used: {out.ai.rejected[c] ?? "no answer"}</p>}
                    <span className={cn("text-right font-mono text-[11px]", text ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>{text ? `${text.length} chars` : ""}</span>
                  </div>
                )
              })}
            </div>
            <div className="bg-muted/40 space-y-1.5 rounded-md border p-3" data-testid="try-msg-builtin">
              <p className="text-muted-foreground text-xs font-semibold">Without AI (built from the reasons) · {Object.keys(out.from_reasons).join(", ") || "none of these languages"}</p>
              {Object.entries(out.from_reasons).map(([c, t]) => <p key={c} lang={c} dir={byCode[c]?.rtl ? "rtl" : "ltr"} className="text-sm leading-relaxed">{t}</p>)}
              {settings.languages.some((c) => !byCode[c]?.builtin) && <p className="text-muted-foreground text-xs">Languages with no built-in text are left out without AI.</p>}
            </div>
            <RequestDetails out={out} />
          </div>
        )}
        <DialogFooter><Button variant="outline" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
