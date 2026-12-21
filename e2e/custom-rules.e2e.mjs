// End-to-end test for custom rules by programme (API feature/ai-field-layout, /v1/rules/custom).
//
//   CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=./samples CHROME=/usr/bin/google-chrome \
//   node e2e/custom-rules.e2e.mjs
//
// SAMPLES = the folder written by scripts/seed_demo.py (alpha_blue_ok.jpg, holder FATIMA SAEED; programmes
// ae.alpha "Alpha Club" and sa.beta "Beta Rewards").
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
const validateWith = async (values = {}) => {
  await go("/validate")
  await page.getByLabel("Card photo photo").setInputFiles(photo("alpha_blue_ok.jpg"))
  // the page keeps its state between runs (hash navigation): open the section only if closed, clear first
  const toggle = page.getByTestId("expect-toggle")
  if ((await toggle.getAttribute("data-state")) !== "open") await toggle.click()
  if (await page.getByRole("button", { name: /^Clear$/ }).count()) await page.getByRole("button", { name: /^Clear$/ }).click()
  for (const [name, v] of Object.entries(values)) {
    if (name === "expected_card_type") await choose("#expect-expected_card_type", v)
    else await page.locator(`#expect-${name}`).fill(v)
  }
  await page.getByRole("button", { name: /^Validate$/ }).click()
  await waitRe(/Card accepted automatically|A person must decide|Card rejected/)
  await page.waitForTimeout(400)
}
const resultPanel = async () => {
  await page.getByRole("tab", { name: "Result" }).click()
  await page.getByTestId("custom-rules-panel").waitFor()
  return page.getByTestId("custom-rules-panel").innerText()
}
const lastRun = () => page.evaluate(async (t) => {
  const runs = await (await fetch("/v1/runs?limit=1", { headers: { "X-Admin-Token": t } })).json()
  const run = await (await fetch(`/v1/runs/${runs.items[0].run_id}`, { headers: { "X-Admin-Token": t } })).json()
  return run.result
}, TOKEN)
const rule = async (id) => (await api("GET", "")).body.config.rules.find((x) => x.id === id)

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

await step("rules by programme: All programmes holds the three shared rules", async () => {
  await go("/custom-rules?p=all")
  await page.getByTestId("cr-nav-all").waitFor()
  await page.getByTestId("cr-nav-ae.alpha").waitFor()
  for (const id of ["card_type_match", "variant_match", "fields_match"]) await page.getByTestId(`cr-rule-${id}`).waitFor()
  for (const n of ["expected_card_type", "expected_variant", "expected_fields"]) await page.getByTestId(`cr-param-chip-${n}`).waitFor()
  await waitText("3 shared rules · also when no card is recognised")
  await shot("01-all-programmes")
})

await step("a programme shows its own rules and the shared ones with a switch for it", async () => {
  await page.getByTestId("cr-nav-ae.alpha").click()
  await page.getByTestId("cr-scope-ae.alpha").waitFor()
  await waitText("Used when the card is recognised as Alpha Club.")
  await waitText("No Alpha Club rules.")
  for (const id of ["card_type_match", "variant_match", "fields_match"]) await page.getByTestId(`cr-shared-${id}`).waitFor()
  if (!(await page.getByTestId("cr-nav-ae.alpha").innerText()).includes("shared rules only")) throw new Error("nav summary")
})

await step("add a request parameter; the example request uses it", async () => {
  await go("/custom-rules/parameters")
  await page.getByRole("button", { name: /Add parameter/ }).click()
  await page.locator("#pp-name").fill("image")
  await waitText("Already used by the validate endpoint")
  await page.locator("#pp-name").fill("member_name")
  await page.locator("#pp-label").fill("Member name")
  await page.locator("#pp-example").fill("FATIMA SAEED")
  await shot("02-parameter-dialog", false)
  await page.getByRole("button", { name: /Save parameter/ }).click()
  await waitText("Parameter added")
  await page.getByTestId("cr-param-member_name").waitFor()
  const ex = await page.getByTestId("cr-example").innerText()
  if (!ex.includes("-F member_name='FATIMA SAEED'")) throw new Error(`example: ${ex}`)
  if (!(await page.getByTestId("cr-param-member_name").innerText()).includes("not used")) throw new Error("used by")
  await shot("03-parameters")
})

