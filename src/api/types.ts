// Types for the card-agent-enterprise v1 API (branch feature/qdrant-platform, docs/API.md).
// Shapes are taken from the server's pydantic models and from recorded responses.

export type Decision = "ACCEPT" | "REVIEW" | "REJECT"
/** Card side (schema 2.1, two-sided cards). Absent everywhere on 2.0 servers = front only. */
export type Side = "front" | "back"
export const SIDES: Side[] = ["front", "back"]
export type ReviewStatus = "none" | "pending" | "accepted" | "rejected"

// ------------------------------------------------------------------ validation result (schema 2.0)
export interface CardInfo {
  family: string
  family_name: string
  country: string
  issuer: string
  family_confidence: number
  variant: string | null
  variant_name: string | null
  variant_confidence: number
}

export interface FieldResult {
  value: string | null
  confidence: number
  /** ocr_layout: OCR line(s) in the field box · ocr_roi: OCR of the box crop · ocr_label: text by the field's label */
  source: FieldSource
  valid_format: boolean
  valid_until?: string | null
  side?: Side // 2.1: side the field is printed on
  /** where the value was read, [x0, y0, x1, y1] fractions of the reference image (field-layout servers) */
  box?: number[] | null
  /** boxes used: the matched reference image's own, or the card definition's roi */
  layout?: "reference" | "card" | null
}

export type FieldSource = "ocr_layout" | "ocr_roi" | "ocr_label" | "ocr_fulltext" | "vlm" | "ai" | "none" // ai: OCR + AI

export interface RuleResult {
  rule: string
  field: string
  critical: boolean
  result: "pass" | "fail" | "skip"
  detail?: string | null
}

export interface Candidate {
  id: string
  score: number
  signals: Record<string, number>
  photo?: number // 2.1: photo that gave the best score (two-photo requests)
}

export interface QualityInfo {
  width: number
  height: number
  blur: number
  brightness: number
  glare_ratio: number
  passed: boolean
  issues: string[]
  card_detected?: boolean | null
  /** colour | edges (outline found, straightened), frame (already cropped to the card), none, off */
  detector?: string | null
  /** straightening on for this photo (setting normalise.straighten or the request's straighten=) */
  straighten?: boolean | null
  rotation?: number | null
  aligned_to_reference?: boolean | null
}

/** 2.1: one entry per uploaded photo (also for one-photo requests). */
export interface PhotoInfo {
  photo: number // 0-based upload position (order: front, back, image, images)
  upload: "image" | "front" | "back" | "images"
  declared: Side | null
  side: Side | null // side the photo was used as; null = not used
  status: "used" | "not_used" | "retake" | "invalid"
  side_corrected: boolean
  quality: QualityInfo | null
  reference_id: string | null
  inliers: number | null
  fields: string[]
}

export interface ValidationResult {
  schema_version: string
  request_id: string
  run_id?: string | null
  status: Decision
  reasons: string[]
  card?: CardInfo | null
  fields: Record<string, FieldResult>
  validation: RuleResult[]
  quality?: QualityInfo | null
  candidates: Record<string, Candidate[]>
  model_versions: Record<string, string>
  timings_ms: Record<string, number>
  processing_ms: number
  photos?: PhotoInfo[] // 2.1
  missing_sides?: Side[] // 2.1: required sides without a usable photo
  ai?: AiInfo | null // 2.2: null / absent while AI classification is off
  ai_fields?: AiFieldsInfo | null // null / absent while OCR + AI is off
  message?: string | null // REJECT: one text from all the reasons
  message_lang?: string | null // the language of `message`
  messages?: Record<string, string> | null // REJECT: the message in every language available
  message_source?: "ai" | "reasons" | null
  custom_rules?: CustomRulesInfo | null // checked after the pipeline (docs/CUSTOM_RULES.md); null = none applied
}

// ------------------------------------------------------------------ AI classification + API keys (server 2.2)
export type AiMode = "tie_break" | "signal"
export type AiProvider = "openai" | "ollama"

export interface AiInfo {
  mode: AiMode
  model: string
  called: boolean
  calls: number
  status?: "ok" | "no_match" | "low_confidence" | "error" | "circuit_open" | null
  family?: string | null
  variant?: string | null
  confidence: number
  changed: ("family" | "variant")[]
  ms: number
  error?: string | null
}

