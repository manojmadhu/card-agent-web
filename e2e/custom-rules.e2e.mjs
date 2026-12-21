// End-to-end test for custom rules (API feature/ai-field-layout, /v1/rules/custom).
//
//   CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=./samples CHROME=/usr/bin/google-chrome \
//   node e2e/custom-rules.e2e.mjs
//
// SAMPLES = the folder written by scripts/seed_demo.py (alpha_blue_ok.jpg; programmes ae.alpha and sa.beta).
// Changes the custom rules and puts them back to the defaults at the end. Never run against production.
import { chromium } from "playwright-core"
import fs from "node:fs"
import path from "node:path"

const URL = process.env.CONSOLE_URL ?? "http://localhost:5173"
const TOKEN = process.env.ADMIN_TOKEN ?? ""
const SAMPLES = process.env.SAMPLES ?? "samples"
const SHOTS = process.env.SHOTS ?? "e2e/screenshots-custom-rules"
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome"
fs.mkdirSync(SHOTS, { recursive: true })
const photo = (n) => path.join(SAMPLES, n)

const results = []
let page
const body = () => page.evaluate(() => document.body.innerText)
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
}, [method, `/v1/rules/custom${p}`, json, TOKEN])
const choose = async (label, option) => {
  await (label.startsWith("#") ? page.locator(label) : page.getByLabel(label)).click()
  await page.getByRole("option", { name: option }).first().click()
}
const validateWith = async (expectType) => {
  await go("/validate")
  await page.getByLabel("Card photo photo").setInputFiles(photo("alpha_blue_ok.jpg"))
  // the page keeps its state between runs (hash navigation): open the section only if closed, clear when none
  const toggle = page.getByTestId("expect-toggle")
  if ((await toggle.getAttribute("data-state")) !== "open") await toggle.click()
  if (expectType) await choose("expected card type", expectType)
  else if (await page.getByRole("button", { name: /^Clear$/ }).count()) await page.getByRole("button", { name: /^Clear$/ }).click()
  await page.getByRole("button", { name: /^Validate$/ }).click()
  await waitRe(/Card accepted automatically|A person must decide|Card rejected/)
  await page.waitForTimeout(400)
}

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] })
page = await (await browser.newContext({ viewport: { width: 1480, height: 1000 } })).newPage()
const pageErrors = []
page.on("pageerror", (e) => pageErrors.push(e.message))
console.log(`Custom rules e2e — ${URL}`)

await step("sign in and start from the default rules", async () => {
  await go("/validate")
  await page.getByRole("button", { name: /Sign in/ }).click()
  await page.getByLabel("Admin token").fill(TOKEN)
  await page.getByRole("button", { name: /Connect as admin/ }).click()
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
  const r = await api("DELETE", "")
  if (r.status !== 200) throw new Error(`reset failed: ${r.status}`)
})

await step("the Custom rules page lists the three expectation rules and the parameter names", async () => {
  await go("/custom-rules")
  await waitText("Rules (3)")
  for (const id of ["card_type_match", "variant_match", "fields_match"]) await page.getByTestId(`cr-rule-${id}`).waitFor()
  const ex = await page.getByTestId("cr-example").innerText()
  if (!ex.includes("expected_card_type=") || !ex.includes("expected_variant=")) throw new Error(`example: ${ex}`)
  await shot("01-page")
})

await step("no expectation sent: decided exactly as before", async () => {
  await validateWith(null)
  const t = await body()
  if (!/Card accepted automatically/.test(t)) throw new Error("not accepted")
  if (await page.getByTestId("custom-rules-changed").count()) throw new Error("custom rules shown without expectations")
})

await step("wrong expected card type: REJECT, the pipeline's ACCEPT still shown", async () => {
  await validateWith("Beta Rewards")
  await waitText("Card rejected")
  await page.getByTestId("custom-rules-changed").waitFor()
  const t = await body()
  if (!/pipeline decided ACCEPT/.test(t)) throw new Error("pipeline decision not shown")
  await shot("02-rejected")
  await page.getByRole("tab", { name: "Result" }).click()
  await page.getByTestId("custom-rules-panel").waitFor()
  const p = await page.getByTestId("custom-rules-panel").innerText()
  if (!p.includes("INVALID_CARD_TYPE") || !p.includes("sa.beta") || !p.includes("ae.alpha")) throw new Error(`panel: ${p}`)
  await shot("03-result-panel")
})

