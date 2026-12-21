// Add or edit a custom-rules request parameter (Request parameters page, and "+ New parameter…" in the rule dialog).
import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import { Loader2, Save } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { qk } from "@/api/queries"
import { api } from "@/api/endpoints"
import type { CustomRulesView, ParameterType, RequestParameter } from "@/api/types"
import { PARAM_TYPE_LABEL, emptyParameter } from "@/lib/custom-rules"
import { cn } from "@/lib/utils"

const PARAM_RE = /^[A-Za-z][A-Za-z0-9_.-]{0,39}$/
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function ParameterDialog({
  view, param, onClose, onSaved, scopeName,
}: {
  view: CustomRulesView
  param: RequestParameter | null // null = add
  onClose: () => void
  onSaved?: (p: RequestParameter) => void
  scopeName: (id: string) => string
}) {
  const qc = useQueryClient()
  const [p, setP] = React.useState<RequestParameter>(param ?? emptyParameter())
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const set = <K extends keyof RequestParameter>(k: K, v: RequestParameter[K]) => setP((x) => ({ ...x, [k]: v }))
  const usedBy = param ? view.parameter_usage[param.name] ?? [] : []
  const taken = view.config.parameters.some((x) => x.name === p.name && x.name !== param?.name)
  const nameProblem = !p.name ? "Required"
    : !PARAM_RE.test(p.name) ? "Letters, digits, _ . - ; starts with a letter (max 40)"
    : view.options.reserved_params.includes(p.name) ? "Already used by the validate endpoint"
    : taken ? "A parameter with this name exists" : null

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const v = param ? await api.putCustomRuleParameter(param.name, p) : await api.addCustomRuleParameter(p)
      qc.setQueryData(qk.customRules, v)
      toast.success(param ? (param.name !== p.name ? `Renamed to ${p.name}; ${usedBy.length} rule${usedBy.length === 1 ? "" : "s"} updated` : "Parameter saved") : "Parameter added")
      onSaved?.(p)
      onClose()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{param ? `Edit parameter ${param.name}` : "Add parameter"}</DialogTitle>
          <DialogDescription>A value callers can send with the photos. Use it in a rule to compare it with the card.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="pp-name">Name (sent by the caller)</Label>
            <Input id="pp-name" value={p.name} onChange={(e) => set("name", e.target.value.trim())} placeholder="member_name" className="font-mono" />
            <p className={cn("text-xs", p.name && nameProblem ? "text-reject" : "text-muted-foreground")}>{(p.name && nameProblem) || "Letters, digits, _ . - ; starts with a letter"}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pp-label">Label</Label>
            <Input id="pp-label" value={p.label} onChange={(e) => set("label", e.target.value)} placeholder="Member name" />
            <p className="text-muted-foreground text-xs">Shown in the console and on the Validate page</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pp-type">Type</Label>
              <Select value={p.type} onValueChange={(v) => set("type", v as ParameterType)}>
                <SelectTrigger id="pp-type" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(PARAM_TYPE_LABEL) as ParameterType[]).map((t) => <SelectItem key={t} value={t}>{PARAM_TYPE_LABEL[t]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pp-example">Example value</Label>
              <Input id="pp-example" value={p.example} onChange={(e) => set("example", e.target.value)} placeholder={p.type === "date" ? "2027-01-31" : p.type === "json" ? '{"card_number":"2210457783"}' : "MARIAM YOUSEF"} className="font-mono" />
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-md border p-3">
            <Switch id="pp-required" checked={p.required} onCheckedChange={(v) => set("required", v)} aria-label="required" />
            <div className="space-y-0.5">
              <Label htmlFor="pp-required">Required</Label>
              <p className="text-muted-foreground text-xs">
                On: every validate request must send it (HTTP 422 otherwise), whatever the programme. Off: each rule says what to do when it is not sent (e.g. only Fazaa fails without it).
              </p>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pp-description">Description (optional)</Label>
            <Input id="pp-description" value={p.description} onChange={(e) => set("description", e.target.value)} placeholder="Name of the member on the booking, as in our CRM." />
          </div>
          {param && (
            <p className="bg-muted rounded-md p-2 text-xs" data-testid="pp-used-by">
              <span className="font-medium">Used by {usedBy.length} rule{usedBy.length === 1 ? "" : "s"}</span>
              {usedBy.length > 0 && `: ${usedBy.map((u) => `${u.scope === "all" ? "All programmes" : scopeName(u.scope)} · ${u.name}`).join("; ")}`}.
              {" "}Renaming it updates {usedBy.length === 1 ? "that rule" : "those rules"}; callers must send the new name from then on (the old one is no longer read).
            </p>
          )}
        </div>
        {error && <p className="text-reject text-sm" role="alert">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy || !!nameProblem}>{busy ? <Loader2 className="animate-spin" /> : <Save />} Save parameter</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
