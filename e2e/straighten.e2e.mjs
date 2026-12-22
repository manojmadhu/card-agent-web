// End-to-end test for card straightening (API feature/ai-field-layout): the setting normalise.straighten on
// Decision settings, the per-request choice on Validate (straighten=), and how results show it.
//
//   CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=./samples \
//   FAZAA_PHOTO=../card-agent-enterprise/tests/data/fazaa_sample_on_screen.jpg node e2e/straighten.e2e.mjs
//
// SAMPLES = the folder written by scripts/seed_demo.py (alpha_blue_ok.jpg). FAZAA_PHOTO = the API repo's
// test photo of a dark card on a dark screen (its outline needs the faint-edge search). Changes the
// setting and resets it at the end. Never run against production.
import { chromium } from "playwright-core"
import fs from "node:fs"
import path from "node:path"

const URL = process.env.CONSOLE_URL ?? "http://localhost:5173"
const TOKEN = process.env.ADMIN_TOKEN ?? ""
const SAMPLES = process.env.SAMPLES ?? "samples"
const FAZAA = process.env.FAZAA_PHOTO ?? "../card-agent-enterprise/tests/data/fazaa_sample_on_screen.jpg"
const SHOTS = process.env.SHOTS ?? "e2e/screenshots-straighten"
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
const lastRun = () => page.evaluate(async (t) => {
  const runs = await (await fetch("/v1/runs?limit=1", { headers: { "X-Admin-Token": t } })).json()
  const run = await (await fetch(`/v1/runs/${runs.items[0].run_id}`, { headers: { "X-Admin-Token": t } })).json()
  return run.result
}, TOKEN)

const straightened = async () => (await page.getByText("Straightened", { exact: true }).locator("xpath=..").innerText())
const validateWith = async (choice, file = photo("alpha_blue_ok.jpg")) => {
  await go("/validate")
  if (choice) await page.getByTestId(`straighten-${choice}`).click()
  await page.getByLabel("Card photo photo").setInputFiles(file)
  await page.getByRole("button", { name: /^Validate$/ }).click()
  await waitRe(/Card accepted automatically|A person must decide|Card rejected/)
  await page.waitForTimeout(400)
  await page.getByRole("tab", { name: "Result" }).click()
  await page.waitForTimeout(300)
}

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] })
page = await (await browser.newContext({ viewport: { width: 1480, height: 1000 } })).newPage()
const pageErrors = []
page.on("pageerror", (e) => pageErrors.push(e.message))
console.log(`Straightening e2e — ${URL}`)

await step("sign in; Decision settings has the straightening switch, on", async () => {
  await go("/settings")
  await page.getByRole("button", { name: /Sign in/ }).click()
  await page.getByLabel("Admin token").fill(TOKEN)
  await page.getByRole("button", { name: /Connect as admin/ }).click()
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
  await api("DELETE", "/settings?section=normalise")
  await go("/settings")
  const sw = page.getByRole("switch", { name: "normalise.straighten" })
  await sw.waitFor()
  if ((await sw.getAttribute("aria-checked")) !== "true") throw new Error("not on")
  await waitText("Card straightening (stage 2)")
  await page.getByText("Card straightening (stage 2)").scrollIntoViewIfNeeded()
  await shot("01-setting", false)
})

await step("Validate with the setting: card found and straightened", async () => {
  await validateWith(null)
  if (!(await page.getByTestId("straighten-setting").innerText()).includes("(on)")) throw new Error("setting label")
  const t = await straightened()
  if (!t.includes("yes (colour)")) throw new Error(t)
  const r = await lastRun()
  if (r.quality.straighten !== true || r.quality.detector !== "colour") throw new Error(JSON.stringify(r.quality))
})

await step("Off for this request only: photo used as taken, the pipeline step says so", async () => {
  await validateWith("off")
  const t = await straightened()
  if (!t.includes("off — photo used as taken")) throw new Error(t)
  const r = await lastRun()
  if (r.quality.straighten !== false || r.quality.detector !== "off") throw new Error(JSON.stringify(r.quality))
  await page.getByRole("tab", { name: "Stages" }).click()
  await waitText("straightening off")
  await shot("02-request-off", false)
  if ((await api("GET", "/settings")).body.effective.normalise.straighten !== true) throw new Error("setting changed")
})

await step("switch the setting off and apply it", async () => {
  await go("/settings")
  await page.getByRole("switch", { name: "normalise.straighten" }).click()
  await page.getByRole("button", { name: /Apply to live traffic/ }).click()
  await page.getByRole("button", { name: /^Apply$/ }).click()
  await waitText("Settings applied")
  const s = (await api("GET", "/settings")).body
  if (s.effective.normalise.straighten !== false || s.overrides.normalise?.straighten !== false) throw new Error(JSON.stringify(s.overrides))
})

await step("setting off: Validate uses it; On for one request overrides it", async () => {
  await validateWith(null)
  if (!(await page.getByTestId("straighten-setting").innerText()).includes("(off)")) throw new Error("setting label")
  if (!(await straightened()).includes("off — photo used as taken")) throw new Error("not off")
  await validateWith("on")
  if (!(await straightened()).includes("yes (colour)")) throw new Error("on did not override")
  if ((await lastRun()).quality.straighten !== true) throw new Error("run")
})

await step("dark card on a dark screen: outline found, OCR reads the card", async () => {
  if (!fs.existsSync(FAZAA)) throw new Error(`FAZAA_PHOTO not found: ${FAZAA}`)
  await validateWith("on", FAZAA)
  if (!(await straightened()).includes("yes (edges)")) throw new Error(await straightened())
  if ((await lastRun()).quality.detector !== "edges") throw new Error("detector")
  await page.getByRole("tab", { name: "Stages" }).click()
  await page.getByRole("button", { name: /Full-card OCR/ }).click()
  await waitText("ABDULLA")
  if (!(await page.locator("body").innerText()).includes("123456")) throw new Error("OCR did not read the number")
  await shot("03-fazaa-straightened", false)
})

await step("reset the setting", async () => {
  await go("/settings")
  await page.getByRole("button", { name: /Reset section/ }).first().click()
  await page.getByRole("button", { name: /^Reset$/ }).click()
  await waitText("Overrides removed")
  const s = (await api("GET", "/settings")).body
  if (s.overrides.normalise || s.effective.normalise.straighten !== true) throw new Error(JSON.stringify(s.overrides))
})

await step("no page errors", async () => {
  if (pageErrors.length) throw new Error(pageErrors.join(" | "))
})

await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${failed.length ? "✗" : "✓"} ${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
