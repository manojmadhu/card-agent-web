// Read-only view of a ValidationResult (schema 2.0): identification, fields, rules, quality, timings.
import * as React from "react"
import { Link } from "react-router-dom"
import { CheckCircle2, ShieldAlert, XCircle } from "lucide-react"
import type { CustomRulesInfo, ValidationResult } from "@/api/types"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { DecisionBadge, Kv, ScoreBar, StepIcon } from "@/components/common"
import { RulesList } from "@/components/pipeline"
import { maskValue, ms, reasonLabel } from "@/lib/format"
import { useConnection } from "@/auth/connection"
import { useCards } from "@/api/queries"
import { cn } from "@/lib/utils"
import { PhotosPanel, SideBadge } from "@/components/photos"
import { sourceLabel } from "@/lib/layout"

export function ResultSummary({ r, runLink = true, runId }: { r: ValidationResult; runLink?: boolean; runId?: string }) {
  const { isAdmin } = useConnection()
  const rid = runId ?? r.run_id
  return (
    <div className="space-y-3">
      <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kv k="Programme" v={r.card ? <Link to={`/cards/${r.card.family}`} className="hover:underline">{r.card.family_name}</Link> : "Not identified"} />
        <Kv k="Variant" v={r.card?.variant_name ?? "—"} />
        <Kv k="Confidence (family / variant)" v={r.card ? `${r.card.family_confidence.toFixed(2)} / ${r.card.variant_confidence.toFixed(2)}` : "—"} />
        <Kv
          k="Run"
          v={rid ? isAdmin && runLink ? <Link to={`/runs/${rid}`} className="font-mono text-xs hover:underline">{rid.slice(0, 12)}…</Link> : <span className="font-mono text-xs">{rid.slice(0, 12)}…</span> : <span className="text-muted-foreground">not recorded</span>}
        />
      </div>
      {(r.missing_sides?.length ?? 0) > 0 && (
        <div className="border-reject/40 bg-reject/5 rounded-lg border px-3 py-2 text-sm">
          <b>Photo of the {r.missing_sides!.join(" and ")} needed.</b> This programme prints required data there. Ask for that side and send <b>both</b> photos again in one request.
        </div>
      )}
      {r.reasons.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {r.reasons.map((x) => (
            <Badge key={x} variant="outline" className={cn("font-normal", r.status === "REJECT" ? "border-reject/40" : "border-review/50")} title={x}>
              <span className="font-mono text-[10px]">{x.split(":")[0]}</span>
              <span className="text-muted-foreground">{reasonLabel(x).split(" — ")[1] ? `· ${reasonLabel(x).split(" — ")[1]}` : `· ${reasonLabel(x)}`}</span>
            </Badge>
          ))}
        </div>
      )}
    </div>
  )
}

