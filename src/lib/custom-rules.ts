// Wording for custom rules (console only; the server decides). Mirrors custom_rules/config.py.
import type { CustomRule, CustomRuleOperator, CustomRuleTarget, ParameterType, RequestParameter } from "@/api/types"

export const OPERATOR_LABEL: Record<CustomRuleOperator, string> = {
  equals: "equals", one_of: "one of", starts_with: "starts with", contains: "contains", matches: "matches pattern",
  on_or_after: "on/after", on_or_before: "on/before", at_least: "at least", at_most: "at most", is_read: "is read",
}

export const TARGET_LABEL: Record<CustomRuleTarget, string> = {
  programme: "Programme", variant: "Variant", country: "Country", issuer: "Issuer", field: "Field",
  fields: "each named field", family_confidence: "Programme confidence", variant_confidence: "Variant confidence",
}

const DEFAULT_REASON: Record<Exclude<CustomRuleTarget, "field">, string> = {
  programme: "INVALID_CARD_TYPE", variant: "INVALID_VARIANT", fields: "INVALID_FIELD_VALUE", country: "INVALID_COUNTRY",
  issuer: "INVALID_ISSUER", family_confidence: "LOW_CONFIDENCE", variant_confidence: "LOW_CONFIDENCE",
}

export function defaultReason(target: CustomRuleTarget, field: string | null | undefined, op: CustomRuleOperator): string {
  if (target !== "field") return DEFAULT_REASON[target]
  if (op === "is_read") return "FIELD_MISSING"
  if (op === "on_or_after" || op === "on_or_before") return "INVALID_DATE"
  return field && /^[A-Za-z0-9_]+$/.test(field) ? `INVALID_${field.toUpperCase()}`.slice(0, 60) : "INVALID_FIELD_VALUE"
}

/** What the card value is called in a table cell. */
export const cardValue = (r: Pick<CustomRule, "target" | "field">) => (r.target === "field" ? r.field ?? "field" : TARGET_LABEL[r.target])

/** "today+30" -> "today + 30 days". */
export function valueText(r: Pick<CustomRule, "operator" | "value">): string {
  const v = r.value ?? ""
  if (r.operator === "on_or_after" || r.operator === "on_or_before") {
    const m = /^today([+-])(\d+)$/.exec(v)
    if (m) return `today ${m[1]} ${m[2]} day${m[2] === "1" ? "" : "s"}`
  }
  return v
}

/** What the rule compares with: "{member_name}", a fixed value, or nothing (is read). */
export function compareText(r: CustomRule): string {
  if (r.operator === "is_read") return ""
  return r.compare === "parameter" ? `{${r.parameter ?? "?"}}` : valueText(r)
}

/** A short note under the rule name. */
export function ruleNote(r: CustomRule): string {
  if (!r.enabled) return "off"
  if (r.operator === "is_read") return ""
  if (r.compare === "parameter") return r.if_missing === "fail" ? "if not sent: rule fails" : ""
  return r.operator === "one_of" ? "fixed values" : "fixed value"
}

/** The rule as a sentence ("Reads as: …"). */
export function readsAs(r: CustomRule, scopeName: string, reason: string): string {
  const where = r.scope === "all" ? "on every card" : `on ${scopeName} cards`
  const what = r.target === "fields" ? "each field named in" : r.target === "field" ? `the card's ${r.field || "field"}` : `the card's ${TARGET_LABEL[r.target].toLowerCase()}`
  const verb: Record<CustomRuleOperator, string> = {
    equals: "must equal", one_of: "must be one of", starts_with: "must start with", contains: "must contain",
    matches: "must match the pattern", on_or_after: "must be on or after", on_or_before: "must be on or before",
    at_least: "must be at least", at_most: "must be at most", is_read: "must be read",
  }
  let s = r.target === "fields"
    ? `${where}, each field named in the request's ${r.parameter ?? "?"} must have that value`
    : `${where}, ${what} ${verb[r.operator]}`
  if (r.target !== "fields" && r.operator !== "is_read") {
    s += r.compare === "parameter" ? ` the request's ${r.parameter ?? "?"}` : ` ${valueText(r) || "…"}`
  }
  const notes: string[] = []
  if (["equals", "one_of", "starts_with", "contains"].includes(r.operator) || r.target === "fields") notes.push("case, spaces and dashes ignored")
  if (r.compare === "parameter" && r.operator !== "is_read") notes.push(r.if_missing === "fail" ? "not sent counts as not matching" : "skipped when not sent")
  notes.push(r.if_unavailable === "fail" ? "fails when the card is not recognised or the value was not read" : "skipped when the card is not recognised or the value was not read")
  return `${s} (${notes.join("; ")}). Otherwise the result is ${r.outcome} · ${reason}.`
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)