await step("right expected card type: ACCEPT with the check passed", async () => {
  await validateWith("Alpha Club")
  await waitText("Card accepted automatically")
  await page.getByRole("tab", { name: "Result" }).click()
  const p = await page.getByTestId("custom-rules-panel").innerText()
  if (!/Expected card type/.test(p)) throw new Error(`panel: ${p}`)
})

await step("rename the parameters; the console sends under the new names", async () => {
  await go("/custom-rules")
  await page.locator("#cr-param-card_type").fill("card_type")
  await page.locator("#cr-param-variant").fill("image")
  await waitText("Already used by the validate endpoint")
  await page.locator("#cr-param-variant").fill("variant")
  await page.getByRole("button", { name: /Save names/ }).click()
  await waitText("Parameter names saved")
  const ex = await page.getByTestId("cr-example").innerText()
  if (!ex.includes("-F card_type=") || !ex.includes("-F variant=")) throw new Error(`example: ${ex}`)
  await validateWith("Beta Rewards")
  await waitText("Card rejected")
  // the server reads the expectation only under the configured name: the stored run proves which was sent
  const last = await page.evaluate(async (t) => {
    const runs = await (await fetch("/v1/runs?limit=1", { headers: { "X-Admin-Token": t } })).json()
    const run = await (await fetch(`/v1/runs/${runs.items[0].run_id}`, { headers: { "X-Admin-Token": t } })).json()
    return run.result.custom_rules?.expected ?? null
  }, TOKEN)
  if (last?.card_type !== "sa.beta") throw new Error(`expectation not read under the new name: ${JSON.stringify(last)}`)
})

await step("add a rule in the dialog: card numbers must start with 9 → REVIEW", async () => {
  await go("/custom-rules")
  await page.getByRole("button", { name: /Add rule/ }).click()
  await page.locator("#cr-name").fill("Numbers start with 9")
  await page.locator("#cr-field").fill("card_number")
  await page.locator("#cr-pattern").fill("9\\d+")
  await choose("#cr-outcome", "REVIEW (a person decides)")
  await page.locator("#cr-reason").fill("INVALID_CARD_NUMBER")
  await shot("04-rule-dialog", false)
  await page.getByRole("dialog").getByRole("button", { name: /Add rule/ }).click()
  await waitText("Rule added")
  await page.getByTestId("cr-rule-numbers-start-with-9").waitFor()
  await validateWith(null)
  await waitText("A person must decide")
  const t = await body()
  if (!/pipeline decided ACCEPT/.test(t)) throw new Error("pipeline decision not shown")
})

await step("test a stored run on the page", async () => {
  await go("/custom-rules")
  await page.locator("#cr-run").click()
  await page.getByRole("option").first().click()
  await page.getByRole("button", { name: /^Test$/ }).click()
  await page.getByTestId("cr-test-result").waitFor()
  const t = await page.getByTestId("cr-test-result").innerText()
  if (!/Final decision/.test(t) || !/INVALID_CARD_NUMBER/.test(t)) throw new Error(`test result: ${t}`)
  await shot("05-test")
})

await step("switch the rule off, delete it, back to defaults", async () => {
  await page.getByLabel("rule numbers-start-with-9 enabled").click()
  await page.waitForTimeout(500)
  const r = await api("GET", "")
  if (r.body.config.rules.find((x) => x.id === "numbers-start-with-9")?.enabled !== false) throw new Error("not switched off")
  await page.getByLabel("delete numbers-start-with-9").click()
  await page.getByRole("button", { name: /^Delete$/ }).click()
  await waitText("Rule deleted")
  await page.getByRole("button", { name: /Back to defaults/ }).click()
  await page.getByRole("button", { name: /^Reset$/ }).click()
  await waitText("Custom rules reset")
  await waitText("Rules (3)")
  const ex = await page.getByTestId("cr-example").innerText()
  if (!ex.includes("expected_card_type=")) throw new Error("names not reset")
})

await step("no page errors", async () => {
  if (pageErrors.length) throw new Error(pageErrors.join(" | "))
})

await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${failed.length ? "✗" : "✓"} ${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
