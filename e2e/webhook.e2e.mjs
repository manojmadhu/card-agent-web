// End-to-end test for the result webhook (API feature/ai-field-layout, /v1/webhook): a local receiver
// stands in for the customer's endpoint. Send test with unsaved settings, switch on and save, a card
// validated in the console is POSTed with the API key while the console shows the result at once, a
// failing endpoint is retried and the delivery resent, statuses and key removal, reset.
//
//   CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=./samples node e2e/webhook.e2e.mjs
//
// The receiver listens on 127.0.0.1 (RECEIVER_HOST / RECEIVER_PORT to change); the API must reach it.
// Resets the webhook at the end. Never run against production.
import { chromium } from "playwright-core"
import fs from "node:fs"
import http from "node:http"
import path from "node:path"

const URL = process.env.CONSOLE_URL ?? "http://localhost:5173"
const TOKEN = process.env.ADMIN_TOKEN ?? ""
const SAMPLES = process.env.SAMPLES ?? "samples"
const SHOTS = process.env.SHOTS ?? "e2e/screenshots-webhook"
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome"
const RHOST = process.env.RECEIVER_HOST ?? "127.0.0.1"
fs.mkdirSync(SHOTS, { recursive: true })
const photo = (n) => path.join(SAMPLES, n)

// ---- the webhook receiver: records every POST; `plan` = status codes to answer, in order; `delay` ms
const rx = { calls: [], plan: [], delay: 0, log: [] }
const server = http.createServer((req, res) => {
  let body = ""
  req.on("data", (c) => (body += c))
  req.on("end", () => {
    rx.calls.push({ path: req.url, headers: req.headers, json: JSON.parse(body || "null") })
    const code = rx.plan.length ? rx.plan.shift() : 200
    const j = JSON.parse(body || "null")
    rx.log.push([new Date().toISOString().slice(11, 23), j?.event, j?.source, j?.status, j?.request_id, req.headers["x-cardagent-attempt"], code, j?.delivery_id])
    setTimeout(() => { res.writeHead(code, { "Content-Type": "application/json" }); res.end('{"ok": true}') }, rx.delay)
  })
})
await new Promise((r) => server.listen(Number(process.env.RECEIVER_PORT ?? 0), RHOST, r))
const HOOK = `http://${RHOST}:${server.address().port}/card-results`
const RUN = Math.random().toString(16).slice(2, 8)              // request ids unique per run (no cache replay)
const FAIL_ID = `e2e-webhook-fail-${RUN}`
const until = async (fn, ms = 20000) => {
  const end = Date.now() + ms
  while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 200)) }
  throw new Error("timed out waiting")
}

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

let nth = 0
const validateApi = (file = "alpha_blue_ok.jpg", rid = `e2e-webhook-${RUN}-${++nth}`) => page.evaluate(async ([t, b64, rid]) => {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const f = new FormData()
  f.append("image", new Blob([bin], { type: "image/jpeg" }), "p.jpg")
  if (rid) f.append("request_id", rid)
  const r = await fetch("/v1/cards/validate", { method: "POST", headers: { "X-Admin-Token": t }, body: f })
  return r.json()
}, [TOKEN, fs.readFileSync(photo(file)).toString("base64"), rid])
const deliveries = async (q = "") => (await api("GET", `/webhook/deliveries${q}`)).body.items
const noToasts = () => page.waitForFunction(() => !document.querySelector("[data-sonner-toast]"), null, { timeout: 20000 })

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] })
page = await (await browser.newContext({ viewport: { width: 1480, height: 1000 } })).newPage()
const pageErrors = []
page.on("pageerror", (e) => pageErrors.push(e.message))
console.log(`Result webhook e2e — ${URL} → receiver ${HOOK}`)

await step("sign in; the webhook is off", async () => {
  await go("/webhook")
  await page.getByRole("button", { name: /Sign in/ }).click()
  await page.getByLabel("Admin token").fill(TOKEN)
  await page.getByRole("button", { name: /Connect as admin/ }).click()
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
  await api("DELETE", "/webhook")
  await go("/webhook")
  await page.getByTestId("webhook-state").waitFor()
  if ((await page.getByTestId("webhook-state").innerText()) !== "off") throw new Error("not off")
  rx.calls.length = 0
  await validateApi()
  await new Promise((r) => setTimeout(r, 800))
  if (rx.calls.length) throw new Error("sent while off")
})

await step("Send test with unsaved settings: delivered with the key, nothing saved", async () => {
  await page.locator("#webhook-url").fill(HOOK)
  await page.locator("#webhook-api-key").fill("e2e-secret-key-4242")
  await page.getByTestId("webhook-test").click()
  await page.getByTestId("webhook-test-result").waitFor()
  const t = await page.getByTestId("webhook-test-result").innerText()
  if (!t.includes("Test delivered") || !t.includes("HTTP 200")) throw new Error(t)
  const c = rx.calls.at(-1)
  if (c.json.event !== "webhook.test" || c.headers["x-api-key"] !== "e2e-secret-key-4242") throw new Error(JSON.stringify(c.headers))
  if ((await api("GET", "/webhook")).body.config.url !== "") throw new Error("saved by the test")
  await shot("01-test", false)
})