export function FieldsTable({ r }: { r: ValidationResult }) {
  const { prefs } = useConnection()
  const entries = Object.entries(r.fields ?? {})
  const missing = new Set(r.missing_sides ?? [])
  const twoSided = entries.some(([, f]) => f.side === "back")
  if (!entries.length) return <p className="text-muted-foreground text-sm">No fields extracted.</p>
  const ai = r.ai_fields
  return (
    <div className="space-y-2">
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Field</TableHead>
          <TableHead>Value</TableHead>
          <TableHead className="w-32">Confidence</TableHead>
          <TableHead className="text-right">Format</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map(([k, f]) => (
          <TableRow key={k}>
            <TableCell className="text-sm">
              <span className="flex items-center gap-1.5">{k}{twoSided && <SideBadge side={f.side} />}</span>
            </TableCell>
            <TableCell className="font-mono text-xs">
              {f.value ? maskValue(k, f.value, prefs.maskPii) : f.side && missing.has(f.side) ? <span className="text-muted-foreground font-sans">not photographed — {f.side} side missing</span> : <span className="text-reject">not read</span>}
              {f.valid_until && <span className="text-muted-foreground"> · valid until {f.valid_until}</span>}
              {f.value && (
                <div className="text-muted-foreground mt-0.5 flex items-center gap-1 font-sans text-[11px]" title={f.box ? `read from box [${f.box.map((v) => v.toFixed(3)).join(", ")}]` : undefined}>
                  {sourceLabel(f.source)}
                  {f.layout === "reference" && f.box && <Badge variant="outline" className="h-4 px-1 text-[9px]">ref boxes</Badge>}
                </div>
              )}
            </TableCell>
            <TableCell>
              <div className="flex items-center gap-2">
                <ScoreBar value={f.confidence} tone={f.confidence >= 0.55 ? "bg-accept" : "bg-review"} />
                <span className="tabular w-8 text-right text-xs">{f.confidence.toFixed(2)}</span>
              </div>
            </TableCell>
            <TableCell className="text-right">{f.valid_format ? <StepIcon status="pass" className="ml-auto" /> : <StepIcon status="fail" className="ml-auto" />}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
    {ai && <AiFieldsNote ai={ai} />}
    </div>
  )
}

function AiFieldsNote({ ai }: { ai: NonNullable<ValidationResult["ai_fields"]> }) {
  const used = [...ai.filled, ...ai.replaced]
  const rejected = Object.entries(ai.rejected ?? {})
  const ct = ai.card_type
  return (
    <div className="text-muted-foreground space-y-0.5 rounded-md border px-3 py-2 text-xs" data-testid="ai-fields-note">
      {ct && (
        <div data-testid="ai-card-type-note">
          <span className="text-foreground font-medium">Card type by OCR + AI</span> (classification failed):{" "}
          {ct.status === "ok" && ct.family ? `${ct.family} (${ct.confidence.toFixed(2)}) — sent to review` : `${ct.status.replace(/_/g, " ")}${ct.error ? `: ${ct.error}` : ""}`}
          {ct.called ? ` · ${ms(ct.ms)}` : ""}
        </div>
      )}
      <div>
        <span className="text-foreground font-medium">OCR + AI fields</span> ({ai.model}):{" "}
        {!ai.called
          ? ai.status === "no_text" ? "no OCR text to read from" : ai.status === "circuit_open" ? "endpoint failing, paused — OCR readings kept" : ai.status === "no_card" ? "no card recognised" : "not needed — the field boxes read every field"
          : ai.status !== "ok"
            ? `${ai.status.replace(/_/g, " ")}${ai.error ? `: ${ai.error}` : ""} — OCR readings kept`
            : `asked ${ai.asked.join(", ")}${used.length ? ` · read ${used.join(", ")}` : ai.confirmed.length ? "" : " · nothing usable"}${ai.confirmed.length ? ` · confirmed ${ai.confirmed.join(", ")}` : ""}`}
        {ai.called ? ` · ${ms(ai.ms)}` : ""}
      </div>
      {rejected.length > 0 && <div>Not used: {rejected.map(([k, why]) => `${k} (${why})`).join(", ")}</div>}
    </div>
  )
}

export function ResultDetails({ r, runId }: { r: ValidationResult; runId?: string }) {
  const timings = Object.entries(r.timings_ms ?? {})
  const total = timings.reduce((a, [, v]) => a + v, 0) || 1
  const fam = r.candidates?.family ?? []
  const multi = (r.photos?.length ?? 0) > 1 || (r.missing_sides?.length ?? 0) > 0
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {multi && (
        <Card className="gap-3 lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm">Photos ({r.photos?.length ?? 0})</CardTitle>
          </CardHeader>
          <CardContent>
            <PhotosPanel r={r} runId={runId} />
          </CardContent>
        </Card>
      )}
      {r.custom_rules && (
        <Card className={cn("gap-3 lg:col-span-2", r.custom_rules.changed && "border-review/50")}>
          <CardHeader>
            <CardTitle className="text-sm">Custom rules · {r.custom_rules.status === "pass" ? "all passed" : `${r.custom_rules.results.filter((c) => !c.passed).length} failed`}</CardTitle>
          </CardHeader>
          <CardContent>
            <CustomRulesPanel info={r.custom_rules} />
          </CardContent>
        </Card>
      )}
      <Card className="gap-3">
        <CardHeader>
          <CardTitle className="text-sm">Extracted fields</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldsTable r={r} />
        </CardContent>
      </Card>
      <Card className="gap-3">
        <CardHeader>
          <CardTitle className="text-sm">Validation rules</CardTitle>
        </CardHeader>
        <CardContent>{r.validation?.length ? <RulesList results={r.validation} /> : <p className="text-muted-foreground text-sm">No rules ran.</p>}</CardContent>
      </Card>
      <Card className="gap-3">
        <CardHeader>
          <CardTitle className="text-sm">Programme candidates</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {fam.length === 0 && <p className="text-muted-foreground text-sm">No candidates.</p>}
          {fam.map((c, i) => (
            <div key={c.id} className="space-y-1">
              <div className="flex justify-between text-sm">
                <span className={cn(i === 0 && "font-medium")}>{c.id}</span>
                <span className="tabular">{c.score.toFixed(3)}</span>
              </div>
              <ScoreBar value={c.score} tone={i === 0 ? "bg-accept" : "bg-muted-foreground/50"} />
              <div className="text-muted-foreground flex flex-wrap gap-x-3 text-[11px]">
                {Object.entries(c.signals).map(([k, v]) => (
                  <span key={k}>{k} {v.toFixed(2)}</span>
                ))}
              </div>
            </div>
          ))}
          {r.ai && (
            <p className="text-muted-foreground border-t pt-2 text-xs" data-testid="ai-summary">
              <span className="text-foreground font-medium">AI</span> ({r.ai.mode === "tie_break" ? "tie-break" : "signal"}, {r.ai.model}):{" "}
              {!r.ai.called
                ? "not asked — the evidence was clear"
                : r.ai.status === "ok"
                  ? `picked ${r.ai.family}${r.ai.variant ? ` / ${r.ai.variant}` : ""} (${r.ai.confidence.toFixed(2)})${r.ai.changed.length ? ` — changed the ${r.ai.changed.join(" and ")}` : " — agrees with the evidence"}`
                  : `${r.ai.status?.replace(/_/g, " ")}${r.ai.error ? `: ${r.ai.error}` : ""} — evidence only`}
              {r.ai.called ? ` · ${ms(r.ai.ms)}` : ""}
            </p>
          )}
        </CardContent>
      </Card>
      <Card className="gap-3">
        <CardHeader>
          <CardTitle className="text-sm">Quality &amp; timing · {ms(r.processing_ms)}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {r.quality && (
            <div className="grid grid-cols-3 gap-2 text-xs">
              <Kv k="Sharpness" v={r.quality.blur} />
              <Kv k="Brightness" v={r.quality.brightness} />
              <Kv k="Glare" v={`${(r.quality.glare_ratio * 100).toFixed(1)}%`} />
              <Kv k="Card detected" v={r.quality.card_detected == null ? "—" : r.quality.card_detected ? `yes (${r.quality.detector})` : "no"} />
              <Kv k="Rotation" v={`${r.quality.rotation ?? 0}°`} />
              <Kv k="Aligned" v={r.quality.aligned_to_reference ? "yes" : "no"} />
            </div>
          )}
          <div className="space-y-1">
            <div className="flex h-3 w-full overflow-hidden rounded-full" aria-label="stage timing">
              {timings.map(([k, v], i) => (
                <div key={k} title={`${k} ${v} ms`} style={{ width: `${(v / total) * 100}%`, background: `var(--chart-${(i % 5) + 1})` }} />
              ))}
            </div>
            <div className="text-muted-foreground flex flex-wrap gap-x-3 text-[11px]">
              {timings.map(([k, v], i) => (
                <span key={k} className="flex items-center gap-1">
                  <span className="size-2 rounded-sm" style={{ background: `var(--chart-${(i % 5) + 1})` }} />
                  {k} {v} ms
                </span>
              ))}
            </div>
          </div>
          <div className="text-muted-foreground font-mono text-[11px]">
            {Object.entries(r.model_versions ?? {}).map(([k, v]) => `${k}=${v}`).join(" · ")}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

const RTL = new Set(["ar", "ur", "fa", "he", "ps"])
const LANG_NAME: Record<string, string> = { en: "English", ar: "العربية", ur: "اردو", hi: "हिन्दी", ml: "മലയാളം", ta: "தமிழ்", bn: "বাংলা",
  tl: "Tagalog", ne: "नेपाली", fa: "فارسی", fr: "Français", ru: "Русский", zh: "中文" }

/** The REJECT message; a tab per language when there are several (right-to-left languages shown so). */
function ResultMessage({ r }: { r: ValidationResult }) {
  const all = r.messages && Object.keys(r.messages).length ? r.messages : { [r.message_lang ?? "en"]: r.message ?? "" }
  const codes = Object.keys(all)
  const main = r.message_lang && codes.includes(r.message_lang) ? r.message_lang : codes[0]
  const [lang, setLang] = React.useState(main)
  const shown = codes.includes(lang) ? lang : main
  return (
    <div className="mt-1 max-w-xl space-y-1 text-xs" data-testid="result-message">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted-foreground">Message{r.message_source === "ai" ? " (AI)" : ""}</span>
        {codes.length > 1 && (
          <div role="tablist" aria-label="Message language" className="bg-muted inline-flex gap-0.5 rounded-md p-0.5">
            {codes.map((c) => (
              <button key={c} role="tab" type="button" aria-selected={c === shown} data-testid={`result-message-tab-${c}`}
                      className={cn("rounded px-2 py-0.5 text-[11px]", c === shown ? "bg-background shadow-sm font-medium" : "text-muted-foreground")}
                      onClick={() => setLang(c)}>{LANG_NAME[c] ?? c}</button>
            ))}
          </div>
        )}
      </div>
      <p lang={shown} dir={RTL.has(shown) ? "rtl" : "ltr"} className="text-foreground text-sm leading-relaxed" data-testid="result-message-text">{all[shown]}</p>
    </div>
  )
}

export function DecisionHeadline({ r }: { r: ValidationResult }) {
  return (
    <div className="flex items-center gap-3">
      <DecisionBadge status={r.status} className="h-8 px-3 text-sm" />
      <div className="text-sm">
        <div className="font-medium">{r.status === "ACCEPT" ? "Card accepted automatically" : r.status === "REVIEW" ? "A person must decide" : "Card rejected"}</div>
        <div className="text-muted-foreground text-xs">{r.reasons.length ? reasonLabel(r.reasons[0]) : "All checks passed"}</div>
        {r.message && <ResultMessage r={r} />}
        {r.custom_rules?.changed && (
          <div className="text-review mt-0.5 flex items-center gap-1 text-xs" data-testid="custom-rules-changed">
            <ShieldAlert className="size-3.5" /> Changed by custom rules · pipeline decided {r.custom_rules.pipeline.status}
          </div>
        )}
      </div>
    </div>
  )
}

const show = (v: unknown) => (v == null ? "—" : Array.isArray(v) ? v.join(", ") : typeof v === "object" ? JSON.stringify(v) : String(v))

/** Custom rules checked after the pipeline: final vs pipeline decision, and every check. */
export function CustomRulesPanel({ info }: { info: CustomRulesInfo }) {
  const cards = useCards()
  const names = Object.fromEntries((cards.data?.items ?? []).map((c) => [c.family, c.name]))
  const label = (id: string) => names[id] ?? id
  const exp = Object.entries(info.expected ?? {})
  const shared = info.results.filter((c) => c.scope === "all").length
  const own = info.results.length - shared
  const p = info.programme
  return (
    <div className="space-y-3 text-sm" data-testid="custom-rules-panel">
      <div className="flex flex-wrap items-center gap-2 text-xs" data-testid="cr-rules-used">
        <span className="text-muted-foreground">Rules used</span>
        <Badge variant="secondary">{p ? label(p) : "All programmes"}</Badge>
        <span className="text-muted-foreground">
          {p
            ? `recognised · ${shared} shared + ${own} ${label(p)} check${own === 1 ? "" : "s"}${info.programme_rules === false ? ` (${label(p)}'s own rules are off)` : ""}`
            : "no card recognised · shared rules only"}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted-foreground">Pipeline decided</span>
        <DecisionBadge status={info.pipeline.status} />
        {info.pipeline.reasons.length > 0 && <span className="text-muted-foreground font-mono">{info.pipeline.reasons.join(", ")}</span>}
        {info.changed && <span className="text-review">→ changed by the custom rules</span>}
      </div>
      {exp.length > 0 && (
        <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs">
          <span className="text-foreground font-medium">Sent</span>
          {exp.map(([k, v]) => (
            <span key={k}>{k} <span className="text-foreground font-mono">{show(v)}</span></span>
          ))}
        </div>
      )}
      <div className="divide-y rounded-md border">
        {info.results.length === 0 && <p className="text-muted-foreground p-2 text-xs">No rule applied.</p>}
        {info.results.map((c) => (
          <div key={c.rule} className="flex items-start gap-2 p-2 text-xs" data-testid={`cr-check-${c.rule}`}>
            {c.passed ? <CheckCircle2 className="text-accept mt-0.5 size-4 shrink-0" /> : <XCircle className={cn("mt-0.5 size-4 shrink-0", c.outcome === "REVIEW" ? "text-review" : "text-reject")} />}
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium">{c.name}</span>
                <span className="text-muted-foreground">· {c.scope === "all" ? "shared" : label(c.scope)}</span>
                {!c.passed && c.reason && <Badge variant="outline" className="font-mono text-[10px]">{c.reason}</Badge>}
                {!c.passed && c.outcome && <span className="text-muted-foreground">→ {c.outcome}</span>}
              </div>
              {!c.passed && c.message && <div>{c.message}</div>}
              <div className="text-muted-foreground">
                expected <span className="font-mono">{show(c.expected)}</span> · got <span className="font-mono">{show(c.actual)}</span>
                {c.detail ? ` · ${c.detail}` : ""}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