/** OCR + AI card type: asked only when classification could not recognise the card. */
export interface AiCardTypeInfo {
  called: boolean
  status: "ok" | "no_match" | "low_confidence" | "no_text" | "error" | "circuit_open" | string
  family: string | null
  confidence: number
  ms: number
  error?: string | null
}

/** What OCR + AI did for one request (null / absent while it is off). */
export interface AiFieldsInfo {
  model: string
  called: boolean
  status: "no_card" | "not_needed" | "no_text" | "ok" | "error" | "circuit_open" | string
  asked: string[] // fields the marked field box could not read
  filled: string[]
  replaced: string[]
  confirmed: string[]
  rejected: Record<string, string>
  ms: number
  error?: string | null
  card_type?: AiCardTypeInfo | null
}

/** Request settings shared by both sections (null = not sent / the connection's model / recommended text). */
interface AiRequestCommon {
  model: string | null
  temperature: number
  top_p: number
  top_k: number | null
  seed: number | null
  json_mode: boolean
  timeout_s: number
}
export interface OcrAiRequest extends AiRequestCommon {
  max_tokens_fields: number
  max_tokens_card_type: number
  instructions_fields: string | null
  instructions_card_type: string | null
}
export interface MessageRequest extends AiRequestCommon {
  max_tokens: number
  instructions: string | null
  languages: string[] // the first is the main language
  tone: "formal" | "friendly"
  max_chars: number
  next_step: boolean
}
export interface AiLanguage {
  code: string
  name: string
  native: string
  rtl: boolean
  builtin: boolean // a built-in text exists (works without AI)
}

/** One Try it request: what was sent (never the key) and what came back. */
export interface AiTryBase {
  request?: { url: string; body: Record<string, unknown> } | null
  raw?: string | null
  ms?: number
  error?: string | null
}
export interface AiTryFields extends AiTryBase {
  status: string
  fields: { name: string; value: unknown; confidence: unknown; used: boolean; result: string | null; why: string | null }[]
}
export interface AiTryCardType extends AiTryBase {
  status: string
  family: string | null
  confidence: number
  used: boolean
  answered: unknown
  why: string | null
}
export interface AiTryMessage extends AiTryBase {
  status?: "REJECT" | "REVIEW" | "ACCEPT"
  message: string
  message_lang: string
  messages: Record<string, string>
  message_source: "ai" | "reasons"
  ai: { called: boolean; status: string; used: string[]; rejected: Record<string, string>; ms?: number; error?: string | null }
  from_reasons: Record<string, string>
}

export interface AiConfig {
  enabled: boolean
  provider: AiProvider
  endpoint: string
  model: string
  mode: AiMode
  weight: number
  min_confidence: number
  min_evidence: number
  max_candidates: number
  review_ai_decisions: boolean
  send_ocr_text: boolean
  timeout_s: number
  // OCR + AI (same connection, own switch)
  fields_enabled: boolean
  fields_min_confidence: number
  fields_require_in_text: boolean
  fields_review: boolean
  fields_card_type: boolean
  // REJECT message written by the model
  message_enabled: boolean
  ocr_ai_request?: OcrAiRequest // older servers: absent
  message_request?: MessageRequest
  api_key_set: boolean
  api_key_hint: string | null
  ready: boolean
  fields_ready: boolean
  message_ready: boolean
}

/** PATCH body: any subset; api_key "" clears the key, leaving it out keeps it. */
export type AiConfigPatch = Partial<Omit<AiConfig, "api_key_set" | "api_key_hint" | "ready" | "fields_ready" | "message_ready" | "ocr_ai_request" | "message_request">> & {
  api_key?: string
  ocr_ai_request?: Partial<OcrAiRequest> | null
  message_request?: Partial<MessageRequest> | null
}

export interface AiConfigView {
  config: AiConfig
  active: boolean
  fields_active?: boolean // OCR + AI is working on this server (older servers: absent)
  message_active?: boolean // AI result messages are working on this server
  recommended?: { ocr_ai_request: OcrAiRequest; message_request: MessageRequest }
  recommended_instructions?: { fields: string; card_type: string; message: string }
  fixed_prompt?: { fields: string; card_type: string; message: string }
  languages?: AiLanguage[]
  circuit_open: boolean
  updated_at: string | null
  allow_public_endpoints: boolean
  modes: Record<AiMode, string>
}