await step("add an Alpha Club rule in the dialog: holder name equals {member_name}, fails when not sent", async () => {
  await go("/custom-rules?p=ae.alpha")
  await page.getByRole("button", { name: /Add Alpha Club rule/ }).click()
  await page.locator("#cr-name").fill("Member name matches")
  await choose("#cr-target", "Field: holder_name")
  await choose("#cr-parameter", "{member_name}")
  await page.getByRole("dialog").getByText("Fail the rule").first().click()
  const reads = await page.getByTestId("cr-reads-as").innerText()
  if (!reads.includes("on Alpha Club cards") || !reads.includes("holder_name") || !reads.includes("member_name") || !reads.includes("INVALID_HOLDER_NAME"))
    throw new Error(`reads as: ${reads}`)
  await shot("04-rule-dialog", false)
  await page.getByRole("dialog").getByRole("button", { name: /^Add rule$/ }).click()
  await waitText("Rule added")
  const row = await page.getByTestId("cr-rule-member-name-matches").innerText()
  if (!row.includes("if not sent: rule fails") || !row.includes("{member_name}")) throw new Error(`row: ${row}`)
  const r = await rule("member-name-matches")
  if (r.scope !== "ae.alpha" || r.target !== "field" || r.field !== "holder_name" || r.parameter !== "member_name" || r.if_missing !== "fail")
    throw new Error(JSON.stringify(r))
  await shot("05-alpha-rules")
})

await step("Validate page: one input per parameter; member_name missing → REJECT by the Alpha Club rule", async () => {
  await validateWith({})
  await page.getByTestId("param-input-member_name").waitFor()
  if (!(await page.getByTestId("param-input-member_name").innerText()).includes("used by Alpha Club")) throw new Error("used by note")
  await waitText("Card rejected")
  await page.getByTestId("custom-rules-changed").waitFor()
  await shot("06-validate-inputs", false)
  const p = await resultPanel()
  if (!p.includes("Rules used") || !p.includes("Alpha Club") || !p.includes("INVALID_HOLDER_NAME") || !p.includes("member_name was not sent"))
    throw new Error(`panel: ${p}`)
  await shot("07-result-panel")
})

await step("matching member name → ACCEPT; wrong card type → REJECT by the shared rule", async () => {
  await validateWith({ member_name: "Fatima Saeed" })
  await waitText("Card accepted automatically")
  const ok = await lastRun()
  if (ok.custom_rules?.expected?.member_name !== "Fatima Saeed" || ok.custom_rules.programme !== "ae.alpha") throw new Error(JSON.stringify(ok.custom_rules))
  await validateWith({ member_name: "Fatima Saeed", expected_card_type: "Beta Rewards" })
  await waitText("Card rejected")
  const p = await resultPanel()
  if (!p.includes("INVALID_CARD_TYPE") || !/Expected card type\s*· shared/.test(p) || !/Member name matches\s*· Alpha Club/.test(p)) throw new Error(`panel: ${p}`)
  if (!/Pipeline decided\s*ACCEPT/.test(p)) throw new Error("pipeline decision not shown")
})

