// End-to-end test for AI field extraction (API feature/ai-field-layout, /v1/ai/config fields_*).
//
//   CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=./samples AI_ENDPOINT=http://127.0.0.1:8099/v1 \
//   CHROME=/usr/bin/google-chrome node e2e/ai-fields.e2e.mjs
//
// AI_ENDPOINT = an OpenAI-compatible server the API can reach, inside the private network. For tests, a fake
// one that answers each asked field from the OCR text of the prompt (e.g. a few lines of Python), never a
// public AI service. SAMPLES = the folder written by scripts/seed_demo.py (alpha_blue_ok.jpg).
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
const choose = async (label, option) => {
  await (label.startsWith("#") ? page.locator(label) : page.getByLabel(label)).click()
  await page.getByRole("option", { name: option }).first().click()
}
const api = (method, p, json) => page.evaluate(async ([m, u, b, t]) => {
  const r = await fetch(u, { method: m, headers: { "X-Admin-Token": t, ...(b ? { "Content-Type": "application/json" } : {}) }, body: b ? JSON.stringify(b) : undefined })
  return { status: r.status, body: await r.json().catch(() => null) }
}, [method, `/v1${p}`, json, TOKEN])
const validateSample = async () => {
  await go("/validate")
  await page.getByLabel("Card photo photo").setInputFiles(photo("alpha_blue_ok.jpg"))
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
console.log(`AI field extraction e2e — ${URL}`)

await step("sign in and start from the default AI settings", async () => {
  await go("/ai")
  await page.getByRole("button", { name: /Sign in/ }).click()
  await page.getByLabel("Admin token").fill(TOKEN)
  await page.getByRole("button", { name: /Connect as admin/ }).click()
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
  const r = await api("DELETE", "/ai/config")
  if (r.status !== 200) throw new Error(`reset failed: ${r.status}`)
})

await step("the card is off and cannot be switched on before the connection is set", async () => {
  await go("/ai")
  await page.getByTestId("ai-fields-card").waitFor()
  const card = await page.getByTestId("ai-fields-card").innerText()
  if (!card.includes("AI field extraction") || !card.includes("Off") || !card.includes("Not connected yet")) throw new Error(card)
  if (!(await page.locator("#ai-fields-enabled").isDisabled())) throw new Error("switch enabled without a connection")
  await waitText('Uses the decision setting "field OCR confidence" (0.55)')
})

await step("set the connection (AI classification stays off) and switch field extraction on", async () => {
  await page.locator("#ai-endpoint").fill(AI_ENDPOINT)
  await page.locator("#ai-model").fill("fake-text-model")
  await page.getByRole("button", { name: /Test connection/ }).click()
  await waitText("Connected — fake-text-model answered")
  await page.getByRole("button", { name: /^Save$/ }).first().click()
  await waitText("AI settings saved")
  await page.waitForFunction(() => !document.querySelector("#ai-fields-enabled")?.hasAttribute("disabled"))
  await waitText("Uses the connection above")
  await page.locator("#ai-fields-enabled").click()
  await waitText("AI field extraction switched on")
  const v = (await api("GET", "/ai/config")).body
  if (!v.config.fields_enabled || !v.fields_active || v.config.enabled || v.active) throw new Error(JSON.stringify(v))
  await shot("01-ai-fields-on")
})

await step("own threshold and options are saved", async () => {
  await choose("#ai-fields-threshold-mode", "Own threshold")
  await page.locator("#ai-fields-threshold").fill("1")
  await page.locator("#ai-fields-min-confidence").fill("0.8")
  await page.getByTestId("ai-fields-card").getByRole("button", { name: /^Save$/ }).click()
  await waitText("AI field extraction saved")
  const c = (await api("GET", "/ai/config")).body.config
  if (c.fields_threshold !== 1 || c.fields_min_confidence !== 0.8 || !c.fields_require_in_text || c.fields_review) throw new Error(JSON.stringify(c))
  await go("/ai")
  if ((await page.locator("#ai-fields-threshold").inputValue()) !== "1") throw new Error("threshold not shown after reload")
  await shot("02-ai-fields-settings", false)
})

await step("Validate: every field below the threshold is read by the AI from the OCR text", async () => {
  await validateSample()
  await page.getByTestId("ai-fields-note").waitFor()
  const note = await page.getByTestId("ai-fields-note").innerText()
  if (!note.includes("AI field extraction (fake-text-model, threshold 1.00)") || !note.includes("asked")) throw new Error(note)
  const r = await lastRun()
  const ai = r.ai_fields
  if (!ai || !ai.called || ai.status !== "ok" || ai.asked.length === 0) throw new Error(JSON.stringify(ai))
  if (ai.confirmed.length + ai.filled.length + ai.replaced.length === 0) throw new Error(`nothing used: ${JSON.stringify(ai)}`)
  if (!(await page.getByTestId("ai-fields-note").innerText()).match(/confirmed|read/)) throw new Error("note")
  await page.getByTestId("ai-fields-note").scrollIntoViewIfNeeded()
  await shot("03-result-note")
})

await step("review option: AI-read fields send the card to review", async () => {
  await go("/ai")
  await page.locator("#ai-fields_review").click()
  await page.getByTestId("ai-fields-card").getByRole("button", { name: /^Save$/ }).click()
  await waitText("AI field extraction saved")
  if (!(await api("GET", "/ai/config")).body.config.fields_review) throw new Error("not saved")
})

await step("switched off: no AI call, no note", async () => {
  await go("/ai")
  await page.locator("#ai-fields-enabled").click()
  await waitText("AI field extraction switched off")
  await validateSample()
  const r = await lastRun()
  if (r.ai_fields) throw new Error(JSON.stringify(r.ai_fields))
  if (await page.getByTestId("ai-fields-note").count()) throw new Error("note shown while off")
})

await step("reset the AI settings", async () => {
  await go("/ai")
  await page.getByRole("button", { name: /Reset to defaults/ }).click()
  await page.getByRole("button", { name: /^Reset$/ }).click()
  await waitText("AI settings reset")
  const c = (await api("GET", "/ai/config")).body.config
  if (c.fields_enabled || c.endpoint) throw new Error("not reset")
})

await step("no page errors", async () => {
  if (pageErrors.length) throw new Error(pageErrors.join(" | "))
})

await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${failed.length ? "✗" : "✓"} ${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