export interface AiTestResult {
  ok: boolean
  detail: string
  latency_ms: number
  url: string
  model: string
}

export interface ApiKeyInfo {
  id: string
  name: string
  prefix: string
  created_at: string
  created_by?: string
}

export interface AccessView {
  require_api_key: boolean
  keys: ApiKeyInfo[]
  header: string
  applies_to: string[]
}

export interface ApiKeyCreated extends ApiKeyInfo {
  key: string
  note: string
}

// ------------------------------------------------------------------ stream
export type StepId = "ingest" | "quality" | "normalise" | "ocr" | "embed" | "search" | "family" | "variant" | "fields" | "rules" | "decision"
export type StepStatus = "pending" | "running" | "pass" | "warn" | "fail" | "skip"

export interface StepState {
  id: StepId
  status: StepStatus
  summary: string
  ms: number
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  detail: any
}

export interface PipelineStep {
  id: StepId
  title: string
  stage: string
}

export interface StreamPhoto {
  photo: number
  label: string // declared side or "photo 1"; becomes the detected side once known
  side: Side | null
  normalisedUrl: string | null
}

export interface StreamSnapshot {
  steps: StepState[]
  normalisedUrl?: string
  result?: ValidationResult
  photos?: StreamPhoto[] // 2.1
}

// ------------------------------------------------------------------ cards
export type NormaliseKind = "digits" | "upper" | "alnum" | "date_mm_yy" | "date_dd_mm_yyyy" | "emirates_id" | "none"
export type RuleKind = "regex" | "not_expired" | "emirates_id_format" | "luhn" | "prefix_matches_variant" | "length" | "lookup" | "date_order"

export interface VariantDef {
  id: string
  name: string
  body_color_rgb: [number, number, number]
  keywords: string[]
  number_prefix?: string | null
}

export interface FieldSpec {
  name: string
  roi: [number, number, number, number]
  regex: string
  required: boolean
  normalise: NormaliseKind
  anchor?: string | null
  script: "latin" | "arabic"
  side?: Side // 2.1: default front; the roi is on a reference image of this side
}

export interface RuleSpec {
  type: RuleKind
  field: string
  critical: boolean
  params: Record<string, unknown>
}

export interface CardFamily {
  id: string
  country: string
  issuer: string
  name: string
  keywords: string[]
  negative_keywords: string[]
  variants: VariantDef[]
  fields: FieldSpec[]
  rules: RuleSpec[]
  schema_version: number
  sides?: SideDef[] // 2.1: default [{id: front}]
}

export interface SideDef {
  id: Side
  required?: boolean | null // default: required when a required field is on it, or it is the only side
}

export interface VariantRefCount {
  id: string
  name: string
  reference_images: number
  reference_images_by_side?: Partial<Record<Side, number>> // 2.1
}

export interface CardListItem {
  family: string
  name: string
  country: string
  issuer: string
  source: "api" | "registry" | null
  updated_at: string | null
  variants: VariantRefCount[]
  sides?: Side[] // 2.1
}

export interface CardList {
  registry_version: string
  families: number
  reference_images: number
  items: CardListItem[]
}

export interface CardView {
  family: string
  name: string
  country: string
  issuer: string
  source: "api" | "registry" | null
  created_at: string | null
  updated_at: string | null
  definition: CardFamily
  variants: VariantRefCount[]
  variants_without_references: string[]
  sides?: { id: Side; required: boolean; fields: string[] }[] // 2.1 (effective)
  missing_references?: { variant: string; side: Side }[] // 2.1
}

export interface PutCardResult extends CardView {
  created: boolean
  changed?: boolean
  references_deleted?: number
  keypoints_refreshed?: number
  registry_version: string
}

export interface ReferenceInfo {
  ref_id: string
  filename: string
  sha256: string
  source: string
  added_at: string
  side?: Side // 2.1 (absent = front)
  /** field-layout servers: "reference" when this image has its own field boxes */
  layout?: "reference" | "card"
  layout_fields?: string[]
}

// ------------------------------------------------------------------ field boxes per reference image
export type Box = [number, number, number, number]

export interface ReferenceLayout {
  fields: Record<string, Box>
  source: "manual" | "detected"
  updated_at?: string
  updated_by?: string
}