await step("switch on and save: the key is stored, shown only as a hint", async () => {
  await page.locator("#webhook-enabled").click()
  await page.locator("#webhook-retries").fill("1")
  await page.getByTestId("webhook-save").click()
  await waitText("results are being sent")
  await page.getByTestId("webhook-key-hint").waitFor()
  if (!(await page.getByTestId("webhook-key-hint").innerText()).includes("…4242")) throw new Error("hint")
  const v = (await api("GET", "/webhook")).body
  if (!v.config.enabled || v.config.url !== HOOK || !v.config.api_key_set || JSON.stringify(v).includes("e2e-secret-key-4242")) throw new Error(JSON.stringify(v))
  if ((await page.getByTestId("webhook-state").innerText()) !== "on") throw new Error("state")
})

await step("a card validated in the console is POSTed; the console shows the result at once", async () => {
  rx.calls.length = 0
  rx.delay = 6000                                                     // a slow endpoint
  await go("/validate")
  await page.getByLabel("Card photo photo").setInputFiles(photo("alpha_blue_ok.jpg"))
  const t0 = Date.now()
  await page.getByRole("button", { name: /^Validate$/ }).click()
  await waitRe(/Card accepted automatically/)
  const took = Date.now() - t0
  const c = await until(() => rx.calls.find((x) => x.json?.event === "validation.completed"))
  rx.delay = 0
  if (took > 5500) throw new Error(`the console waited ${took} ms`)
  if (c.headers["x-api-key"] !== "e2e-secret-key-4242" || c.json.source !== "stream" || c.json.status !== "ACCEPT") throw new Error(JSON.stringify([c.headers, c.json.source]))
  if (!c.json.result?.run_id || c.json.result.run_id !== c.json.run_id || c.json.result.card?.family !== "ae.alpha") throw new Error("result")
  const run = (await api("GET", `/runs/${c.json.run_id}`)).body
  if (run.result.status !== c.json.result.status) throw new Error("not the stored result")
  await until(async () => (await deliveries()).find((d) => d.id === c.json.delivery_id && d.state === "delivered"))
  await go("/webhook")
  await page.getByTestId(`delivery-${c.json.delivery_id}`).waitFor()
  if (!(await page.getByTestId(`delivery-state-${c.json.delivery_id}`).innerText()).includes("delivered")) throw new Error("row")
  await page.getByTestId("deliveries-card").scrollIntoViewIfNeeded()
  await shot("02-delivered", false)
})

await step("a failing endpoint is retried, then the delivery is resent", async () => {
  rx.calls.length = 0
  rx.plan = [500, 503]                                                 // first attempt + 1 retry fail
  await validateApi("alpha_blue_ok.jpg", FAIL_ID)
  const failed = await until(async () => (await deliveries("?state=failed")).find((d) => d.request_id === FAIL_ID))
  if (failed.attempts !== 2 || failed.http_status !== 503) throw new Error(JSON.stringify(failed))
  await go("/webhook")
  await page.getByTestId("deliveries-failed").click()
  await page.getByTestId(`delivery-${failed.id}`).waitFor()
  await shot("03-failed", false)
  await noToasts()
  await page.getByTestId(`delivery-resend-${failed.id}`).click()
  await waitText("Sent again as")
  const again = await until(() => rx.calls.find((x) => x.json?.resend_of === failed.id))
  if (again.json.source !== "resend" || again.json.request_id !== FAIL_ID) throw new Error(JSON.stringify(again.json))
  await until(async () => (await deliveries()).find((d) => d.resend_of === failed.id && d.state === "delivered"))
})

await step("only the chosen statuses are sent", async () => {
  await go("/webhook")
  await page.getByTestId("webhook-status-ACCEPT").click()
  await page.getByTestId("webhook-save").click()
  await waitText("Webhook saved")
  rx.calls.length = 0
  if ((await validateApi()).status !== "ACCEPT") throw new Error("not ACCEPT")
  const rej = await validateApi("blurry.jpg")
  if (rej.status !== "REJECT") throw new Error(rej.status)
  await until(() => rx.calls.length >= 1)
  await new Promise((r) => setTimeout(r, 800))
  if (rx.calls.length !== 1 || rx.calls[0].json.status !== "REJECT") throw new Error(JSON.stringify(rx.calls.map((c) => [c.json.status, c.json.source, c.json.request_id, c.json.created_at, c.json.resend_of])))
})

await step("remove the key: results are sent without it", async () => {
  await go("/webhook")
  await page.getByTestId("webhook-key-remove").click()
  await page.getByTestId("webhook-save").click()
  await waitText("Webhook saved")
  if ((await api("GET", "/webhook")).body.config.api_key_set) throw new Error("key kept")
  rx.calls.length = 0
  await validateApi("blurry.jpg")
  const c = await until(() => rx.calls[0])
  if ("x-api-key" in c.headers) throw new Error("key sent")
})

await step("reset: off, no URL", async () => {
  await go("/webhook")
  await page.getByRole("button", { name: /^Reset$/ }).first().click()
  await page.getByRole("alertdialog").getByRole("button", { name: /^Reset$/ }).click()
  await waitText("Webhook reset")
  const v = (await api("GET", "/webhook")).body.config
  if (v.enabled || v.url || v.api_key_set) throw new Error(JSON.stringify(v))
})

await step("no page errors", async () => {
  if (pageErrors.length) throw new Error(pageErrors.join(" | "))
})

if (process.env.RX_LOG) for (const l of rx.log) console.log("    rx", l.join(" "))
await browser.close()
server.close()
const failedSteps = results.filter((r) => !r.ok)
console.log(`\n${failedSteps.length ? "✗" : "✓"} ${results.length - failedSteps.length}/${results.length} passed`)
process.exit(failedSteps.length ? 1 : 0)
