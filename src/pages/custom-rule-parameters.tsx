// Admin: the request parameters custom rules compare with (one list, shared by every programme).
// Server: /v1/rules/custom/parameters (docs/CUSTOM_RULES.md).
import * as React from "react"
import { Link } from "react-router-dom"
import { useQueryClient } from "@tanstack/react-query"
import { ChevronLeft, Pencil, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AdminRequired, ConfirmDialog, CopyButton, ErrorState, LoadingRows, PageHeader } from "@/components/common"
import { ParameterDialog } from "@/components/parameter-dialog"
import { qk, useCustomRules } from "@/api/queries"
import { api } from "@/api/endpoints"
import type { CustomRulesView, RequestParameter } from "@/api/types"
import { useConnection } from "@/auth/connection"
import { OPERATOR_LABEL, PARAM_TYPE_LABEL, cardValue } from "@/lib/custom-rules"

export default function CustomRuleParametersPage() {
  const { isAdmin } = useConnection()
  if (!isAdmin) return <AdminRequired what="custom rules" />
  return <Body />
}

function Body() {
  const q = useCustomRules()
  return (
    <div className="space-y-6">
      <PageHeader
        title="Request parameters"
        description="Values a caller can send with the photos (form field or query parameter). Shared by every programme: one list, so callers send the same names whatever the card. Each programme's rules decide what a parameter is compared with."
        actions={<Button variant="ghost" asChild><Link to="/custom-rules"><ChevronLeft /> Rules by programme</Link></Button>}
      />
      {q.isLoading ? (
        <Card><CardContent className="pt-6"><LoadingRows rows={4} /></CardContent></Card>
      ) : q.error || !q.data ? (
        <Card><CardContent className="pt-6"><ErrorState error={q.error} onRetry={() => q.refetch()} /></CardContent></Card>
      ) : (
        <ParametersCard view={q.data} />
      )}
    </div>
  )
}

function shellValue(v: string) {
  return /^[A-Za-z0-9_.:@/+-]+$/.test(v) ? v : `'${v.replace(/'/g, "'\\''")}'`
}

function ParametersCard({ view }: { view: CustomRulesView }) {
  const qc = useQueryClient()
  const params = view.config.parameters
  const scopeName = (id: string) => (id === "all" ? "All programmes" : view.programmes.find((p) => p.family === id)?.name ?? id)
  const [edit, setEdit] = React.useState<{ param: RequestParameter | null } | null>(null)
  const [del, setDel] = React.useState<RequestParameter | null>(null)
  const usage = (name: string) => view.parameter_usage[name] ?? []
  const usedByText = (name: string) => {
    const u = usage(name)
    if (!u.length) return "not used"
    const scopes = [...new Set(u.map((x) => scopeName(x.scope)))]
    return `${scopes.join(", ")} · ${u.length} rule${u.length === 1 ? "" : "s"}`
  }

  const lines = params.filter((p) => p.example).map((p) => `-F ${p.name}=${shellValue(p.example)}`)
  const example = ['curl -X POST -H "X-API-Key: $KEY" -F front=@front.jpg -F back=@back.jpg \\',
    ...lines.map((l) => `  ${l} \\`), "  http://<server>:8090/v1/cards/validate"].join("\n")
  const delUsage = del ? usage(del.name) : []
  const delOn = delUsage.filter((u) => u.enabled)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Request parameters ({params.length})</CardTitle>
        <CardDescription>
          Required = every request must send it, whatever the programme. Keep a parameter only one programme uses optional, and set that programme's rule to fail when it is not sent.
        </CardDescription>
        <CardAction><Button onClick={() => setEdit({ param: null })}><Plus /> Add parameter</Button></CardAction>
      </CardHeader>
      <CardContent className="space-y-5">
        {params.length === 0 ? <p className="text-muted-foreground text-sm">No parameters. Rules can still compare with fixed values.</p> : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Parameter</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Required</TableHead>
                  <TableHead>Example</TableHead>
                  <TableHead>Used by</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {params.map((p) => (
                  <TableRow key={p.name} data-testid={`cr-param-${p.name}`}>
                    <TableCell>
                      <div className="font-mono text-sm">{p.name}</div>
                      <div className="text-muted-foreground text-xs">{p.label}{p.description ? ` — ${p.description}` : ""}</div>
                    </TableCell>
                    <TableCell className="text-xs">{PARAM_TYPE_LABEL[p.type]}</TableCell>
                    <TableCell className="text-xs">{p.required ? "Yes" : "No"}</TableCell>
                    <TableCell className="max-w-[14rem] truncate font-mono text-[11px]" title={p.example}>{p.example || "—"}</TableCell>
                    <TableCell className="text-xs">{usedByText(p.name)}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button variant="ghost" size="icon" aria-label={`edit ${p.name}`} onClick={() => setEdit({ param: p })}><Pencil /></Button>
                      <Button variant="ghost" size="icon" aria-label={`delete ${p.name}`} className="text-reject" onClick={() => setDel(p)}><Trash2 /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between">
            <h3 className="text-muted-foreground text-xs font-semibold tracking-wide uppercase">Example request · built from the parameters</h3>
            <CopyButton text={example} />
          </div>
          <pre className="bg-muted overflow-x-auto rounded-md p-3 font-mono text-[11px]" data-testid="cr-example">{example}</pre>
        </section>
      </CardContent>
      {edit && <ParameterDialog view={view} param={edit.param} scopeName={scopeName} onClose={() => setEdit(null)} />}
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title={`Delete parameter ${del?.name}?`} destructive
        confirmLabel={delOn.length ? `Delete and switch off ${delOn.length} rule${delOn.length === 1 ? "" : "s"}` : "Delete"}
        description={
          <span className="space-y-2" data-testid="cr-delete-param">
            <span className="block">Callers can still send it, but it is no longer read.</span>
            {delUsage.length > 0 && (
              <>
                <span className="block font-medium">Used by {delUsage.length} rule{delUsage.length === 1 ? "" : "s"}</span>
                {delUsage.map((u) => {
                  const r = view.config.rules.find((x) => x.id === u.rule)
                  return <span key={u.rule} className="block text-xs">{scopeName(u.scope)} · {u.name}{r ? `: ${cardValue(r)} ${OPERATOR_LABEL[r.operator]} {${del?.name}}` : ""}</span>
                })}
                <span className="block">{delUsage.length === 1 ? "That rule is" : "Those rules are"} switched off with the parameter, and stay{delUsage.length === 1 ? "s" : ""} in the list so you can point {delUsage.length === 1 ? "it" : "them"} at another parameter or delete {delUsage.length === 1 ? "it" : "them"}.</span>
              </>
            )}
          </span>
        }
        onConfirm={async () => {
          if (!del) return
          const v = await api.deleteCustomRuleParameter(del.name)
          qc.setQueryData(qk.customRules, v)
          toast.success(`Parameter deleted${v.rules_switched_off?.length ? `; ${v.rules_switched_off.length} rule${v.rules_switched_off.length === 1 ? "" : "s"} switched off` : ""}`)
        }} />
    </Card>
  )
}