export interface ReferenceLayoutView {
  family: string
  ref_id: string
  variant?: string
  side: Side
  layout: ReferenceLayout | null
  /** the box every field of this side uses with this reference */
  effective: Record<string, { box: Box; from: "reference" | "card" }>
  unknown_fields: string[]
  registry_version?: string
}

export interface LayoutSuggestion {
  found: boolean
  box: Box
  text: string | null
  confidence: number
  method: "pattern" | "label" | "card"
}

export interface LayoutDetectResult {
  family: string
  ref_id: string
  side: Side
  suggested: Record<string, LayoutSuggestion>
  found: number
  fields: number
  saved: boolean
  layout?: ReferenceLayout
  lines: { text: string; box: Box; conf: number }[]
}

export interface ReferenceList {
  family: string
  sides?: Side[] // 2.1
  variants: { id: string; name: string; references: ReferenceInfo[] }[]
}

export interface UploadRefResult {
  family: string
  variant: string
  created: number
  results: { filename: string; status: "created" | "exists" | "rejected"; ref_id?: string; error?: string; side?: Side }[]
  reference_images_in_variant: number
  side?: Side // 2.1
  reference_images_in_side?: number // 2.1
  registry_version: string
}

// ------------------------------------------------------------------ registry
export interface RegistrySummary {
  version: string
  families: number
  variants: number
  reference_images: number
  items: { family: string; country: string; name: string; variants: VariantRefCount[]; sides?: Side[] }[]
}

/** POST /v1/registry/sync — counters from store/sync.py plus the totals below. */
export interface SyncResult {
  changed: boolean
  skipped_api_owned: string[] | number
  registry_version: string
  families: number
  references_total: number
  embedder: string
  seconds: number
  [k: string]: unknown
}

// ------------------------------------------------------------------ runs
export interface RunSummary {
  run_id: string
  request_id: string | null
  created_at: number
  created_iso: string
  source: string
  status: Decision
  reasons: string[]
  family: string | null
  variant: string | null
  family_confidence: number | null
  variant_confidence: number | null
  processing_ms: number | null
  registry_version: string | null
  review_status: ReviewStatus
  has_image: boolean
  photos?: number // 2.1: number of uploaded photos
}

export interface Review {
  decision: "accept" | "reject"
  family: string | null
  variant: string | null
  fields: Record<string, string>
  note: string | null
  reviewer: string | null
  reviewed_at: number
  enrolled: { ref_id: string; status: string } | null
  enrolled_photos?: { photo: number; side: Side; ref_id: string; status: string }[] // 2.1
}

export interface RunImage {
  photo: number
  side: Side | null
  upload: string
  path: string
}

export interface RunDetail extends RunSummary {
  result: ValidationResult
  review: Review | null
  images?: RunImage[] // 2.1 (absent on runs stored before two-sided support: one photo)
}

export interface Page<T> {
  items: T[]
  next_before: number | null
}

export interface ReviewQueue extends Page<RunSummary> {
  pending: number
}

export interface ReviewIn {
  decision: "accept" | "reject"
  family?: string | null
  variant?: string | null
  fields?: Record<string, string>
  note?: string | null
  reviewer?: string | null
  enroll?: boolean
  photo_sides?: Record<string, Side> // 2.1: side of each photo by position, for enrolment
}

export interface Stats {
  since: string | null
  until: string | null
  runs: number
  by_status: Record<Decision, number>
  auto_accept_rate: number | null
  review_rate: number | null
  review_queue: { pending: number; accepted: number; rejected: number }
  review_agreement: number | null
  latency_ms: { p50: number | null; p95: number | null; max: number | null }
  top_reasons: { reason: string; count: number }[]
  by_family: ({ family: string; total: number } & Record<Decision, number>)[]
  per_day: ({ date: string; total: number } & Record<Decision, number>)[]
  truncated: boolean
}

// ------------------------------------------------------------------ settings
export type SettingsSection = "scoring" | "quality" | "retrieval" | "embedder"
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SettingsValues = Record<string, Record<string, any>>

export interface SettingsView {
  effective: SettingsValues
  defaults: SettingsValues
  overrides: SettingsValues
  tunable: Record<string, string[]>
  fixed: SettingsValues
}

// ------------------------------------------------------------------ evaluation
export interface EvaluationSet {
  kind: "set"
  set_id: string
  name: string
  manifest: string
  origin: "upload" | "reviewed_runs"
  cases: number
  created_at: number
  created_iso: string
  expected: Record<Decision, number>
  families: string[]
  runs_skipped?: number
}

