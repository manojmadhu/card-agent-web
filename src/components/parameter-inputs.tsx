// One input per custom-rules request parameter (Validate page, Test on a run).
// Programme/variant parameters get a list, date a date picker, number a number box, json a text area.
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { CardListItem, CustomRule, RequestParameter } from "@/api/types"
import { parameterRole, parameterUsers } from "@/lib/custom-rules"

export function ParameterInputs({
  params, rules, values, onChange, programmes, idPrefix, emptyLabel = "Any",
}: {
  params: RequestParameter[]
  rules: CustomRule[] | undefined
  values: Record<string, string>
  onChange: (v: Record<string, string>) => void
  programmes: CardListItem[]
  idPrefix: string
  emptyLabel?: string
}) {
  const label = (id: string) => programmes.find((c) => c.family === id)?.name ?? id
  const set = (k: string, v: string) => onChange({ ...values, [k]: v })
  // the programme chosen in a programme parameter narrows the variant lists
  const progParam = params.find((p) => parameterRole(p.name, rules) === "programme")
  const chosen = progParam ? programmes.find((c) => c.family === values[progParam.name]) : undefined
  const variants = chosen
    ? chosen.variants.map((v) => ({ id: v.id, name: v.name }))
    : programmes.flatMap((c) => c.variants.map((v) => ({ id: v.id, name: `${v.name} (${c.name})` })))
  const variantIds = [...new Map(variants.map((v) => [v.id, v])).values()]

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {params.map((p) => {
        const id = `${idPrefix}-${p.name}`
        const role = parameterRole(p.name, rules)
        const users = parameterUsers(p.name, rules, label)
        const v = values[p.name] ?? ""
        const wide = p.type === "json"
        return (
          <div key={p.name} className={wide ? "space-y-1 sm:col-span-2" : "space-y-1"} data-testid={`param-input-${p.name}`}>
            <Label htmlFor={id} className="text-xs">
              {p.label || p.name}
              {p.required && <span className="text-reject">*</span>}
            </Label>
            {role === "programme" ? (
              <Select value={v || "_"} onValueChange={(x) => {
                const next = { ...values, [p.name]: x === "_" ? "" : x }
                for (const q of params) if (parameterRole(q.name, rules) === "variant") next[q.name] = ""
                onChange(next)
              }}>
                <SelectTrigger id={id} className="w-full" aria-label={p.label || p.name}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="_">{emptyLabel}</SelectItem>
                  {programmes.map((c) => <SelectItem key={c.family} value={c.family}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : role === "variant" ? (
              <Select value={v || "_"} onValueChange={(x) => set(p.name, x === "_" ? "" : x)}>
                <SelectTrigger id={id} className="w-full" aria-label={p.label || p.name}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="_">{emptyLabel}</SelectItem>
                  {variantIds.map((x) => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : p.type === "json" ? (
              <Textarea id={id} rows={2} value={v} onChange={(e) => set(p.name, e.target.value)}
                        placeholder={p.example || '{"card_number": "2210457783"}'} className="font-mono text-xs" />
            ) : (
              <Input id={id} value={v} onChange={(e) => set(p.name, e.target.value)}
                     type={p.type === "date" ? "date" : p.type === "number" ? "number" : "text"}
                     step={p.type === "number" ? "any" : undefined}
                     placeholder={p.example || (p.type === "list" ? "a, b, c" : "")} className="text-xs" />
            )}
            <p className="text-muted-foreground text-[10px]"><span className="font-mono">{p.name}</span>{users && ` · used by ${users}`}</p>
          </div>
        )
      })}
    </div>
  )
}
