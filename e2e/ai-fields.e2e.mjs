// End-to-end test for OCR + AI and result messages (API feature/ai-field-layout, /v1/ai/config).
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

await step("OCR + AI request settings: change, see what changed, save", async () => {
  await go("/ai")
  await page.getByTestId("ocr-request-settings").getByText("Request settings").click()
  await page.locator("#ocr-temperature").waitFor()
  const fixed = await page.getByTestId("ocr-ins-fields-fixed").innerText()
  if (!fixed.includes("ALWAYS ADDED BY THE SERVER") || !fixed.includes("Reply ONLY with JSON")) throw new Error(fixed)
  await page.locator("#ocr-temperature").fill("0.2")
  await page.locator("#ocr-seed").fill("42")
  await page.locator("#ocr-model").fill("fake-text-model-small")
  await page.getByTestId("ocr-changed").waitFor()
  if (!(await page.getByTestId("ocr-changed").innerText()).includes("3 changed from recommended")) throw new Error("changed count")
  await shot("05-ocr-request-settings", false)
  await page.getByTestId("ai-fields-card").getByRole("button", { name: /^Save$/ }).click()
  await waitText("OCR + AI saved")
  const r = (await api("GET", "/ai/config")).body.config.ocr_ai_request
  if (r.temperature !== 0.2 || r.seed !== 42 || r.model !== "fake-text-model-small" || r.max_tokens_fields !== 600) throw new Error(JSON.stringify(r))
})

await step("Try it: OCR + AI reads fields and names the card type from pasted OCR text", async () => {
  await go("/ai")
  await page.getByTestId("ai-fields-card").getByRole("button", { name: /Try it/ }).click()
  await page.getByTestId("try-ocr-dialog").waitFor()
  await page.locator("#try-ocr-text").fill("[front side]\nFATIMA SAEED\n1876543210\nALPHA CLUB\nEXP 05/30")
  await page.getByTestId("try-ocr-dialog").getByRole("button", { name: /Send request/ }).click()
  await page.getByTestId("try-fields-result").waitFor()
  const t = await page.getByTestId("try-fields-result").innerText()
  if (!t.includes("would be used") || !t.includes("card_number")) throw new Error(t)
  await page.getByTestId("try-request").locator("summary").click()
  const req = await page.getByTestId("try-request").innerText()
  if (!req.includes('"temperature": 0.2') || !req.includes('"seed": 42') || !req.includes("fake-text-model-small") || !req.includes('"role": "system"')) throw new Error(req)
  await shot("06-try-ocr", false)
  await page.getByRole("tab", { name: "Card type" }).click()
  await page.getByTestId("try-ocr-dialog").getByRole("button", { name: /Send request/ }).click()
  await page.getByTestId("try-card-type-result").waitFor()
  const c = await page.getByTestId("try-card-type-result").innerText()
  if (!c.includes("would be used: ae.alpha")) throw new Error(c)
  await page.getByTestId("try-ocr-dialog").getByRole("button", { name: /^Close$/ }).last().click()
  await page.waitForFunction(() => !document.querySelector('[data-testid="try-ocr-dialog"]'))
  if ((await api("GET", "/runs?limit=50")).body.items.some((x) => x.source === "try")) throw new Error("a run was stored")
})

await step("recommended settings put the request back, after Save", async () => {
  await go("/ai")
  await page.getByTestId("ai-fields-card").getByRole("button", { name: /Recommended settings/ }).click()
  await waitText("Recommended request settings filled in")
  await page.getByTestId("ai-fields-card").getByRole("button", { name: /^Save$/ }).click()
  await waitText("OCR + AI saved")
  const v = (await api("GET", "/ai/config")).body
  if (JSON.stringify(v.config.ocr_ai_request) !== JSON.stringify(v.recommended.ocr_ai_request)) throw new Error("not recommended")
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
    // a REVIEW with a reason has a message too, worded for review
    const m = await page.getByTestId("result-message").innerText()
    if (!m.includes("The card needs a manual check: some card details need to be confirmed")) throw new Error(m)
    if (r.message_source !== "reasons" || !r.message?.startsWith("The card needs a manual check")) throw new Error(r.message)
    await page.getByTestId("result-message").evaluate((el) => el.scrollIntoView({ block: "center" }))
    await page.waitForTimeout(300)
    await shot("08-review-message", false)
    await page.getByTestId("ai-fields-note").scrollIntoViewIfNeeded()
    await shot("02-card-type-by-ai")
  } finally {
    await api("PATCH", "/settings", { scoring: { family_margin: null } })
  }
})