export interface EvaluationSummary {
  cases: number
  status_agreement: number
  automation_rate: number
  accept_precision: number | null
  wrong_accepts: number
  field_accuracy: Record<string, number>
  latency_ms: { p50: number; p95: number; max: number }
  gate: { min_accept_precision: number; min_status_agreement: number; passed: boolean }
}

export interface EvaluationRow {
  file: string
  files?: Partial<Record<Side, string>> | string[] // 2.1: two-photo cases
  expected: Decision
  got: Decision
  expected_family: string | null
  expected_variant: string | null
  family: string | null
  variant: string | null
  id_correct: boolean | null
  reasons: string[]
  ms: number
  timings: Record<string, number>
  field_errors?: Record<string, { expected: string; got: string | null }>
}

export interface EvaluationReport extends EvaluationSummary {
  family_confusion: Record<string, Record<string, number>>
  identification_errors: Record<string, Record<string, number>>
  registry_version: string
  embedder: string
  rows?: EvaluationRow[]
}

export interface Evaluation {
  kind: "evaluation"
  evaluation_id: string
  set_id: string
  status: "queued" | "running" | "done" | "failed"
  settings_overrides: SettingsValues
  today: string | null
  created_at: number
  created_iso: string
  progress: { done: number; total: number | null }
  summary: EvaluationSummary | null
  error: string | null
  registry_version?: string
  embedder?: string
  report?: EvaluationReport | null
}

// ------------------------------------------------------------------ health
export interface Ready {
  status: "ready"
  version: string
  registry: string
  families: number
  references: number
  embedder: string
  ocr: string
  vlm: boolean
  runs_recorded: boolean
  settings_overrides: boolean
}

// ------------------------------------------------------------------ custom rules (after the pipeline)
export type CustomRuleTarget =
  | "programme" | "variant" | "country" | "issuer" | "field" | "fields" | "family_confidence" | "variant_confidence"
export type CustomRuleOperator =
  | "equals" | "one_of" | "starts_with" | "contains" | "matches" | "on_or_after" | "on_or_before" | "at_least" | "at_most" | "is_read"
export type ParameterType = "text" | "number" | "date" | "list" | "json"

export interface CustomRuleCheck {
  rule: string
  name: string
  scope: string // "all" = shared rule, otherwise the programme id
  target?: CustomRuleTarget | null
  operator?: CustomRuleOperator | null
  passed: boolean
  expected?: unknown
  actual?: unknown
  detail?: string | null
  outcome?: "REJECT" | "REVIEW" | null
  reason?: string | null
  message?: string | null
}

/** The request parameters the caller sent, by parameter name (parsed by type). */
export type Expectations = Record<string, unknown>

export interface CustomRulesInfo {
  status: "pass" | "fail"
  changed: boolean // final status differs from the pipeline's
  programme?: string | null // whose rules ran with the shared ones; null = shared only (no card)
  programme_rules?: boolean // that programme's own rules ran
  pipeline: { status: Decision; reasons: string[] }
  expected: Expectations
  results: CustomRuleCheck[]
  version?: string | null
}

export interface RequestParameter {
  name: string
  label: string
  type: ParameterType
  required: boolean
  description: string
  example: string
}

export interface CustomRule {
  id: string
  name: string
  enabled: boolean
  scope: string // "all" or a programme id
  target: CustomRuleTarget
  field?: string | null
  operator: CustomRuleOperator
  compare: "parameter" | "value"
  parameter?: string | null
  value?: string | null
  if_missing: "skip" | "fail"
  if_unavailable: "fail" | "skip"
  outcome: "REJECT" | "REVIEW"
  reason: string
  message: string
}

export interface ProgrammeSettings {
  enabled: boolean // the programme's own rules
  shared_off: string[] // shared rules switched off for this programme
}

export interface CustomRulesConfig {
  enabled: boolean
  parameters: RequestParameter[]
  rules: CustomRule[]
  programmes: Record<string, ProgrammeSettings>
}

export interface CustomRulesProgramme {
  family: string
  name: string
  enabled: boolean
  shared_off: string[]
  own_rules: number
  own_rules_on: number
  shared_rules: number
  shared_rules_on: number
  fields: string[]
}

