// One function per API operation (docs/API.md). Grouped like the API reference.
import { request, streamRequest } from "./client"
import type * as T from "./types"

/**
 * Photos of one card. `image` = one photo, side detected (schema 2.0 field). `front` / `back` = photos
 * of a known side. `images` = up to two photos, sides detected. At most two photos in total (2.1).
 */
export interface CardPhotos {
  image?: Blob
  front?: Blob
  back?: Blob
  images?: Blob[]
}

export function photoCount(p: CardPhotos) {
  return (p.image ? 1 : 0) + (p.front ? 1 : 0) + (p.back ? 1 : 0) + (p.images?.length ?? 0)
}

/** Request parameters for the custom rules, by parameter name, as the caller sends them (text). */
export type ExpectedSend = Record<string, string>

function photoForm(p: CardPhotos, requestId?: string, expected?: ExpectedSend, straighten?: boolean) {
  const f = new FormData()
  const name = (b: Blob, field: string, i = 0) => (b instanceof File ? b.name : `${field}${i ? i : ""}.jpg`)
  if (p.front) f.append("front", p.front, name(p.front, "front"))
  if (p.back) f.append("back", p.back, name(p.back, "back"))
  if (p.image) f.append("image", p.image, name(p.image, "image"))
  p.images?.forEach((b, i) => f.append("images", b, name(b, "images", i)))
  if (requestId) f.append("request_id", requestId)
  if (expected) for (const [k, v] of Object.entries(expected)) if (v.trim()) f.append(k, v.trim())
  if (straighten !== undefined) f.append("straighten", String(straighten))   // this request only; else the setting
  return f
}

const Y = { "Content-Type": "application/yaml" }
const refLayout = (id: string, refId: string) => `/v1/cards/${encodeURIComponent(id)}/references/${encodeURIComponent(refId)}/layout`

