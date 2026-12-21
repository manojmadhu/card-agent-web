// Admin: custom rules, checked on the finished pipeline result before it is stored and returned.
// Server: /v1/rules/custom (docs/CUSTOM_RULES.md). The pipeline itself is not affected.
import * as React from "react"
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import { FlaskConical, ListChecks, Loader2, Pencil, Plus, RotateCcw, Save, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AdminRequired, ConfirmDialog, CopyButton, DecisionBadge, ErrorState, LoadingRows, PageHeader } from "@/components/common"
import { CustomRulesPanel } from "@/components/result-view"
import { qk, useCards, useCustomRules } from "@/api/queries"
import { api } from "@/api/endpoints"
import type { CustomRule, CustomRuleType, CustomRulesParams, CustomRulesTest, CustomRulesView, Expectations } from "@/api/types"
import { useConnection } from "@/auth/connection"
import { relTime } from "@/lib/format"
import { cn } from "@/lib/utils"

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

const RULE_TYPE_LABEL: Record<CustomRuleType, string> = {
  card_type_match: "Expected card type (sent with the request)",
  variant_match: "Expected variant (sent with the request)",
  fields_match: "Expected field values (sent with the request)",
  field_required: "Field must be read",
  field_equals: "Field equals a value",
  field_in: "Field is one of several values",
  field_regex: "Field matches a pattern",
  min_confidence: "Minimum recognition confidence",
  expiry_min_days: "Valid for at least N more days",
}
const EXPECTATION: CustomRuleType[] = ["card_type_match", "variant_match", "fields_match"]
const ADMIN_TYPES: CustomRuleType[] = ["field_required", "field_equals", "field_in", "field_regex", "min_confidence", "expiry_min_days"]
const PARAM_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,39}$/

/** One line saying what a rule checks. */
function ruleSummary(r: CustomRule, names: CustomRulesParams): string {
  switch (r.type) {
    case "card_type_match": return `recognised programme = request parameter ${names.card_type}`
    case "variant_match": return `recognised variant = request parameter ${names.variant}`
    case "fields_match": return `field values = request parameter ${names.fields} (JSON)`
    case "field_required": return `${r.field} must be read`
    case "field_equals": return `${r.field} = ${r.value}`
    case "field_in": return `${r.field} in ${r.values.join(", ")}`
    case "field_regex": return `${r.field} matches ${r.pattern}`
    case "min_confidence": return `${r.target} confidence ≥ ${r.min}`
    case "expiry_min_days": return `${r.field} valid ≥ ${r.days} more days`
  }
}

export default function CustomRulesPage() {
  const { isAdmin } = useConnection()
  if (!isAdmin) return <AdminRequired what="custom rules" />
  return <CustomRulesBody />
}

function CustomRulesBody() {
  const q = useCustomRules()
  return (
    <div className="space-y-6">
      <PageHeader
        title="Custom rules"
        description="Checks on the finished result, after the pipeline has decided and before the result is stored and returned. They can only make a decision stricter, and the pipeline's own decision is always returned too. Changes apply on every server within 5 seconds."
      />
      {q.isLoading ? (
        <Card><CardContent className="pt-6"><LoadingRows rows={4} /></CardContent></Card>
      ) : q.error || !q.data ? (
        <Card><CardContent className="pt-6"><ErrorState error={q.error} onRetry={() => q.refetch()} /></CardContent></Card>
      ) : (
        <>
          <SettingsCard key={JSON.stringify(q.data.config.params)} view={q.data} />
          <RulesCard view={q.data} />
          <TestCard view={q.data} />
        </>
      )}
    </div>
  )
}

