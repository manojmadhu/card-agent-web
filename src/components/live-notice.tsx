// On "Validate a card": validations still running on the server (started here before leaving the page,
// in another tab, or by another client), each one click away from its live view.
import { Link } from "react-router-dom"
import { RadioTower } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { useLive } from "@/api/queries"
import { useConnection } from "@/auth/connection"
import { STAGE_TEXT } from "@/lib/use-validation-stream"
import { relTime } from "@/lib/format"

export function RunningNotice({ exclude }: { exclude?: string }) {
  const { isAdmin } = useConnection()
  const q = useLive(isAdmin, 2500)
  const running = (q.data?.items ?? []).filter((x) => x.state === "running" && x.request_id !== exclude)
  if (!running.length) return null
  return (
    <Card className="border-chart-4/40 bg-chart-4/5 gap-2 py-3" data-testid="running-notice">
      <CardContent className="space-y-2 px-4">
        <div className="flex items-center gap-2 text-sm font-medium">
          <RadioTower className="text-chart-4 size-4" /> {running.length === 1 ? "A validation is running" : `${running.length} validations are running`}
          <Button variant="link" size="sm" className="ml-auto h-auto p-0 text-xs" asChild><Link to="/live">All live requests</Link></Button>
        </div>
        {running.slice(0, 3).map((x) => (
          <div key={x.id} className="flex items-center gap-2 text-xs">
            <span className="bg-chart-4 size-1.5 shrink-0 animate-pulse rounded-full" />
            <span className="truncate font-mono">{x.request_id ?? x.id}</span>
            <span className="text-muted-foreground truncate">{(x.current && STAGE_TEXT[x.current]) ?? "Processing…"} · {relTime(x.started_at)}</span>
            <Button size="sm" variant="outline" className="ml-auto h-7" asChild>
              <Link to={`/live/${x.id}`} data-testid={`running-follow-${x.id}`}>Follow live</Link>
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
