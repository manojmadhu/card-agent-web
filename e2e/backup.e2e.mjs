// End-to-end test for Backup & restore (API feature/ai-field-layout, /v1/backups): the Qdrant connection
// and its collections, back up, download, upload, restore a copy, restore over the live data (a deleted
// programme comes back and validation works as before), delete.
//
//   CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=./samples node e2e/backup.e2e.mjs
//
// SAMPLES = the folder written by scripts/seed_demo.py (alpha_blue_ok.jpg). The run deletes the programme
// ae.delta and restores it from a backup, and leaves two copy collections (e2e_copy_<run>_*). Never run
// against production.
import { chromium } from "playwright-core"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import zlib from "node:zlib"

const URL = process.env.CONSOLE_URL ?? "http://localhost:5173"
const TOKEN = process.env.ADMIN_TOKEN ?? ""
const SAMPLES = process.env.SAMPLES ?? "samples"
const SHOTS = process.env.SHOTS ?? "e2e/screenshots-backup"
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome"
fs.mkdirSync(SHOTS, { recursive: true })
const photo = (n) => path.join(SAMPLES, n)

const results = []
let page
const waitText = (t, timeout = 60000) => page.waitForFunction((s) => document.body.innerText.includes(s), t, { timeout })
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

const validateApi = () => page.evaluate(async ([t, b64]) => {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const f = new FormData()
  f.append("image", new Blob([bin], { type: "image/jpeg" }), "p.jpg")
  const r = await fetch("/v1/cards/validate?store=false", { method: "POST", headers: { "X-Admin-Token": t }, body: f })
  return r.json()
}, [TOKEN, fs.readFileSync(photo("alpha_blue_ok.jpg")).toString("base64")])
const backups = async () => (await api("GET", "/backups")).body.items
const prefix = async () => (await api("GET", "/backups/qdrant")).body.prefix

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] })
const ctx = await browser.newContext({ viewport: { width: 1480, height: 1000 }, acceptDownloads: true })
page = await ctx.newPage()
const pageErrors = []
page.on("pageerror", (e) => pageErrors.push(e.message))
console.log(`Backup & restore e2e — ${URL}`)
let P, first, uploaded, file
const RUN = Math.random().toString(16).slice(2, 8)               // copies get new names on every run

await step("sign in; the page shows the Qdrant connection and its collections", async () => {
  await go("/backups")
  await page.getByRole("button", { name: /Sign in/ }).click()
  await page.getByLabel("Admin token").fill(TOKEN)
  await page.getByRole("button", { name: /Connect as admin/ }).click()
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
  await go("/backups")
  await page.getByTestId("qdrant-status").waitFor()
  if (!(await page.getByTestId("qdrant-status").innerText()).includes("connected")) throw new Error("not connected")
  P = await prefix()
  for (const c of ["refs", "families", "runs", "evaluations"]) await page.getByTestId(`collection-${P}_${c}`).waitFor()
  const refs = await page.getByTestId(`collection-${P}_refs`).innerText()
  if (!/dense · \d+/.test(refs) || !refs.includes("agent")) throw new Error(refs)
  if (!(await page.getByTestId(`collection-${P}_families`).innerText()).includes("none (payload only)")) throw new Error("families")
  await shot("01-collections", false)
})

await step("select the agent's collections and back them up", async () => {
  const before = (await backups()).length
  await page.getByRole("button", { name: /Select the agent's collections/ }).click()
  await page.locator("#backup-note").fill("e2e before delete")
  if (!(await page.getByTestId("backup-create").innerText()).includes("4 collections")) throw new Error(await page.getByTestId("backup-create").innerText())
  await page.getByTestId("backup-create").click()
  await waitText("created")
  const items = await backups()
  if (items.length !== before + 1) throw new Error("not listed")
  first = items[0]
  if (first.note !== "e2e before delete" || first.collections.length !== 4 || first.origin !== "manual") throw new Error(JSON.stringify(first))
  await page.getByTestId(`backup-${first.id}`).waitFor()
  await shot("02-backup-created", false)
})

await step("download the backup file: a gzip JSON-lines backup", async () => {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId(`backup-download-${first.id}`).click()])
  if (dl.suggestedFilename() !== `qdrant-${first.id}.jsonl.gz`) throw new Error(dl.suggestedFilename())
  file = path.join(os.tmpdir(), dl.suggestedFilename())
  await dl.saveAs(file)
  const lines = zlib.gunzipSync(fs.readFileSync(file)).toString().split("\n").filter(Boolean)
  const head = JSON.parse(lines[0])
  if (head.format !== "cardagent-qdrant-backup" || head.id !== first.id) throw new Error(lines[0])
  const points = lines.filter((l) => l.startsWith('{"type": "point"')).length
  if (points !== first.points) throw new Error(`${points} points in file, ${first.points} listed`)
})

