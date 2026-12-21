// Admin: custom rules, checked on the finished pipeline result before it is stored and returned.
// Rules are shared (All programmes) or belong to one programme. Server: /v1/rules/custom (docs/CUSTOM_RULES.md).
import * as React from "react"
import { Link, useSearchParams } from "react-router-dom"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Copy, FlaskConical, ListChecks, Loader2, Pencil, Plus, RotateCcw, Save, SlidersHorizontal, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Checkbox } from "@/components/ui/checkbox"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AdminRequired, ConfirmDialog, DecisionBadge, ErrorState, LoadingRows, PageHeader } from "@/components/common"
import { CustomRulesPanel } from "@/components/result-view"
import { ParameterDialog } from "@/components/parameter-dialog"
import { ParameterInputs } from "@/components/parameter-inputs"
import { qk, useCards, useCustomRules } from "@/api/queries"
import { api } from "@/api/endpoints"
import type { CustomRule, CustomRuleOperator, CustomRuleTarget, CustomRulesProgramme, CustomRulesTest, CustomRulesView } from "@/api/types"
import { useConnection } from "@/auth/connection"
import { relTime } from "@/lib/format"
import { OPERATOR_LABEL, TARGET_LABEL, cardValue, cleanRule, compareText, defaultReason, newRule, parameterProblem, readsAs, ruleNote, slug } from "@/lib/custom-rules"
import { cn } from "@/lib/utils"

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const ALL = "all"

export default function CustomRulesPage() {
  const { isAdmin } = useConnection()
  if (!isAdmin) return <AdminRequired what="custom rules" />
  return <CustomRulesBody />
}

/** Names for scopes: "all" and programme ids. */
function useScopeNames(view: CustomRulesView | undefined) {
  return React.useCallback((id: string) => {
    if (id === ALL) return "All programmes"
    return view?.programmes.find((p) => p.family === id)?.name ?? id
  }, [view])
}

function CustomRulesBody() {
  const q = useCustomRules()
  return (
    <div className="space-y-6">
      <PageHeader
        title="Custom rules"
        description="Checks on the finished result, after the pipeline has decided. Each programme has its own rules; rules under All programmes are shared by every programme. A failed rule sets the result to REJECT or REVIEW; the pipeline's own decision is always returned too. Changes apply on every server within 5 seconds."
      />
      {q.isLoading ? (
        <Card><CardContent className="pt-6"><LoadingRows rows={4} /></CardContent></Card>
      ) : q.error || !q.data ? (
        <Card><CardContent className="pt-6"><ErrorState error={q.error} onRetry={() => q.refetch()} /></CardContent></Card>
      ) : (
        <>
          <SettingsCard view={q.data} />
          <ProgrammesCard view={q.data} />
          <TestCard view={q.data} />
        </>
      )}
    </div>
  )
}

