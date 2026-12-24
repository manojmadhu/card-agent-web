// Admin: backup and restore of the Qdrant collections (API /v1/backups). The agent's Qdrant connection and
// its collections, backups on the API server (download, restore, delete), and upload of a backup file.
import * as React from "react"
import { useQueryClient } from "@tanstack/react-query"
import { ArchiveRestore, CheckCircle2, DatabaseBackup, Download, Loader2, RefreshCw, Trash2, TriangleAlert, Upload, XCircle } from "lucide-react"
import { toast } from "sonner"
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { AdminRequired, ConfirmDialog, EmptyState, ErrorState, Kv, LoadingRows, PageHeader, toastError } from "@/components/common"
import { useBackups, useQdrantInfo } from "@/api/queries"
import { api } from "@/api/endpoints"
import { ApiError } from "@/api/client"
import type { Backup, QdrantCollection, RestoreResult } from "@/api/types"
import { useConnection } from "@/auth/connection"
import { fmtBytes, relTime } from "@/lib/format"
import { cn } from "@/lib/utils"

const ORIGIN: Record<Backup["origin"], { label: string; tone: string }> = {
  manual: { label: "backup", tone: "" },
  upload: { label: "uploaded", tone: "border-chart-2/40 text-chart-2" },
  safety: { label: "safety", tone: "border-review/50 text-review" },
}

function vectorsLabel(c: QdrantCollection) {
  if (c.vectors === "dense") return `dense · ${c.vector_size}`
  if (c.vectors === "named") return "named"
  return "none (payload only)"
}

