// End-to-end test for OCR + AI and rejection messages (API feature/ai-field-layout, /v1/ai/config).
//
//   CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=./samples AI_ENDPOINT=http://127.0.0.1:8099/v1 \
//   CHROME=/usr/bin/google-chrome node e2e/ai-fields.e2e.mjs
//
// AI_ENDPOINT = an OpenAI-compatible server the API can reach, inside the private network. For tests, a fake
// one that answers from the prompt (fields and card type from the OCR text, a fixed message), never a
// public AI service. SAMPLES = the folder written by scripts/seed_demo.py (alpha_blue_ok.jpg, blurry.jpg).
// Changes the AI settings and resets them at the end. Never run against production.
import { chromium } from "playwright-core"
import fs from "node:fs"
import path from "node:path"

const URL = process.env.CONSOLE_URL ?? "http://localhost:5173"
const TOKEN = process.env.ADMIN_TOKEN ?? ""
const SAMPLES = process.env.SAMPLES ?? "samples"
const SHOTS = process.env.SHOTS ?? "e2e/screenshots-ai-fields"
const AI_ENDPOINT = process.env.AI_ENDPOINT ?? "http://127.0.0.1:8099/v1"
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome"
fs.mkdirSync(SHOTS, { recursive: true })
const photo = (n) => path.join(SAMPLES, n)

const results = []
let page
const waitText = (t, timeout = 60000) => page.waitForFunction((s) => document.body.innerText.includes(s), t, { timeout })
const waitRe = (re, timeout = 90000) => page.waitForFunction((s) => new RegExp(s).test(document.body.innerText), re.source, { timeout })
const shot = (name, full = true) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: full })
const go = async (hash) => {
  await page.goto(`${URL}/#${hash}`)
  await page.waitForLoadState("networkidle").catch(() => {})
  await page.waitForTimeout(500)
}
async function step(name, fn) {
  const t0 = Date.now()
  try {
    await fn()
    results.push({ name, ok: true })
    console.log(`  ✓ ${name} (${Date.now() - t0} ms)`)
  } catch (e) {
    results.push({ name, ok: false, error: e.message })
    console.log(`  ✗ ${name}: ${e.message.split("\n")[0]}`)
    await shot(`FAILED-${name.replace(/\W+/g, "_")}`).catch(() => {})
  }
}
const api = (method, p, json) => page.evaluate(async ([m, u, b, t]) => {
  const r = await fetch(u, { method: m, headers: { "X-Admin-Token": t, ...(b ? { "Content-Type": "application/json" } : {}) }, body: b ? JSON.stringify(b) : undefined })
  return { status: r.status, body: await r.json().catch(() => null) }
}, [method, `/v1${p}`, json, TOKEN])
const validateSample = async (file = "alpha_blue_ok.jpg") => {
  await go("/validate")
  await page.getByLabel("Card photo photo").setInputFiles(photo(file))
  await page.getByRole("button", { name: /^Validate$/ }).click()
  await waitRe(/Card accepted automatically|A person must decide|Card rejected/)
  await page.waitForTimeout(400)
  await page.getByRole("tab", { name: "Result" }).click()
  await page.waitForTimeout(300)
}
const lastRun = () => page.evaluate(async (t) => {
  const runs = await (await fetch("/v1/runs?limit=1", { headers: { "X-Admin-Token": t } })).json()
  const run = await (await fetch(`/v1/runs/${runs.items[0].run_id}`, { headers: { "X-Admin-Token": t } })).json()
  return run.result
}, TOKEN)

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] })
page = await (await browser.newContext({ viewport: { width: 1480, height: 1000 } })).newPage()
const pageErrors = []
page.on("pageerror", (e) => pageErrors.push(e.message))
console.log(`OCR + AI e2e — ${URL}`)

await step("sign in and start from the default AI settings", async () => {
  await go("/ai")
  await page.getByRole("button", { name: /Sign in/ }).click()
  await page.getByLabel("Admin token").fill(TOKEN)
  await page.getByRole("button", { name: /Connect as admin/ }).click()
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
  const r = await api("DELETE", "/ai/config")
  if (r.status !== 200) throw new Error(`reset failed: ${r.status}`)
})

await step("both cards are off and cannot be switched on before the connection is set", async () => {
  await go("/ai")
  await page.getByTestId("ai-fields-card").waitFor()
  for (const id of ["ai-fields-card", "ai-message-card"]) {
    const card = await page.getByTestId(id).innerText()
    if (!card.includes("Off") || !card.includes("Not connected yet")) throw new Error(card)
  }
  if (!(await page.locator("#ai-fields-enabled").isDisabled()) || !(await page.locator("#ai-message-enabled").isDisabled()))
    throw new Error("switch enabled without a connection")
})

await step("a rejected card has a message built from the reasons", async () => {
  await validateSample("blurry.jpg")
  await waitText("Card rejected")
  await page.getByTestId("result-message").waitFor()
  const m = await page.getByTestId("result-message").innerText()
  if (!m.includes("The card could not be accepted") || m.includes("(AI)")) throw new Error(m)
  const r = await lastRun()
  if (r.message_source !== "reasons" || !r.message) throw new Error(JSON.stringify(r.message))
})