export const api = {
  // ------------------------------------------------------------ 1. validation
  /** One photo, as in schema 2.0 (field `image`). */
  validate(image: Blob, filename: string, opts: { requestId?: string; store?: boolean } = {}) {
    return api.validatePhotos({ image: image instanceof File ? image : new File([image], filename, { type: image.type }) }, opts)
  },
  /** One or two photos of one card (front/back/image/images). */
  validatePhotos(photos: CardPhotos, opts: { requestId?: string; store?: boolean; expected?: ExpectedSend; straighten?: boolean } = {}) {
    return request<T.ValidationResult>("/v1/cards/validate", { method: "POST", body: photoForm(photos, opts.requestId, opts.expected, opts.straighten), query: { store: opts.store ?? true }, timeoutMs: 120_000 })
  },
  validateStream(
    photos: CardPhotos,
    onEvent: (event: string, data: unknown) => void,
    opts: { requestId?: string; store?: boolean; mode?: "delta" | "snapshot"; signal?: AbortSignal; expected?: ExpectedSend; straighten?: boolean } = {}
  ) {
    return streamRequest("/v1/cards/validate/stream", photoForm(photos, opts.requestId, opts.expected, opts.straighten), { store: opts.store ?? true, mode: opts.mode ?? "delta" }, onEvent, opts.signal)
  },
  // ------------------------------------------------------------ custom rules (admin)
  customRules: () => request<T.CustomRulesView>("/v1/rules/custom"),
  putCustomRules: (cfg: T.CustomRulesConfig) => request<T.CustomRulesView>("/v1/rules/custom", { method: "PUT", json: cfg }),
  patchCustomRules: (patch: Partial<T.CustomRulesConfig>) => request<T.CustomRulesView>("/v1/rules/custom", { method: "PATCH", json: patch }),
  resetCustomRules: () => request<T.CustomRulesView>("/v1/rules/custom", { method: "DELETE" }),
  addCustomRuleParameter: (p: T.RequestParameter) => request<T.CustomRulesView>("/v1/rules/custom/parameters", { method: "POST", json: p }),
  putCustomRuleParameter: (name: string, p: T.RequestParameter) =>
    request<T.CustomRulesView>(`/v1/rules/custom/parameters/${encodeURIComponent(name)}`, { method: "PUT", json: p }),
  deleteCustomRuleParameter: (name: string) =>
    request<T.CustomRulesView>(`/v1/rules/custom/parameters/${encodeURIComponent(name)}`, { method: "DELETE" }),
  addCustomRule: (rule: T.CustomRule) => request<T.CustomRulesView>("/v1/rules/custom/rules", { method: "POST", json: rule }),
  putCustomRule: (id: string, rule: T.CustomRule) =>
    request<T.CustomRulesView>(`/v1/rules/custom/rules/${encodeURIComponent(id)}`, { method: "PUT", json: rule }),
  deleteCustomRule: (id: string) => request<T.CustomRulesView>(`/v1/rules/custom/rules/${encodeURIComponent(id)}`, { method: "DELETE" }),
  copyCustomRules: (body: { from: string; to: string; rules?: string[]; mode: "add" | "replace" }) =>
    request<T.CustomRulesView>("/v1/rules/custom/rules/copy", { method: "POST", json: body }),
  putCustomRulesProgramme: (family: string, settings: T.ProgrammeSettings) =>
    request<T.CustomRulesView>(`/v1/rules/custom/programmes/${encodeURIComponent(family)}`, { method: "PUT", json: settings }),
  testCustomRules: (body: { run_id?: string; result?: T.ValidationResult; expected?: Record<string, unknown>; config?: T.CustomRulesConfig }) =>
    request<T.CustomRulesTest>("/v1/rules/custom/test", { method: "POST", json: body }),
  pipelineSteps: () => request<{ steps: T.PipelineStep[] }>("/v1/pipeline/steps"),

  // ------------------------------------------------------------ 2. cards & references
  listCards: () => request<T.CardList>("/v1/cards"),
  getCard: (id: string) => request<T.CardView>(`/v1/cards/${encodeURIComponent(id)}`),
  getCardYaml: (id: string) => request<string>(`/v1/cards/${encodeURIComponent(id)}`, { query: { format: "yaml" }, headers: { Accept: "application/yaml" }, expect: "text" }),
  putCardYaml: (id: string, yaml: string, force = false) =>
    request<T.PutCardResult>(`/v1/cards/${encodeURIComponent(id)}`, { method: "PUT", body: yaml, headers: Y, query: { force: force || undefined } }),
  putCardJson: (id: string, def: T.CardFamily, force = false) =>
    request<T.PutCardResult>(`/v1/cards/${encodeURIComponent(id)}`, { method: "PUT", json: def, query: { force: force || undefined } }),
  deleteCard: (id: string, force = false) =>
    request<{ family: string; references_deleted: number; registry_version: string; note?: string }>(`/v1/cards/${encodeURIComponent(id)}`, { method: "DELETE", query: { force: force || undefined } }),
  listReferences: (id: string) => request<T.ReferenceList>(`/v1/cards/${encodeURIComponent(id)}/references`),
  /** `card`: straightened to the card frame that field boxes are measured on */
  referenceImagePath: (id: string, refId: string, frame?: "card") =>
    `/v1/cards/${encodeURIComponent(id)}/references/${encodeURIComponent(refId)}/image` + (frame ? `?frame=${frame}` : ""),
  getReferenceLayout: (id: string, refId: string) => request<T.ReferenceLayoutView>(refLayout(id, refId)),
  putReferenceLayout: (id: string, refId: string, fields: Record<string, T.Box>, source: "manual" | "detected" = "manual") =>
    request<T.ReferenceLayoutView>(refLayout(id, refId), { method: "PUT", json: { fields, source } }),
  deleteReferenceLayout: (id: string, refId: string) => request<T.ReferenceLayoutView>(refLayout(id, refId), { method: "DELETE" }),
  detectReferenceLayout: (id: string, refId: string, save = false) =>
    request<T.LayoutDetectResult>(refLayout(id, refId) + "/detect", { method: "POST", query: { save }, timeoutMs: 120_000 }),
  uploadReferences(id: string, variant: string, files: File[], detectCard = true, side?: T.Side) {
    const f = new FormData()
    files.forEach((x) => f.append("images", x, x.name))
    return request<T.UploadRefResult>(`/v1/cards/${encodeURIComponent(id)}/variants/${encodeURIComponent(variant)}/references`, {
      method: "POST",
      body: f,
      query: { detect_card: detectCard, side }, // side omitted = front (and for 2.0 servers)
      timeoutMs: 300_000,
    })
  },
  deleteReference: (id: string, refId: string, force = false) =>
    request<{ variant: string; reference_images_in_variant: number }>(`/v1/cards/${encodeURIComponent(id)}/references/${encodeURIComponent(refId)}`, {
      method: "DELETE",
      query: { force: force || undefined },
    }),

  // ------------------------------------------------------------ 3. registry
  registry: () => request<T.RegistrySummary>("/v1/registry"),
  syncRegistry: (prune = true, reembed = false) => request<T.SyncResult>("/v1/registry/sync", { method: "POST", query: { prune, reembed }, timeoutMs: 600_000 }),
  reloadRegistry: () => request<Record<string, unknown>>("/v1/registry/reload", { method: "POST" }),

  // ------------------------------------------------------------ 4. runs, review, stats
  listRuns: (q: { status?: string; family?: string; review_status?: string; since?: string; until?: string; before?: number | null; limit?: number }) =>
    request<T.Page<T.RunSummary>>("/v1/runs", { query: q as Record<string, string> }),
  reviewQueue: (q: { family?: string; before?: number | null; limit?: number } = {}) => request<T.ReviewQueue>("/v1/review", { query: q as Record<string, string> }),
  getRun: (id: string) => request<T.RunDetail>(`/v1/runs/${encodeURIComponent(id)}`),
  /** Main photo by default; `side` or `photo` (upload position) pick one photo of a two-photo run (2.1). */
  runImagePath: (id: string, which?: { side?: T.Side; photo?: number }) =>
    `/v1/runs/${encodeURIComponent(id)}/image` + (which?.side ? `?side=${which.side}` : which?.photo != null ? `?photo=${which.photo}` : ""),
  deleteRun: (id: string) => request<{ deleted: string }>(`/v1/runs/${encodeURIComponent(id)}`, { method: "DELETE" }),
  reviewRun: (id: string, body: T.ReviewIn) => request<T.RunDetail>(`/v1/runs/${encodeURIComponent(id)}/review`, { method: "POST", json: body }),
  pruneRuns: (olderThanDays?: number) => request<{ deleted: number; older_than_days: number }>("/v1/runs/prune", { method: "POST", query: { older_than_days: olderThanDays } }),
  stats: (q: { since?: string; until?: string; family?: string }) => request<T.Stats>("/v1/stats", { query: q }),

  // ------------------------------------------------------------ 5. settings
  settings: () => request<T.SettingsView>("/v1/settings"),
  patchSettings: (patch: T.SettingsValues | Record<string, unknown>) => request<T.SettingsView>("/v1/settings", { method: "PATCH", json: patch }),
  resetSettings: (section?: string) => request<T.SettingsView>("/v1/settings", { method: "DELETE", query: { section } }),

  // ------------------------------------------------------------ 9. AI classification and API keys (server 2.2)
  aiConfig: () => request<T.AiConfigView>("/v1/ai/config"),
  patchAiConfig: (patch: T.AiConfigPatch) => request<T.AiConfigView>("/v1/ai/config", { method: "PATCH", json: patch }),
  resetAiConfig: () => request<T.AiConfigView>("/v1/ai/config", { method: "DELETE" }),
  testAi: (patch: T.AiConfigPatch = {}) => request<T.AiTestResult>("/v1/ai/test", { method: "POST", json: patch, timeoutMs: 150_000 }),
  recommendedAiConfig: (section: "ocr_ai_request" | "message_request") =>
    request<T.AiConfigView>("/v1/ai/config/recommended", { method: "POST", json: { section } }),
  tryAiFields: (body: { family: string; ocr_text: string; fields?: string[]; settings?: Partial<T.OcrAiRequest> }) =>
    request<T.AiTryFields>("/v1/ai/try/fields", { method: "POST", json: body, timeoutMs: 150_000 }),
  tryAiCardType: (body: { ocr_text: string; settings?: Partial<T.OcrAiRequest> }) =>
    request<T.AiTryCardType>("/v1/ai/try/card-type", { method: "POST", json: body, timeoutMs: 150_000 }),
  tryAiMessage: (body: { reasons: string[]; status?: "REJECT" | "REVIEW" | "ACCEPT"; languages?: string[]; settings?: Partial<T.MessageRequest> }) =>
    request<T.AiTryMessage>("/v1/ai/try/message", { method: "POST", json: body, timeoutMs: 150_000 }),
  access: () => request<T.AccessView>("/v1/access"),
  setRequireApiKey: (required: boolean) => request<T.AccessView>("/v1/access", { method: "PATCH", json: { require_api_key: required } }),
  createApiKey: (name: string) => request<T.ApiKeyCreated>("/v1/access/keys", { method: "POST", json: { name } }),
  revokeApiKey: (id: string) => request<T.AccessView>(`/v1/access/keys/${encodeURIComponent(id)}`, { method: "DELETE" }),

  // ------------------------------------------------------------ 6. evaluation
  uploadEvaluationSet(file: File, name: string) {
    const f = new FormData()
    f.append("file", file, file.name)
    f.append("name", name)
    return request<T.EvaluationSet>("/v1/evaluation-sets", { method: "POST", body: f, timeoutMs: 600_000 })
  },
  evaluationSetFromRuns: (body: { name?: string; since?: string; until?: string; family?: string }) =>
    request<T.EvaluationSet>("/v1/evaluation-sets/from-runs", { method: "POST", json: body, timeoutMs: 300_000 }),
  listEvaluationSets: () => request<{ items: T.EvaluationSet[] }>("/v1/evaluation-sets"),
  getEvaluationSet: (id: string) => request<T.EvaluationSet>(`/v1/evaluation-sets/${encodeURIComponent(id)}`),
  deleteEvaluationSet: (id: string) => request<{ deleted: string }>(`/v1/evaluation-sets/${encodeURIComponent(id)}`, { method: "DELETE" }),
  startEvaluation: (body: { set_id: string; settings?: T.SettingsValues; today?: string }) => request<T.Evaluation>("/v1/evaluations", { method: "POST", json: body }),
  listEvaluations: (setId?: string) => request<{ items: T.Evaluation[] }>("/v1/evaluations", { query: { set_id: setId } }),
  getEvaluation: (id: string, rows = true) => request<T.Evaluation>(`/v1/evaluations/${encodeURIComponent(id)}`, { query: { rows } }),
  deleteEvaluation: (id: string) => request<{ deleted: string }>(`/v1/evaluations/${encodeURIComponent(id)}`, { method: "DELETE" }),

  // ------------------------------------------------------------ live requests (admin)
  liveList: (limit = 50) => request<{ items: T.LiveItem[]; running: number; enabled: boolean }>("/v1/live", { query: { limit } }),
  liveGet: (id: string) => request<T.LiveDetail>(`/v1/live/${encodeURIComponent(id)}`),

  // ------------------------------------------------------------ result webhook (admin)
  webhook: () => request<T.WebhookView>("/v1/webhook"),
  patchWebhook: (patch: T.WebhookPatch) => request<T.WebhookView>("/v1/webhook", { method: "PATCH", json: patch }),
  resetWebhook: () => request<T.WebhookView>("/v1/webhook", { method: "DELETE" }),
  testWebhook: (settings?: T.WebhookPatch) =>
    request<T.WebhookTestResult>("/v1/webhook/test", { method: "POST", json: settings ? { settings } : {}, timeoutMs: 90_000 }),
  webhookDeliveries: (opts: { limit?: number; state?: string } = {}) =>
    request<{ items: T.WebhookDelivery[]; count: number }>("/v1/webhook/deliveries", { query: { limit: opts.limit ?? 50, state: opts.state } }),
  resendDelivery: (id: string) => request<{ delivery_id: string }>(`/v1/webhook/deliveries/${encodeURIComponent(id)}/resend`, { method: "POST" }),

  // ------------------------------------------------------------ backups of the Qdrant collections (admin)
  qdrantInfo: () => request<T.QdrantInfo>("/v1/backups/qdrant", { timeoutMs: 60_000 }),
  listBackups: () => request<T.BackupList>("/v1/backups"),
  createBackup: (body: { collections: string[]; note?: string }) =>
    request<T.Backup>("/v1/backups", { method: "POST", json: body, timeoutMs: 1_800_000 }),
  uploadBackup(file: File, note = "") {
    const f = new FormData()
    f.append("file", file, file.name)
    f.append("note", note)
    return request<T.Backup>("/v1/backups/upload", { method: "POST", body: f, timeoutMs: 1_800_000 })
  },
  deleteBackup: (id: string) => request<{ deleted: string }>(`/v1/backups/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** The backup file as a Blob (the admin token is sent as a header, so no plain link). */
  async downloadBackup(id: string): Promise<Blob> {
    const res = await request<Response>(`/v1/backups/${encodeURIComponent(id)}/download`, { raw: true, timeoutMs: 1_800_000 })
    return res.blob()
  },
  /** The backup file built and streamed by the server; nothing is kept there (POST /v1/backups/export). */
  async exportBackup(collections: string[], note = ""): Promise<{ blob: Blob; filename: string }> {
    const res = await request<Response>("/v1/backups/export", { method: "POST", json: { collections, note }, raw: true, timeoutMs: 1_800_000 })
    const m = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")
    return { blob: await res.blob(), filename: m?.[1] ?? "qdrant-export.jsonl.gz" }
  },
  restoreFromFile(file: File, opts: { collections?: string[]; targets?: Record<string, string>; safety_backup?: boolean; force?: boolean }) {
    const f = new FormData()
    f.append("file", file, file.name)
    if (opts.collections?.length) f.append("collections", opts.collections.join(","))
    if (opts.targets && Object.keys(opts.targets).length) f.append("targets", JSON.stringify(opts.targets))
    if (opts.safety_backup !== undefined) f.append("safety_backup", String(opts.safety_backup))
    if (opts.force) f.append("force", "true")
    return request<T.RestoreResult>("/v1/backups/restore-file", { method: "POST", body: f, timeoutMs: 1_800_000 })
  },
  restoreBackup: (id: string, body: { collections?: string[]; targets?: Record<string, string>; safety_backup?: boolean; force?: boolean }) =>
    request<T.RestoreResult>(`/v1/backups/${encodeURIComponent(id)}/restore`, { method: "POST", json: body, timeoutMs: 1_800_000 }),

  // ------------------------------------------------------------ 7. health
  live: () => request<{ status: string }>("/health/live", { timeoutMs: 8000 }),
  ready: () => request<T.Ready>("/health/ready", { timeoutMs: 8000 }),
  metrics: () => request<string>("/metrics", { headers: { Accept: "text/plain" }, expect: "text" }),
}