await step("message languages: add Arabic, make it the main language, built-in texts without AI", async () => {
  await go("/ai")
  await page.locator("#msg-add-lang").click()
  await page.getByRole("option", { name: /^Arabic/ }).click()
  await page.getByTestId("msg-lang-ar").waitFor()
  await page.getByLabel("Make Arabic the main language").click()
  await page.getByTestId("ai-message-card").getByRole("button", { name: /^Save$/ }).click()
  await waitText("Result message saved")
  const m = (await api("GET", "/ai/config")).body.config.message_request
  if (JSON.stringify(m.languages) !== '["ar","en"]') throw new Error(JSON.stringify(m.languages))
  await validateSample("blurry.jpg")
  await waitText("Card rejected")
  const text = page.getByTestId("result-message-text")
  if ((await text.getAttribute("dir")) !== "rtl" || !(await text.innerText()).startsWith("تعذّر قبول البطاقة")) throw new Error(await text.innerText())
  await page.getByTestId("result-message-tab-en").click()
  if (!(await text.innerText()).startsWith("The card could not be accepted") || (await text.getAttribute("dir")) !== "ltr") throw new Error("English tab")
  const r = await lastRun()
  if (r.message_lang !== "ar" || r.message_source !== "reasons" || Object.keys(r.messages).sort().join() !== "ar,en") throw new Error(JSON.stringify(r.messages))
})

await step("result message written by the AI, in every language; Try it for a reject and a review", async () => {
  await go("/ai")
  await page.locator("#msg-add-lang").click()
  await page.getByRole("option", { name: /^Urdu/ }).click()
  await page.getByTestId("ai-message-card").getByRole("button", { name: /^Save$/ }).click()
  await waitText("Result message saved")
  await page.locator("#ai-message-enabled").click()
  await waitText("AI result messages switched on")
  await shot("03-message-card", false)
  await page.getByTestId("ai-message-card").getByRole("button", { name: /Try it/ }).click()
  await page.getByTestId("try-message-dialog").getByRole("button", { name: /Send request/ }).click()
  await page.getByTestId("try-message-result").waitFor()
  const t = await page.getByTestId("try-message-result").innerText()
  if (!t.includes("3 of 3 languages would be used") || !t.includes("رسالة تجريبية") || !t.includes("آزمائشی")) throw new Error(t)
  if ((await page.getByTestId("try-msg-ur").locator("p").getAttribute("dir")) !== "rtl") throw new Error("urdu rtl")
  await shot("07-try-message", false)
  await page.getByTestId("try-status-REVIEW").click()                 // the same for a card sent to review
  await page.getByTestId("try-message-dialog").getByRole("button", { name: /Send request/ }).click()
  await page.getByTestId("try-message-result").waitFor()
  await page.getByTestId("try-message-dialog").getByTestId("try-request").locator("summary").click()
  const req = await page.getByTestId("try-message-dialog").getByTestId("try-request").innerText()
  if (!req.includes("Decision: REVIEW") || !req.includes("AMBIGUOUS_CARD_TYPE")) throw new Error(req)
  if (!(await page.getByTestId("try-msg-builtin").innerText()).includes("The card needs a manual check")) throw new Error("built-in review text")
  await page.getByTestId("try-message-dialog").getByRole("button", { name: /^Close$/ }).last().click()
  await validateSample("blurry.jpg")
  await waitText("Card rejected")
  const m = await page.getByTestId("result-message").innerText()
  if (!m.includes("(AI)") || !m.includes("رسالة تجريبية")) throw new Error(m)
  await page.getByTestId("result-message-tab-ur").click()
  if (!(await page.getByTestId("result-message-text").innerText()).includes("آزمائشی")) throw new Error("urdu tab")
  const r = await lastRun()
  if (r.message_source !== "ai" || r.message_lang !== "ar" || Object.keys(r.messages).length !== 3) throw new Error(JSON.stringify(r.messages))
  await shot("04-message", false)
})

await step("switched off: no AI call, no note, message from the reasons", async () => {
  await go("/ai")
  await page.locator("#ai-fields-enabled").click()
  await waitText("OCR + AI switched off")
  await page.locator("#ai-message-enabled").click()
  await waitText("AI result messages switched off")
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
