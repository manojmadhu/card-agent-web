// End-to-end test for live requests (API feature/ai-field-layout, /v1/live): a validation started on
// "Validate a card" keeps running after leaving the page and is followed live in the same view; after a
// fresh sign-in the Validate page shows the running request; other clients' requests are listed too.
//
//   CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=./samples SLOW_AI=http://127.0.0.1:8099/slow/v1 \
//   node e2e/live.e2e.mjs
//
// SLOW_AI = an OpenAI-compatible endpoint that answers after a few seconds (the e2e fake AI server's /slow/
// path): AI classification is switched on against it so a validation runs long enough to be followed.
// The AI config is reset at the end. Never run against production.
import { chromium } from "playwright-core"
import fs from "node:fs"
import path from "node:path"

const URL = process.env.CONSOLE_URL ?? "http://localhost:5173"
const TOKEN = process.env.ADMIN_TOKEN ?? ""
const SAMPLES = process.env.SAMPLES ?? "samples"
const SLOW_AI = process.env.SLOW_AI ?? "http://127.0.0.1:8099/slow/v1"
const SHOTS = process.env.SHOTS ?? "e2e/screenshots-live"
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome"
fs.mkdirSync(SHOTS, { recursive: true })
const photo = (n) => path.join(SAMPLES, n)
const RUN = Math.random().toString(16).slice(2, 8)

const results = []
let page
const waitText = (t, timeout = 60000) => page.waitForFunction((s) => document.body.innerText.includes(s), t, { timeout })
const waitRe = (re, timeout = 90000) => page.waitForFunction((src) => new RegExp(src).test(document.body.innerText), re.source, { timeout })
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

const signIn = async (p) => {
  await p.goto(`${URL}/#/validate`)
  await p.getByRole("button", { name: /Sign in/ }).click()
  await p.getByLabel("Admin token").fill(TOKEN)
  await p.getByRole("button", { name: /Connect as admin/ }).click()
  await p.waitForFunction(() => !document.querySelector('[role="dialog"]'))
}
const liveItems = async () => (await api("GET", "/live")).body.items
const until = async (fn, ms = 30000) => {
  const end = Date.now() + ms
  while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 200)) }
  throw new Error("timed out waiting")
}

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] })
page = await (await browser.newContext({ viewport: { width: 1480, height: 1000 } })).newPage()
const pageErrors = []
page.on("pageerror", (e) => pageErrors.push(e.message))
console.log(`Live requests e2e — ${URL} (slow AI ${SLOW_AI})`)
let rid, liveId

await step("sign in; a slow AI so validations run long enough to follow", async () => {
  await signIn(page)
  const r = await api("PATCH", "/ai/config", { provider: "openai", endpoint: SLOW_AI, model: "slow-model", enabled: true, mode: "signal", timeout_s: 20 })
  if (r.status !== 200) throw new Error(JSON.stringify(r.body))
})

await step("start a validation, leave the Validate page: it keeps running and is listed", async () => {
  await go("/validate")
  rid = `e2e-live-${RUN}`
  await page.getByLabel("Card photo photo").setInputFiles(photo("alpha_blue_ok.jpg"))
  await page.locator("#rid").fill(rid)                                    // after the photo (picking one sets a new id)
  await page.getByRole("button", { name: /^Validate$/ }).click()
  await page.getByText("live", { exact: true }).first().waitFor()          // the stream started
  await page.getByRole("link", { name: /Live requests/ }).first().click()  // leave the page
  await page.waitForURL(/#\/live$/)
  const it = await until(async () => (await liveItems()).find((x) => x.request_id === rid && x.state === "running"))
  liveId = it.id
  if (it.source !== "stream") throw new Error(it.source)
  await page.getByTestId(`live-${liveId}`).waitFor()
  await page.getByTestId(`live-progress-${liveId}`).waitFor()
  await page.getByTestId("nav-live-running").waitFor()
  await page.evaluate(() => document.querySelectorAll("*").forEach((e) => { if (e.scrollTop) e.scrollTop = 0 }))
  await shot("01-list-running", false)
})

await step("follow it live in the Validate view until it finishes", async () => {
  await page.getByTestId(`live-open-${liveId}`).click()
  await page.waitForURL(new RegExp(`#/live/${liveId}$`))
  await page.getByTestId("live-request").waitFor()
  if ((await page.getByTestId("live-state").innerText()) !== "live") throw new Error("not live")
  await waitText("/v1/live")
  await page.waitForFunction(() => [...document.querySelectorAll("img")].some((i) => i.src.startsWith("data:image/jpeg")))   // straightened card
  await shot("02-following", false)
  await waitRe(/Card accepted automatically/, 60000)
  if ((await page.getByTestId("live-state").innerText()) !== "done") throw new Error("state")
  await page.getByRole("tab", { name: "JSON" }).click()
  await waitText(`"request_id": "${rid}"`)
  await shot("03-finished", false)
  await page.getByTestId("live-run-link").click()
  await page.waitForURL(/#\/runs\//)
})

await step("a fresh sign-in: the Validate page shows the running request, one click to follow it", async () => {
  const other = `e2e-live-api-${RUN}`
  // another client starts a validation through the API (not awaited)
  page.evaluate(async ([t, b64, id]) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const f = new FormData()
    f.append("image", new Blob([bin], { type: "image/jpeg" }), "p.jpg")
    f.append("request_id", id)
    await fetch("/v1/cards/validate", { method: "POST", headers: { "X-Admin-Token": t }, body: f })
  }, [TOKEN, fs.readFileSync(photo("alpha_amber_ok.jpg")).toString("base64"), other]).catch(() => {})
  const fresh = await (await browser.newContext({ viewport: { width: 1480, height: 1000 } })).newPage()
  fresh.on("pageerror", (e) => pageErrors.push(e.message))
  await signIn(fresh)
  await fresh.getByTestId("running-notice").waitFor({ timeout: 20000 })
  const it = await until(async () => (await liveItems()).find((x) => x.request_id === other))
  if (it.source !== "api") throw new Error(it.source)
  await fresh.screenshot({ path: path.join(SHOTS, "04-validate-notice.png") })
  await fresh.getByTestId(`running-follow-${it.id}`).click()
  await fresh.waitForURL(new RegExp(`#/live/${it.id}$`))
  await fresh.waitForFunction(() => /Card accepted automatically/.test(document.body.innerText), null, { timeout: 60000 })
  await fresh.close()
})

await step("a request that is no longer kept says so", async () => {
  await go("/live/live_20200101000000_deadbeef")
  await waitText("No longer kept here")
})

await step("reset the AI config; no page errors", async () => {
  await api("DELETE", "/ai/config")
  if (pageErrors.length) throw new Error(pageErrors.join(" | "))
})

await browser.close()
const failedSteps = results.filter((r) => !r.ok)
console.log(`\n${failedSteps.length ? "✗" : "✓"} ${results.length - failedSteps.length}/${results.length} passed`)
process.exit(failedSteps.length ? 1 : 0)