export function newRule(scope: string, parameter?: string): CustomRule {
  return {
    id: "", name: "", enabled: true, scope, target: "field", field: "", operator: "equals",
    compare: "parameter", parameter: parameter ?? null, value: "",
    if_missing: "skip", if_unavailable: "fail", outcome: "REJECT", reason: "", message: "",
  }
}

/** Only the settings the rule uses are sent. */
export function cleanRule(r: CustomRule): CustomRule {
  const isRead = r.operator === "is_read"
  const compare = r.target === "fields" ? "parameter" : r.operator === "matches" ? "value" : r.compare
  return {
    ...r,
    id: r.id || slug(r.name) || `rule-${Date.now().toString(36)}`,
    field: r.target === "field" ? r.field || null : null,
    compare,
    parameter: !isRead && compare === "parameter" ? r.parameter || null : null,
    value: !isRead && compare === "value" ? r.value ?? "" : null,
    reason: r.reason.trim(),
  }
}

// ------------------------------------------------------------------ request parameters
export const PARAM_TYPE_LABEL: Record<ParameterType, string> = {
  text: "Text", number: "Number", date: "Date", list: "List (comma separated)", json: "JSON object",
}

export function emptyParameter(): RequestParameter {
  return { name: "", label: "", type: "text", required: false, description: "", example: "" }
}


/** The defaults, used when the parameter list cannot be read (not an admin). */
export const DEFAULT_PARAMETERS: RequestParameter[] = [
  { name: "expected_card_type", label: "Expected card type", type: "text", required: false, description: "", example: "ae.fazaa" },
  { name: "expected_variant", label: "Expected variant", type: "text", required: false, description: "", example: "gold" },
  { name: "expected_fields", label: "Expected field values", type: "json", required: false, description: "", example: '{"card_number":"2210457783"}' },
]

/** What a parameter is compared with by the rules that use it: a programme, a variant, or anything else. */
export function parameterRole(name: string, rules: CustomRule[] | undefined): "programme" | "variant" | null {
  const using = (rules ?? []).filter((r) => r.compare === "parameter" && r.parameter === name && r.operator !== "is_read")
  if (using.some((r) => r.target === "programme")) return "programme"
  if (using.some((r) => r.target === "variant")) return "variant"
  if (!rules) return name === "expected_card_type" ? "programme" : name === "expected_variant" ? "variant" : null
  return null
}

/** Which programmes' rules use a parameter: "" = none, "all" = a shared rule. */
export function parameterUsers(name: string, rules: CustomRule[] | undefined, label: (id: string) => string): string {
  const scopes = [...new Set((rules ?? []).filter((r) => r.parameter === name && r.enabled).map((r) => r.scope))]
  if (!scopes.length) return ""
  return scopes.includes("all") ? "" : scopes.map(label).join(", ")
}

/** A problem with the values, before sending (the server checks again). */
export function parameterProblem(params: RequestParameter[], values: Record<string, string>): string | null {
  for (const p of params) {
    const v = (values[p.name] ?? "").trim()
    if (!v) {
      if (p.required) return `${p.label || p.name}: required`
      continue
    }
    if (p.type === "number" && !Number.isFinite(Number(v))) return `${p.label || p.name}: a number`
    if (p.type === "json") {
      try {
        const o = JSON.parse(v)
        if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error()
      } catch {
        return `${p.label || p.name}: a JSON object, e.g. {"card_number": "2210457783"}`
      }
    }
  }
  return null
}

export function filledCount(values: Record<string, string>) {
  return Object.values(values).filter((v) => v.trim()).length
}