// ======================================================================= switch + parameters summary
function SettingsCard({ view }: { view: CustomRulesView }) {
  const qc = useQueryClient()
  const cfg = view.config
  const [busy, setBusy] = React.useState(false)
  const [reset, setReset] = React.useState(false)

  const toggle = async (on: boolean) => {
    setBusy(true)
    try {
      qc.setQueryData(qk.customRules, await api.patchCustomRules({ enabled: on }))
      toast.success(on ? "Custom rules switched on" : "Custom rules switched off")
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ListChecks className="size-5" /> Custom rules {cfg.enabled ? <Badge className="bg-emerald-600 text-white">On</Badge> : <Badge variant="outline">Off</Badge>}
        </CardTitle>
        <CardDescription>
          Off = no rule is checked and the parameters are ignored. Last change {view.updated_at ? relTime(view.updated_at) : "never (defaults)"}.
        </CardDescription>
        <CardAction className="flex items-center gap-2">
          <Label htmlFor="cr-enabled" className="text-sm">Enabled</Label>
          <Switch id="cr-enabled" checked={cfg.enabled} disabled={busy} aria-label="custom rules enabled" onCheckedChange={toggle} />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Request parameters ({cfg.parameters.length})</span>
        <span className="text-muted-foreground text-xs">· shared by every programme</span>
        {cfg.parameters.map((p) => (
          <Badge key={p.name} variant="outline" className="font-mono text-[11px]" data-testid={`cr-param-chip-${p.name}`}>{p.name}</Badge>
        ))}
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" asChild><Link to="/custom-rules/parameters"><SlidersHorizontal /> Manage parameters</Link></Button>
          <Button variant="ghost" size="sm" onClick={() => setReset(true)}><RotateCcw /> Back to defaults</Button>
        </div>
      </CardContent>
      <ConfirmDialog open={reset} onOpenChange={setReset} title="Back to the default custom rules?" destructive confirmLabel="Reset"
        description="Custom rules stay on; the parameters go back to expected_card_type, expected_variant and expected_fields, and the rules to the three shared expectation checks. Every programme's own rules and your parameters are removed."
        onConfirm={async () => { qc.setQueryData(qk.customRules, await api.resetCustomRules()); toast.success("Custom rules reset") }} />
    </Card>
  )
}

// ======================================================================= rules by programme
function programmeSummary(p: CustomRulesProgramme) {
  if (!p.enabled) return "rules off for this programme"
  if (p.own_rules === 0) return p.shared_rules_on === p.shared_rules ? "shared rules only" : `shared only · ${p.shared_rules_on} of ${p.shared_rules}`
  return `${p.own_rules} own · ${p.shared_rules_on} of ${p.shared_rules} shared`
}

function ProgrammesCard({ view }: { view: CustomRulesView }) {
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const scopeName = useScopeNames(view)
  const cfg = view.config
  const shared = cfg.rules.filter((r) => r.scope === ALL)
  const known = view.programmes.map((p) => p.family)
  const selected = params.get("p") && (params.get("p") === ALL || known.includes(params.get("p")!)) ? params.get("p")! : known[0] ?? ALL
  const select = (id: string) => setParams((p) => { const n = new URLSearchParams(p); n.set("p", id); return n }, { replace: true })
  const prog = view.programmes.find((p) => p.family === selected)
  const own = cfg.rules.filter((r) => r.scope === selected)

  const [edit, setEdit] = React.useState<{ rule: CustomRule; isNew: boolean } | null>(null)
  const [del, setDel] = React.useState<CustomRule | null>(null)
  const [copyTo, setCopyTo] = React.useState<string | null>(null)

  const save = async (fn: () => Promise<CustomRulesView>, ok?: string) => {
    try {
      qc.setQueryData(qk.customRules, await fn())
      if (ok) toast.success(ok)
    } catch (e) {
      toast.error(errText(e))
    }
  }
  const toggleRule = (r: CustomRule, on: boolean) => save(() => api.putCustomRule(r.id, { ...r, enabled: on }))
  const setProgramme = (p: CustomRulesProgramme, patch: { enabled?: boolean; shared_off?: string[] }) =>
    save(() => api.putCustomRulesProgramme(p.family, { enabled: patch.enabled ?? p.enabled, shared_off: patch.shared_off ?? p.shared_off }))

  return (
    <Card>
      <CardHeader>
        <CardTitle>Rules by programme</CardTitle>
        <CardDescription>
          Which rules run: the shared rules that are on for the programme the card is recognised as, then that programme's own rules. Every failed rule is reported; the strictest outcome wins. No card recognised: only the shared rules run.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 lg:grid-cols-[15rem_1fr]">
        <nav className="space-y-1" aria-label="programmes" data-testid="cr-programmes">
          <ScopeButton active={selected === ALL} onClick={() => select(ALL)} title="All programmes" sub={`${shared.length} shared rule${shared.length === 1 ? "" : "s"} · also when no card is recognised`} id={ALL} />
          <div className="text-muted-foreground px-2 pt-3 pb-1 text-[11px] font-semibold tracking-wide uppercase">Programmes</div>
          {view.programmes.length === 0 && <p className="text-muted-foreground px-2 text-xs">No programmes yet.</p>}
          {view.programmes.map((p) => (
            <ScopeButton key={p.family} active={selected === p.family} onClick={() => select(p.family)} title={p.name} sub={programmeSummary(p)} off={!p.enabled} id={p.family} />
          ))}
        </nav>

        <div className="min-w-0 space-y-5" data-testid={`cr-scope-${selected}`}>
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="text-lg font-semibold">{scopeName(selected)} {prog && <span className="text-muted-foreground font-mono text-xs font-normal">{prog.family}</span>}</h3>
              <p className="text-muted-foreground text-xs">
                {prog ? `Used when the card is recognised as ${prog.name}.` : "Shared by every programme, and the only rules used when no card is recognised. Switch one off for a single programme from that programme's page."}
              </p>
            </div>
            {prog && (
              <div className="flex items-center gap-2">
                <Label htmlFor="cr-prog-on" className="text-sm">Rules on</Label>
                <Switch id="cr-prog-on" checked={prog.enabled} aria-label={`${prog.name} rules on`}
                        onCheckedChange={(on) => setProgramme(prog, { enabled: on })} />
              </div>
            )}
            <Button variant="outline" onClick={() => setCopyTo(selected)}><Copy /> Copy rules…</Button>
            <Button onClick={() => setEdit({ rule: newRule(selected), isNew: true })}><Plus /> Add {prog ? `${prog.name} rule` : "shared rule"}</Button>
          </div>

          {prog && !prog.enabled && (
            <p className="border-review/40 bg-review/10 rounded-md border p-2 text-xs">{prog.name}'s own rules are switched off: only the shared rules that are on for it run.</p>
          )}

          <section className="space-y-2">
            <h4 className="text-sm font-medium">{prog ? `${prog.name} rules` : "Shared rules"} ({prog ? own.length : shared.length})</h4>
            <RulesTable rules={prog ? own : shared} empty={prog ? `No ${prog.name} rules. Add one, or copy them from another programme.` : "No shared rules."}
                        dim={prog ? !prog.enabled : false}
                        onToggle={toggleRule} onEdit={(r) => setEdit({ rule: r, isNew: false })} onDelete={setDel} />
          </section>

          {prog && (
            <section className="space-y-2">
              <div className="flex flex-wrap items-baseline gap-2">
                <h4 className="text-sm font-medium">Shared rules from All programmes ({shared.length})</h4>
                <span className="text-muted-foreground text-xs">switch one off for {prog.name} only; edit it under <button className="underline" onClick={() => select(ALL)}>All programmes</button></span>
              </div>
              {shared.length === 0 ? <p className="text-muted-foreground text-sm">No shared rules.</p> : (
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-24">For {prog.name}</TableHead>
                        <TableHead>Rule</TableHead>
                        <TableHead>Check</TableHead>
                        <TableHead>If it fails</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shared.map((r) => {
                        const off = prog.shared_off.includes(r.id)
                        return (
                          <TableRow key={r.id} data-testid={`cr-shared-${r.id}`} className={cn((off || !r.enabled) && "opacity-60")}>
                            <TableCell>
                              <Switch checked={r.enabled && !off} disabled={!r.enabled} aria-label={`${r.id} for ${prog.name}`}
                                      onCheckedChange={(on) => setProgramme(prog, { shared_off: on ? prog.shared_off.filter((x) => x !== r.id) : [...prog.shared_off, r.id] })} />
                            </TableCell>
                            <TableCell>
                              <div className="font-medium">{r.name || r.id}</div>
                              <div className="text-muted-foreground text-[11px]">{!r.enabled ? "off for every programme" : off ? `off for ${prog.name}` : ""}</div>
                            </TableCell>
                            <TableCell><CheckCell r={r} /></TableCell>
                            <TableCell><FailCell r={r} /></TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </section>
          )}
        </div>
      </CardContent>
      {edit && <RuleDialog view={view} rule={edit.rule} isNew={edit.isNew} onClose={() => setEdit(null)} />}
      {copyTo && <CopyDialog view={view} to={copyTo} onClose={() => setCopyTo(null)} />}
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title={`Delete rule ${del?.name || del?.id}?`} destructive confirmLabel="Delete"
        description="The rule is no longer checked. Results already stored keep their checks."
        onConfirm={async () => { if (del) { qc.setQueryData(qk.customRules, await api.deleteCustomRule(del.id)); toast.success("Rule deleted") } }} />
    </Card>
  )
}

function ScopeButton({ active, onClick, title, sub, off, id }: { active: boolean; onClick: () => void; title: string; sub: string; off?: boolean; id: string }) {
  return (
    <button onClick={onClick} data-testid={`cr-nav-${id}`} aria-current={active ? "true" : undefined}
            className={cn("hover:bg-accent w-full rounded-md px-2 py-1.5 text-left", active && "bg-accent ring-primary/40 ring-1")}>
      <div className={cn("text-sm font-medium", off && "text-muted-foreground")}>{title}</div>
      <div className={cn("text-[11px]", off ? "text-review" : "text-muted-foreground")}>{sub}</div>
    </button>
  )
}

function CheckCell({ r }: { r: CustomRule }) {
  const cmp = compareText(r)
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className={cn(r.target === "field" && "font-mono")}>{cardValue(r)}</span>
      <span className="text-muted-foreground">{OPERATOR_LABEL[r.operator]}</span>
      {cmp && <span className={cn("rounded px-1.5 py-0.5 font-mono text-[11px]", r.compare === "parameter" ? "bg-primary/10 text-primary" : "bg-muted")}>{cmp}</span>}
    </div>
  )
}

function FailCell({ r }: { r: CustomRule }) {
  return (
    <div className="flex items-center gap-1.5">
      <DecisionBadge status={r.outcome} />
      <span className="font-mono text-[11px]">{r.reason}</span>
    </div>
  )
}

function RulesTable({ rules, empty, dim, onToggle, onEdit, onDelete }: {
  rules: CustomRule[]; empty: string; dim: boolean
  onToggle: (r: CustomRule, on: boolean) => void; onEdit: (r: CustomRule) => void; onDelete: (r: CustomRule) => void
}) {
  if (!rules.length) return <p className="text-muted-foreground text-sm">{empty}</p>
  return (
    <div className={cn("overflow-x-auto rounded-md border", dim && "opacity-70")}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-12">On</TableHead>
            <TableHead>Rule</TableHead>
            <TableHead>Check</TableHead>
            <TableHead>If it fails</TableHead>
            <TableHead className="w-20" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {rules.map((r) => (
            <TableRow key={r.id} data-testid={`cr-rule-${r.id}`} className={cn(!r.enabled && "opacity-60")}>
              <TableCell><Switch checked={r.enabled} onCheckedChange={(on) => onToggle(r, on)} aria-label={`rule ${r.id} enabled`} /></TableCell>
              <TableCell>
                <div className="font-medium">{r.name || r.id}</div>
                <div className="text-muted-foreground text-[11px]">{ruleNote(r)}</div>
              </TableCell>
              <TableCell><CheckCell r={r} /></TableCell>
              <TableCell><FailCell r={r} /></TableCell>
              <TableCell className="text-right whitespace-nowrap">
                <Button variant="ghost" size="icon" aria-label={`edit ${r.id}`} onClick={() => onEdit(r)}><Pencil /></Button>
                <Button variant="ghost" size="icon" aria-label={`delete ${r.id}`} className="text-reject" onClick={() => onDelete(r)}><Trash2 /></Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

// ======================================================================= rule dialog
const TARGETS: CustomRuleTarget[] = ["programme", "variant", "country", "issuer", "field", "fields", "family_confidence", "variant_confidence"]

function RuleDialog({ view, rule, isNew, onClose }: { view: CustomRulesView; rule: CustomRule; isNew: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const scopeName = useScopeNames(view)
  const [r, setR] = React.useState<CustomRule>(rule)
  const [otherField, setOtherField] = React.useState(false)
  const [newParam, setNewParam] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const set = <K extends keyof CustomRule>(k: K, v: CustomRule[K]) => setR((x) => ({ ...x, [k]: v }))
  const params = view.config.parameters
  const ops = (view.options.operators[r.target] ?? ["equals"]) as CustomRuleOperator[]
  const prog = view.programmes.find((p) => p.family === r.scope)
  const fieldNames = prog ? prog.fields : [...new Set(view.programmes.flatMap((p) => p.fields))].sort()
  const isRead = r.operator === "is_read"
  const compare = r.target === "fields" ? "parameter" : r.operator === "matches" ? "value" : r.compare
  const reason = r.reason.trim() || defaultReason(r.target, r.field, r.operator)
  const scopeLabel = scopeName(r.scope)

  const cardValueKey = r.target === "field" ? (otherField || (r.field && !fieldNames.includes(r.field)) ? "field:_other" : r.field ? `field:${r.field}` : "") : r.target
  const setCardValue = (k: string) => {
    if (k.startsWith("field:")) {
      const f = k.slice(6)
      setOtherField(f === "_other")
      setR((x) => ({ ...x, target: "field", field: f === "_other" ? "" : f, operator: x.target === "field" ? x.operator : "equals" }))
    } else {
      setOtherField(false)
      const t = k as CustomRuleTarget
      const allowed = (view.options.operators[t] ?? []) as CustomRuleOperator[]
      setR((x) => ({ ...x, target: t, field: null, operator: allowed.includes(x.operator) ? x.operator : allowed[0],
                     compare: t === "fields" ? "parameter" : x.compare,
                     parameter: t === "fields" ? params.find((p) => p.type === "json")?.name ?? x.parameter : x.parameter }))
    }
  }

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const body = cleanRule({ ...r, compare })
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

  const valuePlaceholder = r.operator === "on_or_after" || r.operator === "on_or_before" ? "today+30 or 2027-01-31"
    : r.operator === "one_of" ? "gold, silver, platinum" : r.operator === "matches" ? "22\\d{8}"
    : r.operator === "at_least" || r.operator === "at_most" ? "0.8" : ""

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isNew ? `Add ${r.scope === ALL ? "shared" : scopeLabel} rule` : `Edit ${rule.scope === ALL ? "shared" : scopeName(rule.scope)} rule · ${rule.name || rule.id}`}</DialogTitle>
          <DialogDescription>Compare a value of the card with a request parameter or a fixed value.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="cr-name">Name</Label>
            <Input id="cr-name" value={r.name} onChange={(e) => set("name", e.target.value)} placeholder="Member name matches" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cr-id">Id</Label>
            <Input id="cr-id" value={isNew ? r.id : rule.id} disabled={!isNew} onChange={(e) => set("id", e.target.value.toLowerCase())}
                   placeholder={slug(r.name) || "member-name"} className="font-mono" />
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-md border p-2 md:col-span-2" data-testid="cr-scope-pill">
            <span className="text-muted-foreground text-xs">Programme</span>
            <Badge variant="secondary">{scopeLabel}</Badge>
            {r.scope !== ALL && <span className="text-muted-foreground font-mono text-[11px]">{r.scope}</span>}
            <span className="text-muted-foreground text-xs">
              {r.scope === ALL ? "Checked on every card, and when no card is recognised." : `Checked only on cards recognised as ${scopeLabel}.`}
            </span>
            <Select value={r.scope} onValueChange={(v) => set("scope", v)}>
              <SelectTrigger id="cr-move" size="sm" className="ml-auto w-auto" aria-label="move to"><span className="text-xs">Move to…</span></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All programmes (shared)</SelectItem>
                {view.programmes.map((p) => <SelectItem key={p.family} value={p.family}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <fieldset className="grid gap-3 rounded-md border p-3 md:col-span-2 md:grid-cols-3">
            <legend className="px-1 text-xs font-semibold tracking-wide uppercase">Check</legend>
            <div className="space-y-1.5">
              <Label htmlFor="cr-target">Card value</Label>
              <Select value={cardValueKey} onValueChange={setCardValue}>
                <SelectTrigger id="cr-target" className="w-full"><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>
                  {TARGETS.filter((t) => t !== "field" && t !== "fields").slice(0, 4).map((t) => <SelectItem key={t} value={t}>{TARGET_LABEL[t]}</SelectItem>)}
                  <SelectSeparator />
                  <SelectGroup>
                    <SelectLabel>{prog ? `${prog.name} fields` : "Fields"}</SelectLabel>
                    {fieldNames.map((f) => <SelectItem key={f} value={`field:${f}`}>Field: {f}</SelectItem>)}
                    <SelectItem value="field:_other">Other field…</SelectItem>
                    <SelectItem value="fields">Field values (JSON parameter)</SelectItem>
                  </SelectGroup>
                  <SelectSeparator />
                  <SelectItem value="family_confidence">Programme confidence</SelectItem>
                  <SelectItem value="variant_confidence">Variant confidence</SelectItem>
                </SelectContent>
              </Select>
              {cardValueKey === "field:_other" && (
                <Input aria-label="field name" value={r.field ?? ""} onChange={(e) => set("field", e.target.value.trim())} placeholder="emirates_id" className="font-mono" />
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cr-operator">Condition</Label>
              <Select value={r.operator} onValueChange={(v) => setR((x) => ({ ...x, operator: v as CustomRuleOperator, compare: v === "matches" ? "value" : x.compare }))}>
                <SelectTrigger id="cr-operator" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ops.map((o) => <SelectItem key={o} value={o}>{OPERATOR_LABEL[o]}{o === "matches" ? " (fixed value only)" : ""}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {!isRead && (
              <div className="space-y-1.5">
                <Label>Compare with</Label>
                <div className="flex gap-1" role="radiogroup" aria-label="compare with">
                  {(["parameter", "value"] as const).map((c) => (
                    <Button key={c} type="button" size="sm" variant={compare === c ? "default" : "outline"} className="flex-1" aria-pressed={compare === c}
                            disabled={(c === "value" && r.target === "fields") || (c === "parameter" && r.operator === "matches")}
                            onClick={() => set("compare", c)}>{c === "parameter" ? "Parameter" : "Fixed value"}</Button>
                  ))}
                </div>
                {compare === "parameter" ? (
                  <Select value={r.parameter ?? ""} onValueChange={(v) => (v === "__new" ? setNewParam(true) : set("parameter", v))}>
                    <SelectTrigger id="cr-parameter" className="w-full font-mono" aria-label="parameter"><SelectValue placeholder="Choose a parameter" /></SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectLabel>Request parameters</SelectLabel>
                        {params.filter((p) => r.target !== "fields" || p.type === "json").map((p) => (
                          <SelectItem key={p.name} value={p.name}><span className="font-mono">{`{${p.name}}`}</span></SelectItem>
                        ))}
                      </SelectGroup>
                      <SelectSeparator />
                      <SelectItem value="__new">+ New parameter…</SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <Input id="cr-value" aria-label="fixed value" value={r.value ?? ""} onChange={(e) => set("value", e.target.value)} placeholder={valuePlaceholder} className="font-mono" />
                )}
              </div>
            )}
          </fieldset>

          {compare === "parameter" && !isRead && (
            <div className="space-y-1.5">
              <Label>If the parameter is not sent</Label>
              <RadioGroup value={r.if_missing} onValueChange={(v) => set("if_missing", v as CustomRule["if_missing"])} className="flex gap-4" aria-label="if the parameter is not sent">
                <label className="flex items-center gap-1.5 text-sm"><RadioGroupItem value="skip" /> Skip this rule</label>
                <label className="flex items-center gap-1.5 text-sm"><RadioGroupItem value="fail" /> Fail the rule</label>
              </RadioGroup>
              <p className="text-muted-foreground text-xs">
                {r.if_missing === "fail"
                  ? `${r.scope === ALL ? "A card" : `A card recognised as ${scopeLabel}`} validated without ${r.parameter || "it"} is ${r.outcome === "REJECT" ? "rejected" : "sent to review"}${r.scope === ALL ? "" : "; other programmes are not affected"}.`
                  : "Checked only when the caller sends it."}
              </p>
            </div>
          )}
          <div className={cn("space-y-1.5", (compare !== "parameter" || isRead) && "md:col-span-2")}>
            <Label>If the card can't be recognised or the field wasn't read</Label>
            <RadioGroup value={r.if_unavailable} onValueChange={(v) => set("if_unavailable", v as CustomRule["if_unavailable"])} className="flex gap-4" aria-label="if unavailable">
              <label className="flex items-center gap-1.5 text-sm"><RadioGroupItem value="fail" /> Fail the rule</label>
              <label className="flex items-center gap-1.5 text-sm"><RadioGroupItem value="skip" /> Skip this rule</label>
            </RadioGroup>
          </div>

          <fieldset className="grid gap-3 rounded-md border p-3 md:col-span-2 md:grid-cols-3">
            <legend className="px-1 text-xs font-semibold tracking-wide uppercase">If it fails</legend>
            <div className="space-y-1.5">
              <Label htmlFor="cr-outcome">Result</Label>
              <Select value={r.outcome} onValueChange={(v) => set("outcome", v as CustomRule["outcome"])}>
                <SelectTrigger id="cr-outcome" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="REJECT">REJECT</SelectItem><SelectItem value="REVIEW">REVIEW (a person decides)</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cr-reason">Reason code</Label>
              <Input id="cr-reason" value={r.reason} onChange={(e) => set("reason", e.target.value.toUpperCase())} placeholder={defaultReason(r.target, r.field, r.operator)} className="font-mono" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cr-message">Message</Label>
              <Input id="cr-message" value={r.message} onChange={(e) => set("message", e.target.value)} placeholder="Shown with a failed check" />
            </div>
          </fieldset>

          <p className="bg-muted rounded-md p-2 text-xs md:col-span-2" data-testid="cr-reads-as">
            <span className="font-medium">Reads as: </span>{readsAs({ ...r, compare }, scopeLabel, reason)}
          </p>
        </div>
        {error && <p className="text-reject text-sm" role="alert">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Save />} {isNew ? "Add rule" : "Save rule"}</Button>
        </DialogFooter>
      </DialogContent>
      {newParam && (
        <ParameterDialog view={view} param={null} scopeName={scopeName} onClose={() => setNewParam(false)}
                         onSaved={(p) => setR((x) => ({ ...x, parameter: p.name, compare: "parameter" }))} />
      )}
    </Dialog>
  )
}

// ======================================================================= copy rules
function CopyDialog({ view, to, onClose }: { view: CustomRulesView; to: string; onClose: () => void }) {
  const qc = useQueryClient()
  const scopeName = useScopeNames(view)
  const sources = [ALL, ...view.programmes.map((p) => p.family)].filter((s) => s !== to && view.config.rules.some((r) => r.scope === s))
  const [from, setFrom] = React.useState(sources[0] ?? "")
  const rules = view.config.rules.filter((r) => r.scope === from)
  const [pick, setPick] = React.useState<string[] | null>(null)
  const chosen = pick ?? rules.map((r) => r.id)
  const [mode, setMode] = React.useState<"add" | "replace">("add")
  const [busy, setBusy] = React.useState(false)
  const target = view.programmes.find((p) => p.family === to)
  const missingField = (r: CustomRule) => !!target && r.target === "field" && !!r.field && !target.fields.includes(r.field)

  const copy = async () => {
    setBusy(true)
    try {
      const v = await api.copyCustomRules({ from, to, rules: chosen, mode })
      qc.setQueryData(qk.customRules, v)
      toast.success(`Copied ${v.copied?.length ?? chosen.length} rule${chosen.length === 1 ? "" : "s"} to ${scopeName(to)}${mode === "add" ? " (switched off until you review them)" : ""}`)
      onClose()
    } catch (e) {
      toast.error(errText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Copy rules to {scopeName(to)}</DialogTitle>
          <DialogDescription>
            Start from another programme's setup. The copies belong to {scopeName(to)}: changing them later does not change the originals.
          </DialogDescription>
        </DialogHeader>
        {sources.length === 0 ? <p className="text-muted-foreground text-sm">No other programme has rules to copy yet.</p> : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="cr-copy-from">From</Label>
              <Select value={from} onValueChange={(v) => { setFrom(v); setPick(null) }}>
                <SelectTrigger id="cr-copy-from" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {sources.map((s) => {
                    const n = view.config.rules.filter((r) => r.scope === s).length
                    return <SelectItem key={s} value={s}>{scopeName(s)} ({n} rule{n === 1 ? "" : "s"})</SelectItem>
                  })}
                </SelectContent>
              </Select>
            </div>
            <div className="divide-y rounded-md border">
              {rules.map((r) => (
                <label key={r.id} className="flex items-start gap-2 p-2 text-sm" data-testid={`cr-copy-${r.id}`}>
                  <Checkbox checked={chosen.includes(r.id)} className="mt-0.5"
                            onCheckedChange={(c) => setPick(c ? [...chosen, r.id] : chosen.filter((x) => x !== r.id))} />
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{r.name || r.id}</span>{" "}
                    <span className="text-muted-foreground text-xs">· {cardValue(r)} {OPERATOR_LABEL[r.operator]} {compareText(r)}</span>
                    {missingField(r) && <span className="text-review block text-xs">{target!.name} has no field {r.field}</span>}
                  </span>
                </label>
              ))}
            </div>
            <RadioGroup value={mode} onValueChange={(v) => setMode(v as "add" | "replace")} aria-label="copy mode">
              <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="add" /> Add to the {scopeName(to)} rules (copies are switched off until you review them)</label>
              <label className="flex items-center gap-2 text-sm"><RadioGroupItem value="replace" /> Replace all the {scopeName(to)} rules</label>
            </RadioGroup>
            <p className="text-muted-foreground text-xs">A copied rule whose field {target ? target.name : "the programme"} does not have is marked, so it can be fixed before it is switched on.</p>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={copy} disabled={busy || chosen.length === 0 || !from}>{busy ? <Loader2 className="animate-spin" /> : <Copy />} Copy {chosen.length} rule{chosen.length === 1 ? "" : "s"}</Button>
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
  const [values, setValues] = React.useState<Record<string, string>>({})
  const [busy, setBusy] = React.useState(false)
  const [out, setOut] = React.useState<CustomRulesTest | null>(null)
  const items = runs.data?.items ?? []
  const params = view.config.parameters.map((p) => ({ ...p, required: false }))

  const run = async () => {
    const sent = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()))
    const problem = parameterProblem(params, sent)
    if (problem) return toast.error(problem)
    setBusy(true)
    setOut(null)
    try {
      setOut(await api.testCustomRules({ run_id: runId.trim(), ...(Object.keys(sent).length ? { expected: sent } : {}) }))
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
        <CardDescription>Check a stored run's pipeline result against the saved rules. Nothing is changed or stored. The result says which programme's rules were used.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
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
        {params.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-muted-foreground text-xs">Request parameters (empty = the ones the run was sent with)</p>
            <ParameterInputs params={params} rules={view.config.rules} values={values} onChange={setValues}
                             programmes={cards.data?.items ?? []} idPrefix="cr-test" emptyLabel="Not sent" />
          </div>
        )}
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
        {!view.config.enabled && <p className="text-muted-foreground text-xs">Custom rules are off: they are tested here, but not checked on validations.</p>}
      </CardContent>
    </Card>
  )
}