await step("set the connection (AI classification stays off) and switch OCR + AI on", async () => {
  await go("/ai")
  await page.locator("#ai-endpoint").fill(AI_ENDPOINT)
  await page.locator("#ai-model").fill("fake-text-model")
  await page.getByRole("button", { name: /Test connection/ }).click()
  await waitText("Connected — fake-text-model answered")
  await page.getByRole("button", { name: /^Save$/ }).first().click()
  await waitText("AI settings saved")
  await page.waitForFunction(() => !document.querySelector("#ai-fields-enabled")?.hasAttribute("disabled"))
  await waitText("Uses the connection above")
  await page.locator("#ai-fields-enabled").click()
  await waitText("OCR + AI switched on")
  const v = (await api("GET", "/ai/config")).body
  if (!v.config.fields_enabled || !v.fields_active || v.config.enabled || v.active || !v.config.fields_card_type) throw new Error(JSON.stringify(v))
  await shot("01-ocr-ai-on")
})

await step("options are saved and shown after reload", async () => {
  await page.locator("#ai-fields-min-confidence").fill("0.8")
  await page.locator("#ai-fields_review").click()
  await page.getByTestId("ai-fields-card").getByRole("button", { name: /^Save$/ }).click()
  await waitText("OCR + AI saved")
  const c = (await api("GET", "/ai/config")).body.config
  if (c.fields_min_confidence !== 0.8 || !c.fields_review || !c.fields_require_in_text || "fields_threshold" in c) throw new Error(JSON.stringify(c))
  await go("/ai")
  if ((await page.locator("#ai-fields-min-confidence").inputValue()) !== "0.8") throw new Error("not shown after reload")
  await page.locator("#ai-fields_review").click()
  await page.getByTestId("ai-fields-card").getByRole("button", { name: /^Save$/ }).click()
  await waitText("OCR + AI saved")
})

await step("Validate: the field boxes read every field, so no field is sent", async () => {
  await validateSample()
  await waitText("Card accepted automatically")
  await page.getByTestId("ai-fields-note").waitFor()
  const note = await page.getByTestId("ai-fields-note").innerText()
  if (!note.includes("not needed — the field boxes read every field")) throw new Error(note)
  const ai = (await lastRun()).ai_fields
  if (!ai || ai.called || ai.status !== "not_needed" || ai.card_type) throw new Error(JSON.stringify(ai))
})

await step("classification fails: the card type comes from OCR + AI and the card goes to review", async () => {
  const set = await api("PATCH", "/settings", { scoring: { family_margin: 0.99 } })   // no programme can win
  if (set.status !== 200) throw new Error(`settings: ${set.status}`)
  try {
    await validateSample()
    await waitText("A person must decide")
    await page.getByTestId("ai-card-type-note").waitFor()
    const note = await page.getByTestId("ai-card-type-note").innerText()
    if (!note.includes("ae.alpha") || !note.includes("sent to review")) throw new Error(note)
    const r = await lastRun()
    if (r.card?.family !== "ae.alpha" || r.status !== "REVIEW" || !r.reasons.includes("AI_CARD_TYPE")) throw new Error(JSON.stringify([r.card, r.reasons]))
    await page.getByTestId("ai-fields-note").scrollIntoViewIfNeeded()
    await shot("02-card-type-by-ai")
  } finally {
    await api("PATCH", "/settings", { scoring: { family_margin: null } })
  }
})

await step("rejection message written by the AI", async () => {
  await go("/ai")
  await page.locator("#ai-message-enabled").click()
  await waitText("AI rejection messages switched on")
  await shot("03-message-card", false)
  await validateSample("blurry.jpg")
  await waitText("Card rejected")
  const m = await page.getByTestId("result-message").innerText()
  if (!m.includes("(AI)") || !m.includes("Fake AI: your photo could not be used")) throw new Error(m)
  if ((await lastRun()).message_source !== "ai") throw new Error("source")
  await shot("04-message", false)
})

await step("switched off: no AI call, no note, message from the reasons", async () => {
  await go("/ai")
  await page.locator("#ai-fields-enabled").click()
  await waitText("OCR + AI switched off")
  await page.locator("#ai-message-enabled").click()
  await waitText("AI rejection messages switched off")
  await validateSample()
  if ((await lastRun()).ai_fields) throw new Error("ai_fields while off")
  if (await page.getByTestId("ai-fields-note").count()) throw new Error("note shown while off")
  await validateSample("blurry.jpg")
  if ((await lastRun()).message_source !== "reasons") throw new Error("message not from the reasons")
})

await step("reset the AI settings", async () => {
  await go("/ai")
  await page.getByRole("button", { name: /Reset to defaults/ }).click()
  await page.getByRole("button", { name: /^Reset$/ }).click()
  await waitText("AI settings reset")
  const c = (await api("GET", "/ai/config")).body.config
  if (c.fields_enabled || c.message_enabled || c.endpoint) throw new Error("not reset")
})

await step("no page errors", async () => {
  if (pageErrors.length) throw new Error(pageErrors.join(" | "))
})

await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${failed.length ? "✗" : "✓"} ${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