await step("upload the downloaded file: added as a new backup", async () => {
  await page.locator("#backup-upload").setInputFiles(file)
  await waitText("Backup file added as")
  uploaded = (await backups())[0]
  if (uploaded.origin !== "upload" || uploaded.source_id !== first.id || uploaded.points !== first.points) throw new Error(JSON.stringify(uploaded))
  await page.getByTestId(`backup-${uploaded.id}`).waitFor()
  if (!(await page.getByTestId(`backup-${uploaded.id}`).innerText()).includes("uploaded")) throw new Error("origin badge")
})

await step("restore a copy under new names: live data untouched, no confirmation needed", async () => {
  await page.getByTestId(`backup-restore-${uploaded.id}`).click()
  const d = page.getByTestId("restore-dialog")
  await d.waitFor()
  await d.getByLabel(`Restore ${P}_runs`).click()                       // only two of the four
  await d.getByLabel(`Restore ${P}_evaluations`).click()
  await d.getByTestId(`restore-target-${P}_refs`).fill(`e2e_copy_${RUN}_refs`)
  await d.getByTestId(`restore-target-${P}_families`).fill(`e2e_copy_${RUN}_families`)
  await d.getByText("new collection").first().waitFor()
  if (await page.locator("#restore-confirm").count()) throw new Error("confirmation asked for new collections")
  await shot("03-restore-copy", false)
  await page.getByTestId("restore-submit").click()
  await page.getByTestId("restore-summary").waitFor()
  const s = await page.getByTestId("restore-summary").innerText()
  if (!s.includes(`${P}_refs → e2e_copy_${RUN}_refs`) || s.includes("Previous data saved")) throw new Error(s)
  const cols = Object.fromEntries((await api("GET", "/backups/qdrant")).body.collections.map((c) => [c.name, c.points]))
  const src = Object.fromEntries(first.collections.map((c) => [c.name, c.points]))
  if (cols[`e2e_copy_${RUN}_refs`] !== src[`${P}_refs`] || cols[`e2e_copy_${RUN}_families`] !== src[`${P}_families`]) throw new Error(JSON.stringify(cols))
})

await step("restore over the live data: a deleted programme comes back, validation as before", async () => {
  if ((await api("DELETE", "/cards/ae.delta")).status !== 200) throw new Error("delete card")
  if ((await api("GET", "/cards/ae.delta")).status !== 404) throw new Error("still there")
  await page.getByTestId("restore-summary").getByRole("button", { name: "Close" }).click()   // the copy's summary
  await page.getByTestId(`backup-restore-${first.id}`).click()
  const d = page.getByTestId("restore-dialog")
  await d.waitFor()
  await d.getByLabel(`Restore ${P}_runs`).click()
  await d.getByLabel(`Restore ${P}_evaluations`).click()
  if (!(await page.getByTestId("restore-submit").isDisabled())) throw new Error("restore enabled before typing RESTORE")
  await page.locator("#restore-confirm").fill("RESTORE")
  await page.getByTestId("restore-submit").click()
  await waitText("Previous data saved in backup")
  const s = await page.getByTestId("restore-summary").innerText()
  if (!s.includes("Previous data saved in backup") || !s.includes("Agent reloaded")) throw new Error(s)
  if ((await api("GET", "/cards/ae.delta")).status !== 200) throw new Error("programme not back")
  const r = await validateApi()
  if (r.status !== "ACCEPT" || r.card?.family !== "ae.alpha") throw new Error(JSON.stringify([r.status, r.reasons]))
  const safety = (await backups()).find((b) => b.origin === "safety")
  if (!safety || safety.collections.length !== 2) throw new Error("safety backup")
  await page.getByTestId(`backup-${safety.id}`).waitFor()
  await shot("04-restored", false)
})

await step("delete a backup", async () => {
  await page.getByTestId(`backup-delete-${uploaded.id}`).click()
  await page.getByRole("button", { name: /^Delete$/ }).click()
  await waitText(`Backup ${uploaded.id} deleted`)
  if ((await backups()).some((b) => b.id === uploaded.id)) throw new Error("still listed")
  if ((await api("GET", `/backups/${uploaded.id}`)).status !== 404) throw new Error("still stored")
})

await step("no page errors", async () => {
  if (pageErrors.length) throw new Error(pageErrors.join(" | "))
})

await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${failed.length ? "✗" : "✓"} ${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