// ======================================================================= switch + parameter names
function SettingsCard({ view }: { view: CustomRulesView }) {
  const qc = useQueryClient()
  const cfg = view.config
  const [names, setNames] = React.useState<CustomRulesParams>(cfg.params)
  const [busy, setBusy] = React.useState(false)
  const [reset, setReset] = React.useState(false)

  const problem = (k: keyof CustomRulesParams): string | null => {
    const v = names[k]
    if (!PARAM_RE.test(v)) return "Letters, digits, _ . - (max 40), starting with a letter"
    if (view.reserved_params.includes(v)) return "Already used by the validate endpoint"
    if (Object.entries(names).some(([o, x]) => o !== k && x === v)) return "Must differ from the other names"
    return null
  }
  const dirty = (Object.keys(names) as (keyof CustomRulesParams)[]).some((k) => names[k] !== cfg.params[k])
  const valid = (Object.keys(names) as (keyof CustomRulesParams)[]).every((k) => !problem(k))

  const patch = async (body: Parameters<typeof api.patchCustomRules>[0], ok: string) => {
    setBusy(true)
    try {
      qc.setQueryData(qk.customRules, await api.patchCustomRules(body))
      toast.success(ok)
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setBusy(false)
    }
  }

  const example = `curl -X POST -H "X-API-Key: $KEY" \\
  -F front=@front.jpg -F back=@back.jpg \\
  -F ${cfg.params.card_type}=ae.fazaa -F ${cfg.params.variant}=gold \\
  -F '${cfg.params.fields}={"card_number":"2210457783"}' \\
  http://<server>:8090/v1/cards/validate`

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ListChecks className="size-5" /> Custom rules {cfg.enabled ? <Badge className="bg-emerald-600 text-white">On</Badge> : <Badge variant="outline">Off</Badge>}
        </CardTitle>
        <CardDescription>
          Off = no rule is checked and the parameters below are ignored. Last change {view.updated_at ? relTime(view.updated_at) : "never (defaults)"}.
        </CardDescription>
        <CardAction className="flex items-center gap-2">
          <Label htmlFor="cr-enabled" className="text-sm">Enabled</Label>
          <Switch id="cr-enabled" checked={cfg.enabled} disabled={busy} aria-label="custom rules enabled"
                  onCheckedChange={(on) => patch({ enabled: on }, on ? "Custom rules switched on" : "Custom rules switched off")} />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-5">
        <section className="space-y-3">
          <div>
            <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">Request parameters</h3>
            <p className="text-muted-foreground text-xs">
              What the caller expects, sent as form fields (or query parameters) with the photos. Checked only when sent; a request without them is decided as before. Rename them to fit your clients; the old name is then no longer read.
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {([["card_type", "Expected card type", "programme id or name, e.g. ae.fazaa"], ["variant", "Expected variant", "variant id or name, e.g. gold"], ["fields", "Expected field values", 'JSON, e.g. {"card_number":"2210457783"}']] as const).map(([k, label, help]) => (
              <div key={k} className="space-y-1.5">
                <Label htmlFor={`cr-param-${k}`}>{label}</Label>
                <Input id={`cr-param-${k}`} value={names[k]} onChange={(e) => setNames({ ...names, [k]: e.target.value.trim() })} className="font-mono" />
                <p className={cn("text-xs", problem(k) ? "text-reject" : "text-muted-foreground")}>{problem(k) ?? help}</p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => patch({ params: names }, "Parameter names saved")} disabled={!dirty || !valid || busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Save />} Save names
            </Button>
            {dirty && <Button variant="ghost" onClick={() => setNames(cfg.params)}>Undo</Button>}
            <Button variant="ghost" className="ml-auto" onClick={() => setReset(true)}><RotateCcw /> Back to defaults</Button>
          </div>
        </section>
        <section className="space-y-1.5">
          <div className="flex items-center justify-between">
            <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">Example request</h3>
            <CopyButton text={example} />
          </div>
          <pre className="bg-muted overflow-x-auto rounded-md p-3 font-mono text-[11px]" data-testid="cr-example">{example}</pre>
        </section>
      </CardContent>
      <ConfirmDialog open={reset} onOpenChange={setReset} title="Back to the default custom rules?" destructive confirmLabel="Reset"
        description="Custom rules stay on, the parameter names go back to expected_card_type, expected_variant and expected_fields, and the rules become the three expectation checks. Your own rules are removed."
        onConfirm={async () => { qc.setQueryData(qk.customRules, await api.resetCustomRules()); toast.success("Custom rules reset") }} />
    </Card>
  )
}

// ======================================================================= rules
function RulesCard({ view }: { view: CustomRulesView }) {
  const qc = useQueryClient()
  const cfg = view.config
  const cards = useCards()
  const [edit, setEdit] = React.useState<{ rule: CustomRule; isNew: boolean } | null>(null)
  const [del, setDel] = React.useState<CustomRule | null>(null)
  const names = Object.fromEntries((cards.data?.items ?? []).map((c) => [c.family, c.name]))

  const toggle = async (r: CustomRule, on: boolean) => {
    try {
      qc.setQueryData(qk.customRules, await api.putCustomRule(r.id, { ...r, enabled: on }))
    } catch (e) {
      toast.error(errText(e))
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Rules ({cfg.rules.length})</CardTitle>
        <CardDescription>
          Checked in this order. A failed rule makes the result {"REJECT"} (or REVIEW, per rule); its reason code comes first in <span className="font-mono">reasons</span>.
        </CardDescription>
        <CardAction>
          <Button onClick={() => setEdit({ rule: newRule(), isNew: true })}><Plus /> Add rule</Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {cfg.rules.length === 0 ? (
          <p className="text-muted-foreground text-sm">No rules. Add one, or go back to the defaults.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">On</TableHead>
                  <TableHead>Rule</TableHead>
                  <TableHead>Checks</TableHead>
                  <TableHead>Applies to</TableHead>
                  <TableHead>If it fails</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {cfg.rules.map((r) => (
                  <TableRow key={r.id} data-testid={`cr-rule-${r.id}`} className={cn(!r.enabled && "opacity-60")}>
                    <TableCell><Switch checked={r.enabled} onCheckedChange={(on) => toggle(r, on)} aria-label={`rule ${r.id} enabled`} /></TableCell>
                    <TableCell>
                      <div className="font-medium">{r.name || r.id}</div>
                      <div className="text-muted-foreground font-mono text-[11px]">{r.id}</div>
                    </TableCell>
                    <TableCell className="max-w-[22rem]">
                      <div className="text-xs">{RULE_TYPE_LABEL[r.type]}</div>
                      <div className="text-muted-foreground truncate font-mono text-[11px]" title={ruleSummary(r, cfg.params)}>{ruleSummary(r, cfg.params)}</div>
                    </TableCell>
                    <TableCell className="text-xs">
                      {EXPECTATION.includes(r.type) ? <span className="text-muted-foreground">requests that send it</span>
                        : r.families.length ? r.families.map((f) => names[f] ?? f).join(", ") : "all programmes"}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <DecisionBadge status={r.outcome} />
                        <span className="font-mono text-[11px]">{r.reason}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" aria-label={`edit ${r.id}`} onClick={() => setEdit({ rule: r, isNew: false })}><Pencil /></Button>
                      <Button variant="ghost" size="icon" aria-label={`delete ${r.id}`} className="text-reject" onClick={() => setDel(r)}><Trash2 /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
      {edit && <RuleDialog view={view} rule={edit.rule} isNew={edit.isNew} onClose={() => setEdit(null)} />}
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title={`Delete rule ${del?.name || del?.id}?`} destructive confirmLabel="Delete"
        description="The rule is no longer checked. Results already stored keep their checks."
        onConfirm={async () => { if (del) { qc.setQueryData(qk.customRules, await api.deleteCustomRule(del.id)); toast.success("Rule deleted") } }} />
    </Card>
  )
}

function newRule(): CustomRule {
  return { id: "", name: "", enabled: true, type: "field_regex", families: [], field: "", value: "", values: [], pattern: "",
           target: "family", min: 0.8, days: 30, outcome: "REJECT", reason: "", message: "" }
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)

/** Only the settings the rule type uses are sent. */
function clean(r: CustomRule): CustomRule {
  const t = r.type
  const fieldTypes: CustomRuleType[] = ["field_required", "field_equals", "field_in", "field_regex", "expiry_min_days"]
  return {
    ...r,
    id: r.id || slug(r.name) || `rule-${Date.now().toString(36)}`,
    families: EXPECTATION.includes(t) ? [] : r.families,
    field: fieldTypes.includes(t) ? r.field || null : null,
    value: t === "field_equals" ? r.value ?? "" : null,
    values: t === "field_in" ? r.values : [],
    pattern: t === "field_regex" ? r.pattern || null : null,
    min: t === "min_confidence" ? r.min ?? 0 : null,
    days: t === "expiry_min_days" ? r.days ?? 0 : null,
    reason: r.reason.trim(),
  }
}

function RuleDialog({ view, rule, isNew, onClose }: { view: CustomRulesView; rule: CustomRule; isNew: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const [r, setR] = React.useState<CustomRule>(rule)
  const [valuesText, setValuesText] = React.useState(rule.values.join(", "))
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const cards = useCards()
  const programmes = cards.data?.items ?? []
  const set = <K extends keyof CustomRule>(k: K, v: CustomRule[K]) => setR((x) => ({ ...x, [k]: v }))
  const t = r.type
  const isExp = EXPECTATION.includes(t)
  const needsField = ["field_required", "field_equals", "field_in", "field_regex", "expiry_min_days"].includes(t)

  // field names of the chosen programmes (all programmes when none is chosen), for suggestions
  const ids = (r.families.length ? r.families : programmes.map((p) => p.family)).slice(0, 20)
  const defs = useQueries({ queries: needsField ? ids.map((id) => ({ queryKey: ["cards", id], queryFn: () => api.getCard(id), staleTime: 60_000 })) : [] })
  const fieldNames = [...new Set(defs.flatMap((d) => d.data?.definition.fields.map((f) => f.name) ?? []))].sort()

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const body = clean({ ...r, values: valuesText.split(",").map((x) => x.trim()).filter(Boolean) })
      const v = isNew ? await api.addCustomRule(body) : await api.putCustomRule(rule.id, body)
      qc.setQueryData(qk.customRules, v)
      toast.success(isNew ? "Rule added" : "Rule saved")
      onClose()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isNew ? "Add rule" : `Edit ${rule.name || rule.id}`}</DialogTitle>
          <DialogDescription>{view.rule_types[t]?.help}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="cr-type">Rule type</Label>
            <Select value={t} onValueChange={(v) => set("type", v as CustomRuleType)}>
              <SelectTrigger id="cr-type" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>What the caller expects (checked only when sent)</SelectLabel>
                  {EXPECTATION.map((x) => <SelectItem key={x} value={x}>{RULE_TYPE_LABEL[x]}</SelectItem>)}
                </SelectGroup>
                <SelectGroup>
                  <SelectLabel>Checked on every request</SelectLabel>
                  {ADMIN_TYPES.map((x) => <SelectItem key={x} value={x}>{RULE_TYPE_LABEL[x]}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cr-name">Name</Label>
            <Input id="cr-name" value={r.name} onChange={(e) => set("name", e.target.value)} placeholder="Gold card numbers start with 22" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cr-id">Id</Label>
            <Input id="cr-id" value={isNew ? r.id : rule.id} disabled={!isNew} onChange={(e) => set("id", e.target.value.toLowerCase())}
                   placeholder={slug(r.name) || "gold-numbers"} className="font-mono" />
          </div>

          {!isExp && (
            <div className="space-y-1.5 md:col-span-2">
              <Label>Applies to</Label>
              <div className="flex flex-wrap gap-x-4 gap-y-2 rounded-md border p-2 text-sm">
                <label className="flex items-center gap-1.5"><Checkbox checked={r.families.length === 0} onCheckedChange={() => set("families", [])} /> All programmes</label>
                {programmes.map((p) => (
                  <label key={p.family} className="flex items-center gap-1.5">
                    <Checkbox checked={r.families.includes(p.family)}
                              onCheckedChange={(c) => set("families", c ? [...r.families, p.family] : r.families.filter((f) => f !== p.family))} />
                    {p.name} <span className="text-muted-foreground font-mono text-[11px]">{p.family}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {needsField && (
            <div className="space-y-1.5">
              <Label htmlFor="cr-field">Field</Label>
              <Input id="cr-field" list="cr-field-names" value={r.field ?? ""} onChange={(e) => set("field", e.target.value.trim())} placeholder="card_number" className="font-mono" />
              <datalist id="cr-field-names">{fieldNames.map((f) => <option key={f} value={f} />)}</datalist>
            </div>
          )}
          {t === "field_equals" && (
            <div className="space-y-1.5">
              <Label htmlFor="cr-value">Value</Label>
              <Input id="cr-value" value={r.value ?? ""} onChange={(e) => set("value", e.target.value)} className="font-mono" />
            </div>
          )}
          {t === "field_in" && (
            <div className="space-y-1.5">
              <Label htmlFor="cr-values">Values (comma separated)</Label>
              <Input id="cr-values" value={valuesText} onChange={(e) => setValuesText(e.target.value)} placeholder="GOLD, SILVER" className="font-mono" />
            </div>
          )}
          {t === "field_regex" && (
            <div className="space-y-1.5">
              <Label htmlFor="cr-pattern">Pattern (whole value)</Label>
              <Input id="cr-pattern" value={r.pattern ?? ""} onChange={(e) => set("pattern", e.target.value)} placeholder="22\d{8}" className="font-mono" />
            </div>
          )}
          {t === "min_confidence" && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="cr-target">Confidence of</Label>
                <Select value={r.target} onValueChange={(v) => set("target", v as CustomRule["target"])}>
                  <SelectTrigger id="cr-target" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="family">the programme</SelectItem><SelectItem value="variant">the variant</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cr-min">Minimum (0–1)</Label>
                <Input id="cr-min" type="number" min={0} max={1} step={0.05} value={r.min ?? 0} onChange={(e) => set("min", Number(e.target.value))} />
              </div>
            </>
          )}
          {t === "expiry_min_days" && (
            <div className="space-y-1.5">
              <Label htmlFor="cr-days">Days</Label>
              <Input id="cr-days" type="number" min={0} max={3650} value={r.days ?? 0} onChange={(e) => set("days", Number(e.target.value))} />
            </div>
          )}
          {isExp && (
            <p className="text-muted-foreground text-xs md:col-span-2">
              Uses the request parameter <span className="font-mono">{t === "card_type_match" ? view.config.params.card_type : t === "variant_match" ? view.config.params.variant : view.config.params.fields}</span>.
              {t !== "fields_match" && " If it is sent and the card cannot be recognised, the rule fails."}
            </p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="cr-outcome">If it fails, the result is</Label>
            <Select value={r.outcome} onValueChange={(v) => set("outcome", v as CustomRule["outcome"])}>
              <SelectTrigger id="cr-outcome" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="REJECT">REJECT</SelectItem><SelectItem value="REVIEW">REVIEW (a person decides)</SelectItem></SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cr-reason">Reason code</Label>
            <Input id="cr-reason" value={r.reason} onChange={(e) => set("reason", e.target.value.toUpperCase())} placeholder={view.rule_types[t]?.default_reason} className="font-mono" />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="cr-message">Message</Label>
            <Input id="cr-message" value={r.message} onChange={(e) => set("message", e.target.value)} placeholder="Shown with a failed check" />
          </div>
        </div>
        {error && <p className="text-reject text-sm" role="alert">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Save />} {isNew ? "Add rule" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ======================================================================= test on a stored run
function TestCard({ view }: { view: CustomRulesView }) {
  const runs = useQuery({ queryKey: ["runs", "recent-for-rules"], queryFn: () => api.listRuns({ limit: 20 }) })
  const cards = useCards()
  const [runId, setRunId] = React.useState("")
  const [exp, setExp] = React.useState<{ card_type: string; variant: string; fields: string }>({ card_type: "", variant: "", fields: "" })
  const [busy, setBusy] = React.useState(false)
  const [out, setOut] = React.useState<CustomRulesTest | null>(null)
  const items = runs.data?.items ?? []
  const programme = cards.data?.items.find((c) => c.family === exp.card_type)

  const run = async () => {
    setBusy(true)
    setOut(null)
    try {
      let expected: Expectations | undefined
      if (exp.card_type || exp.variant || exp.fields.trim()) {
        expected = {}
        if (exp.card_type) expected.card_type = exp.card_type
        if (exp.variant) expected.variant = exp.variant
        if (exp.fields.trim()) {
          try {
            expected.fields = JSON.parse(exp.fields)
          } catch {
            throw new Error('Expected field values: a JSON object, e.g. {"card_number": "2210457783"}')
          }
        }
      }
      setOut(await api.testCustomRules({ run_id: runId.trim(), ...(expected ? { expected } : {}) }))
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><FlaskConical className="size-5" /> Test on a run</CardTitle>
        <CardDescription>Check a stored run's pipeline result against the saved rules. Nothing is changed or stored.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="cr-run">Run</Label>
            <Select value={runId} onValueChange={setRunId}>
              <SelectTrigger id="cr-run" className="w-full"><SelectValue placeholder={items.length ? "Choose a recent run" : "No runs yet"} /></SelectTrigger>
              <SelectContent>
                {items.map((x) => (
                  <SelectItem key={x.run_id} value={x.run_id}>
                    <span className="font-mono text-xs">{x.run_id.slice(0, 10)}</span> · {x.status} · {x.family ?? "no card"} · {relTime(x.created_iso)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cr-test-type">Expected card type</Label>
            <Select value={exp.card_type || "_"} onValueChange={(v) => setExp({ ...exp, card_type: v === "_" ? "" : v, variant: "" })}>
              <SelectTrigger id="cr-test-type" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="_">The run's own (or none)</SelectItem>
                {(cards.data?.items ?? []).map((c) => <SelectItem key={c.family} value={c.family}>{c.name} ({c.family})</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cr-test-variant">Expected variant</Label>
            <Select value={exp.variant || "_"} onValueChange={(v) => setExp({ ...exp, variant: v === "_" ? "" : v })} disabled={!programme}>
              <SelectTrigger id="cr-test-variant" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="_">Any</SelectItem>
                {(programme?.variants ?? []).map((v) => <SelectItem key={v.id} value={v.id}>{v.name} ({v.id})</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="cr-test-fields">Expected field values (JSON, optional)</Label>
            <Textarea id="cr-test-fields" rows={2} value={exp.fields} onChange={(e) => setExp({ ...exp, fields: e.target.value })} placeholder='{"card_number": "2210457783"}' className="font-mono text-xs" />
          </div>
        </div>
        <Button onClick={run} disabled={!runId || busy}>{busy ? <Loader2 className="animate-spin" /> : <FlaskConical />} Test</Button>
        {out && (
          <div className="space-y-3 rounded-lg border p-3" data-testid="cr-test-result">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              Final decision <DecisionBadge status={out.status} />
              {out.reasons.length > 0 && <span className="text-muted-foreground font-mono text-xs">{out.reasons.join(", ")}</span>}
            </div>
            {out.custom_rules ? <CustomRulesPanel info={out.custom_rules} /> : <p className="text-muted-foreground text-sm">No rule applied to this run: the result stays {out.pipeline.status}.</p>}
          </div>
        )}
        <p className="text-muted-foreground text-xs">{view.config.enabled ? "" : "Custom rules are off: they are tested here, but not checked on validations."}</p>
      </CardContent>
    </Card>
  )
}