export default function BackupsPage() {
  const { isAdmin } = useConnection()
  const info = useQdrantInfo(isAdmin)
  const backups = useBackups(isAdmin)
  const qc = useQueryClient()
  const [picked, setPicked] = React.useState<string[]>([])
  const [note, setNote] = React.useState("")
  const [busy, setBusy] = React.useState<string | null>(null)
  const [restoring, setRestoring] = React.useState<Backup | null>(null)
  const [deleting, setDeleting] = React.useState<Backup | null>(null)
  const [last, setLast] = React.useState<RestoreResult | null>(null)
  const fileRef = React.useRef<HTMLInputElement>(null)
  if (!isAdmin) return <AdminRequired what="Backup & restore" />

  const cols = info.data?.collections ?? []
  const refresh = () => qc.invalidateQueries({ queryKey: ["backups"] })
  const toggle = (n: string) => setPicked(picked.includes(n) ? picked.filter((x) => x !== n) : [...picked, n])
  const agentCols = cols.filter((c) => c.agent && !c.error).map((c) => c.name)

  const create = async () => {
    setBusy("create")
    try {
      const b = await api.createBackup({ collections: picked, note: note.trim() })
      toast.success(`Backup ${b.id} created`, { description: `${b.collections.length} collection(s) · ${b.points} points · ${fmtBytes(b.bytes)}` })
      setNote("")
      refresh()
    } catch (e) {
      toastError(e, "Backup failed")
    } finally {
      setBusy(null)
    }
  }
  const download = async (b: Backup) => {
    setBusy(`dl-${b.id}`)
    try {
      const blob = await api.downloadBackup(b.id)
      const a = document.createElement("a")
      a.href = URL.createObjectURL(blob)
      a.download = `qdrant-${b.id}.jsonl.gz`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    } catch (e) {
      toastError(e, "Download failed")
    } finally {
      setBusy(null)
    }
  }
  const upload = async (f: File) => {
    setBusy("upload")
    try {
      const b = await api.uploadBackup(f)
      toast.success(`Backup file added as ${b.id}`, { description: `${b.collections.map((c) => c.name).join(", ")} · ${b.points} points` })
      refresh()
    } catch (e) {
      toastError(e, "Upload failed")
    } finally {
      setBusy(null)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Backup & restore"
        description="Back up collections of the vector database (Qdrant) to a file on the API server, download it, and restore it later — on this server or another one. Restoring replaces the target collections; their current content is backed up first."
      />

      <Card data-testid="qdrant-card">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <DatabaseBackup className="size-5" /> Vector database
            {info.data && (info.data.connected
              ? <Badge variant="outline" className="border-accept/40 text-accept" data-testid="qdrant-status"><CheckCircle2 /> connected</Badge>
              : <Badge variant="outline" className="border-reject/40 text-reject" data-testid="qdrant-status"><XCircle /> not connected</Badge>)}
          </CardTitle>
          <CardDescription>The Qdrant the API is connected to (<span className="font-mono">qdrant.*</span> in settings.yaml). Choose the collections to back up.</CardDescription>
          <CardAction>
            <Button variant="outline" size="sm" onClick={refresh} disabled={info.isFetching}><RefreshCw className={cn(info.isFetching && "animate-spin")} /> Refresh</Button>
          </CardAction>
        </CardHeader>
        <CardContent className="space-y-4">
          {info.error ? <ErrorState error={info.error} onRetry={() => info.refetch()} compact /> : !info.data ? <LoadingRows rows={4} /> : (
            <>
              <div className="grid grid-cols-2 gap-4 rounded-lg border p-3 md:grid-cols-4">
                <Kv k="Mode" v={info.data.mode} />
                <Kv k="Address" v={info.data.url} mono />
                <Kv k="API key" v={info.data.mode === "server" ? (info.data.api_key_set ? "set" : "none") : "—"} />
                <Kv k="Agent's collections" v={`${info.data.prefix}_*`} mono />
              </div>
              {info.data.error && <p className="text-reject text-sm" role="alert">{info.data.error}</p>}
              {cols.length === 0 ? <EmptyState title="No collections">The database has no collections yet.</EmptyState> : (
                <Table data-testid="collections-table">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">
                        <Checkbox aria-label="Select all collections" checked={picked.length > 0 && picked.length === cols.filter((c) => !c.error).length}
                                  onCheckedChange={(on) => setPicked(on ? cols.filter((c) => !c.error).map((c) => c.name) : [])} />
                      </TableHead>
                      <TableHead>Collection</TableHead>
                      <TableHead className="text-right">Points</TableHead>
                      <TableHead>Vectors</TableHead>
                      <TableHead>Payload indexes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {cols.map((c) => (
                      <TableRow key={c.name} data-testid={`collection-${c.name}`} className={cn(picked.includes(c.name) && "bg-muted/50")}>
                        <TableCell>
                          <Checkbox aria-label={`Select ${c.name}`} checked={picked.includes(c.name)} disabled={!!c.error} onCheckedChange={() => toggle(c.name)} />
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          {c.name} {c.agent && <Badge variant="secondary" className="ml-1 font-sans text-[10px]">agent</Badge>}
                          {c.error && <div className="text-reject font-sans">{c.error}</div>}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{c.points ?? "—"}</TableCell>
                        <TableCell className="text-xs">{c.error ? "—" : vectorsLabel(c)}</TableCell>
                        <TableCell className="text-muted-foreground font-mono text-[11px]">{c.payload_indexes?.join(", ") || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </>
          )}
        </CardContent>
        <CardFooter className="flex flex-wrap items-end gap-3">
          <Button variant="ghost" size="sm" onClick={() => setPicked(agentCols)} disabled={!agentCols.length}>Select the agent's collections</Button>
          <div className="min-w-56 flex-1 space-y-1">
            <Label htmlFor="backup-note" className="text-xs">Note (optional)</Label>
            <Input id="backup-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. before the registry sync" />
          </div>
          <Button onClick={create} disabled={!picked.length || busy !== null} data-testid="backup-create">
            {busy === "create" ? <Loader2 className="animate-spin" /> : <DatabaseBackup />} Back up {picked.length ? `${picked.length} collection${picked.length > 1 ? "s" : ""}` : "selected"}
          </Button>
        </CardFooter>
      </Card>

      {last && <RestoreSummary result={last} onClose={() => setLast(null)} />}

      <Card data-testid="backups-card">
        <CardHeader>
          <CardTitle>Backups</CardTitle>
          <CardDescription>
            Kept on the API server in <span className="font-mono">{backups.data?.store_dir ?? "backup.store_dir"}</span>. Download a backup to keep it elsewhere; upload one to restore it here. Backups hold personal data (runs, card numbers): keep the files protected.
          </CardDescription>
          <CardAction>
            <input ref={fileRef} id="backup-upload" type="file" accept=".gz,application/gzip" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f) }} />
            <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()} disabled={busy !== null}>
              {busy === "upload" ? <Loader2 className="animate-spin" /> : <Upload />} Upload backup…
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent>
          {backups.data?.writable === false && (
            <p className="border-review/40 bg-review/5 text-review mb-3 flex gap-2 rounded-md border p-3 text-sm" role="alert" data-testid="backups-not-writable">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {backups.data.problem}
            </p>
          )}
          {backups.error ? <ErrorState error={backups.error} onRetry={() => backups.refetch()} compact /> : !backups.data ? <LoadingRows rows={3} /> :
            backups.data.items.length === 0 ? <EmptyState icon={<DatabaseBackup />} title="No backups yet">Select collections above and click <b>Back up</b>, or upload a backup file.</EmptyState> : (
              <Table data-testid="backups-table">
                <TableHeader>
                  <TableRow>
                    <TableHead>Created</TableHead>
                    <TableHead>Collections</TableHead>
                    <TableHead className="text-right">Points</TableHead>
                    <TableHead className="text-right">Size</TableHead>
                    <TableHead>Note</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {backups.data.items.map((b) => (
                    <TableRow key={b.id} data-testid={`backup-${b.id}`}>
                      <TableCell className="whitespace-nowrap">
                        <div className="text-sm">{relTime(b.created_at)}</div>
                        <div className="text-muted-foreground flex items-center gap-1.5 font-mono text-[11px]">
                          {b.id} <Badge variant="outline" className={cn("font-sans text-[10px]", ORIGIN[b.origin]?.tone)}>{ORIGIN[b.origin]?.label ?? b.origin}</Badge>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {b.collections.map((c) => <div key={c.name}>{c.name} <span className="text-muted-foreground">· {c.points}</span></div>)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{b.points}</TableCell>
                      <TableCell className="text-right tabular-nums whitespace-nowrap">{fmtBytes(b.bytes)}</TableCell>
                      <TableCell className="text-muted-foreground max-w-56 truncate text-xs" title={b.note}>{b.note || "—"}</TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <Button variant="ghost" size="sm" onClick={() => download(b)} disabled={busy !== null} data-testid={`backup-download-${b.id}`}>
                          {busy === `dl-${b.id}` ? <Loader2 className="animate-spin" /> : <Download />} Download
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setRestoring(b)} disabled={busy !== null} data-testid={`backup-restore-${b.id}`}>
                          <ArchiveRestore /> Restore…
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={`Delete backup ${b.id}`} onClick={() => setDeleting(b)} disabled={busy !== null} data-testid={`backup-delete-${b.id}`}>
                          <Trash2 />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
        </CardContent>
      </Card>

      {restoring && (
        <RestoreDialog backup={restoring} existing={new Set(cols.map((c) => c.name))} prefix={info.data?.prefix ?? ""}
                       onClose={() => setRestoring(null)} onDone={(r) => { setLast(r); setRestoring(null); refresh(); qc.invalidateQueries() }} />
      )}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="Delete this backup?"
        description={<p>Backup <span className="font-mono">{deleting?.id}</span> is removed from the API server. Collections in the database are not touched. Download it first to keep a copy.</p>}
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          await api.deleteBackup(deleting!.id)
          toast.success(`Backup ${deleting!.id} deleted`)
          refresh()
        }}
      />
    </div>
  )
}

function RestoreDialog({ backup, existing, prefix, onClose, onDone }: {
  backup: Backup; existing: Set<string>; prefix: string; onClose: () => void; onDone: (r: RestoreResult) => void
}) {
  const [chosen, setChosen] = React.useState<string[]>(backup.collections.map((c) => c.name))
  const [targets, setTargets] = React.useState<Record<string, string>>(Object.fromEntries(backup.collections.map((c) => [c.name, c.name])))
  const [safety, setSafety] = React.useState(true)
  const [typed, setTyped] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [needForce, setNeedForce] = React.useState(false)
  const replaces = chosen.filter((c) => existing.has((targets[c] || c).trim()))
  const agentTouched = chosen.some((c) => (targets[c] || c).trim().startsWith(`${prefix}_`))
  const okName = chosen.every((c) => /^[A-Za-z0-9_-]{1,128}$/.test((targets[c] || "").trim()))
  const ok = chosen.length > 0 && okName && (replaces.length === 0 || typed === "RESTORE")

  const run = async (force = false) => {
    setBusy(true)
    setError(null)
    try {
      const t = Object.fromEntries(chosen.filter((c) => targets[c].trim() !== c).map((c) => [c, targets[c].trim()]))
      const r = await api.restoreBackup(backup.id, { collections: chosen, targets: Object.keys(t).length ? t : undefined, safety_backup: safety, force })
      toast.success(`Restored ${r.restored.length} collection(s)`, { description: r.restored.map((x) => `${x.target}: ${x.points} points`).join(" · ") })
      onDone(r)
    } catch (e) {
      setNeedForce(e instanceof ApiError && e.status === 409 && String(e.message).includes("force"))
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-2xl" data-testid="restore-dialog">
        <DialogHeader>
          <DialogTitle>Restore backup {backup.id}</DialogTitle>
          <DialogDescription>
            Each chosen collection is restored into its target: a target that exists is <b>replaced</b> (deleted, created again, filled from the backup). Give another target name to restore a copy without touching live data.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {backup.collections.map((c) => {
            const on = chosen.includes(c.name)
            const tgt = (targets[c.name] || "").trim()
            return (
              <div key={c.name} className={cn("grid grid-cols-[auto_1fr_1fr] items-center gap-3 rounded-md border p-2", !on && "opacity-60")} data-testid={`restore-row-${c.name}`}>
                <Checkbox aria-label={`Restore ${c.name}`} checked={on} onCheckedChange={() => setChosen(on ? chosen.filter((x) => x !== c.name) : [...chosen, c.name])} />
                <div className="min-w-0">
                  <div className="truncate font-mono text-xs">{c.name}</div>
                  <div className="text-muted-foreground text-[11px]">{c.points} points</div>
                </div>
                <div className="space-y-0.5">
                  <Input aria-label={`Target for ${c.name}`} value={targets[c.name]} disabled={!on} className="h-8 font-mono text-xs" data-testid={`restore-target-${c.name}`}
                         onChange={(e) => setTargets({ ...targets, [c.name]: e.target.value })} />
                  {on && <div className={cn("text-[11px]", existing.has(tgt) ? "text-review" : "text-muted-foreground")}>{existing.has(tgt) ? "replaces the existing collection" : "new collection"}</div>}
                </div>
              </div>
            )
          })}
        </div>
        <div className="flex items-start justify-between gap-3 rounded-md border p-3">
          <div>
            <Label htmlFor="restore-safety" className="text-sm">Back up the current data first</Label>
            <p className="text-muted-foreground text-xs">A safety backup of every target that exists, so this restore can be undone.</p>
          </div>
          <Switch id="restore-safety" checked={safety} onCheckedChange={setSafety} />
        </div>
        {agentTouched && (
          <p className="text-muted-foreground text-xs">The agent's own collections are restored: the agent reloads, and cards, settings, AI configuration, custom rules and API keys from the backup are used at once on every server.</p>
        )}
        {replaces.length > 0 && (
          <div className="space-y-1.5">
            <Label htmlFor="restore-confirm" className="text-xs">Replaces {replaces.join(", ")}. Type <span className="font-mono font-semibold">RESTORE</span> to confirm</Label>
            <Input id="restore-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="font-mono" />
          </div>
        )}
        {!okName && <p className="text-reject text-xs">Target names: letters, digits, _ and - only.</p>}
        {error && <p className="text-reject text-sm" role="alert" data-testid="restore-error">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          {needForce && <Button variant="destructive" onClick={() => run(true)} disabled={busy || !ok}>Restore anyway</Button>}
          <Button onClick={() => run()} disabled={busy || !ok} data-testid="restore-submit">
            {busy ? <Loader2 className="animate-spin" /> : <ArchiveRestore />} Restore
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RestoreSummary({ result, onClose }: { result: RestoreResult; onClose: () => void }) {
  return (
    <Card className="border-accept/40" data-testid="restore-summary">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CheckCircle2 className="text-accept size-5" /> Restore finished</CardTitle>
        <CardAction><Button variant="ghost" size="sm" onClick={onClose}>Close</Button></CardAction>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        {result.restored.map((r) => (
          <div key={r.target} className="font-mono text-xs">{r.name} → {r.target}: {r.points} points</div>
        ))}
        {result.safety_backup && <p>Previous data saved in backup <span className="font-mono">{result.safety_backup.id}</span> — restore it to undo.</p>}
        {result.reloaded && <p className="text-muted-foreground text-xs">Agent reloaded: {result.reloaded}</p>}
      </CardContent>
    </Card>
  )
}