export interface CustomRulesView {
  config: CustomRulesConfig
  updated_at: string | null
  programmes: CustomRulesProgramme[]
  parameter_usage: Record<string, { rule: string; name: string; scope: string; enabled: boolean }[]>
  unknown_scopes: string[]
  options: {
    targets: Record<CustomRuleTarget, string>
    operators: Record<CustomRuleTarget, CustomRuleOperator[]>
    operator_labels: Record<CustomRuleOperator, string>
    parameter_types: ParameterType[]
    reserved_params: string[]
  }
  rules_switched_off?: string[]
  copied?: string[]
  unknown_fields?: string[]
}

export interface CustomRulesTest {
  status: Decision
  reasons: string[]
  pipeline: { status: Decision; reasons: string[] }
  custom_rules: CustomRulesInfo | null
  applied: boolean
  programme: string | null
}

// ---------------------------------------------------------------- backups of the Qdrant collections
export interface QdrantCollection {
  name: string
  /** one of this agent's collections (<prefix>_*) */
  agent: boolean
  points?: number
  vectors?: "dense" | "named" | "none"
  vector_size?: number | null
  payload_indexes?: string[]
  error?: string
}
export interface QdrantInfo {
  mode: "server" | "in-process" | "embedded"
  url: string
  api_key_set?: boolean
  prefix: string
  connected: boolean
  error?: string
  collections: QdrantCollection[]
}
export interface BackupCollection { name: string; points: number; vector_size: number | null }
export interface Backup {
  id: string
  created_at: string
  note: string
  origin: "manual" | "upload" | "safety"
  collections: BackupCollection[]
  points: number
  bytes: number
  filename: string
  ms?: number
  source_id?: string | null
  source_created_at?: string | null
}
export interface BackupList {
  items: Backup[]
  count: number
  store_dir: string
  writable?: boolean
  problem?: string | null
  /** false: nothing is kept on the server (download and restore from a file only); missing on older servers = true */
  keep_on_server?: boolean
}
export interface RestoreResult {
  restored: { name: string; target: string; points: number }[]
  safety_backup: Backup | null
  /** the registry version after the reload, an error text, or null (no agent collection restored) */
  reloaded: string | null
  /** restore from a file: what the file held */
  file?: { source_id?: string | null; created_at?: string | null; origin?: string | null; collections: BackupCollection[] }
}

// ---------------------------------------------------------------- result webhook
export type WebhookStatus = "ACCEPT" | "REVIEW" | "REJECT"
export interface WebhookConfig {
  enabled: boolean
  url: string
  auth_header: string
  auth_prefix: string
  api_key_set: boolean
  /** "…1234", "set" or null */
  api_key_hint: string | null
  timeout_s: number
  retries: number
  statuses: WebhookStatus[]
}
export interface WebhookView { config: WebhookConfig; updated_at: string | null; queued: number; allow_insecure_public: boolean }
export type WebhookPatch = Partial<Omit<WebhookConfig, "api_key_set" | "api_key_hint">> & { api_key?: string }
export interface WebhookTestResult {
  ok: boolean
  http_status: number | null
  ms: number
  response: string | null
  error: string | null
  request: { method: string; url: string; headers: Record<string, string> }
  payload: Record<string, unknown>
}
export interface WebhookDelivery {
  id: string
  created_at: string
  source: "api" | "stream" | "resend"
  request_id: string | null
  run_id: string | null
  status: string
  url: string
  state: "queued" | "retrying" | "delivered" | "failed"
  attempts: number
  http_status: number | null
  ms: number | null
  error: string | null
  response: string | null
  bytes: number
  resend_of: string | null
  last_attempt_at?: string
}

// ---------------------------------------------------------------- live requests
export type LiveState = "running" | "done" | "failed" | "interrupted"
export interface LiveItem {
  id: string
  request_id: string | null
  /** api = POST /v1/cards/validate, stream = /validate/stream (the console) */
  source: "api" | "stream"
  client: string | null
  started_at: string
  updated_at: string | null
  state: LiveState
  current: string | null
  current_summary: string | null
  done_steps: number
  photos: number
  labels: string[]
  status: ValidationResult["status"] | null
  run_id: string | null
  family: string | null
  elapsed_ms: number
  error: string | null
  worker: string
}
export interface LiveDetail extends LiveItem { snapshot: StreamSnapshot }