await step("programme switches: Alpha Club rules off, then a shared rule off for Alpha Club only", async () => {
  await go("/custom-rules?p=ae.alpha")
  await page.getByLabel("Alpha Club rules on").click()
  await waitText("Alpha Club's own rules are switched off")
  if (!(await page.getByTestId("cr-nav-ae.alpha").innerText()).includes("rules off for this programme")) throw new Error("nav")
  await validateWith({})
  await waitText("Card accepted automatically")
  await go("/custom-rules?p=ae.alpha")
  await page.getByLabel("Alpha Club rules on").click()
  await page.getByLabel("card_type_match for Alpha Club").click()
  await waitText("off for Alpha Club")
  await page.waitForTimeout(300)
  const nav = await page.getByTestId("cr-nav-ae.alpha").innerText()
  if (!nav.includes("1 own · 2 of 3 shared")) throw new Error(`nav: ${nav}`)
  await shot("08-shared-off")
  await validateWith({ member_name: "Fatima Saeed", expected_card_type: "Beta Rewards" })
  await waitText("Card accepted automatically")                       // card type check skipped for Alpha Club
  await go("/custom-rules?p=ae.alpha")
  await page.getByLabel("card_type_match for Alpha Club").click()
  await page.waitForTimeout(400)
  const v = (await api("GET", "")).body.programmes.find((x) => x.family === "ae.alpha")
  if (!v.enabled || v.shared_off.length) throw new Error(JSON.stringify(v))
})

await step("copy Alpha Club's rules to Beta Rewards (added switched off)", async () => {
  await go("/custom-rules?p=sa.beta")
  await page.getByRole("button", { name: /Copy rules/ }).click()
  await waitText("Copy rules to Beta Rewards")
  await choose("#cr-copy-from", /Alpha Club/)
  await page.getByTestId("cr-copy-member-name-matches").waitFor()
  await page.waitForTimeout(400)                                      // the list closes with an animation
  await shot("09-copy", false)
  await page.getByRole("button", { name: /Copy 1 rule/ }).click()
  await waitText("Copied 1 rule to Beta Rewards")
  const row = await page.getByTestId("cr-rule-member-name-matches-beta").innerText()
  if (!row.includes("off")) throw new Error(`row: ${row}`)
  if ((await rule("member-name-matches-beta")).enabled !== false) throw new Error("copy is on")
})

await step("rename the parameter: the rules follow", async () => {
  await go("/custom-rules/parameters")
  await page.getByLabel("edit member_name").click()
  await page.getByTestId("pp-used-by").waitFor()
  if (!(await page.getByTestId("pp-used-by").innerText()).includes("Used by 2 rules")) throw new Error("used by")
  await page.locator("#pp-name").fill("member")
  await page.getByRole("button", { name: /Save parameter/ }).click()
  await waitText("Renamed to member; 2 rules updated")
  if ((await rule("member-name-matches")).parameter !== "member") throw new Error("rule not renamed")
})

await step("delete the parameter: its rules are listed and switched off", async () => {
  await page.getByLabel("delete member").click()
  await page.getByTestId("cr-delete-param").waitFor()
  const d = await page.getByTestId("cr-delete-param").innerText()
  if (!d.includes("Used by 2 rules") || !d.includes("Alpha Club · Member name matches")) throw new Error(`dialog: ${d}`)
  await shot("10-delete-parameter", false)
  await page.getByRole("button", { name: /Delete and switch off 1 rule/ }).click()
  await waitText("Parameter deleted; 1 rule switched off")
  if ((await rule("member-name-matches")).enabled !== false) throw new Error("rule still on")
})

await step("test a stored run with a parameter on the page", async () => {
  await go("/custom-rules")
  await page.locator("#cr-run").click()
  await page.getByRole("option").first().click()
  await choose("#cr-test-expected_card_type", "Beta Rewards")
  await page.getByRole("button", { name: /^Test$/ }).click()
  await page.getByTestId("cr-test-result").waitFor()
  const t = await page.getByTestId("cr-test-result").innerText()
  if (!/Final decision/.test(t) || !/INVALID_CARD_TYPE/.test(t) || !/Rules used/.test(t)) throw new Error(`test result: ${t}`)
  await shot("11-test")
})

await step("back to defaults", async () => {
  await page.getByRole("button", { name: /Back to defaults/ }).click()
  await page.getByRole("button", { name: /^Reset$/ }).click()
  await waitText("Custom rules reset")
  const v = (await api("GET", "")).body
  if (v.config.rules.length !== 3 || v.config.parameters.length !== 3) throw new Error("not reset")
})

await step("no page errors", async () => {
  if (pageErrors.length) throw new Error(pageErrors.join(" | "))
})

await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${failed.length ? "✗" : "✓"} ${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
