// End-to-end test for field boxes per reference image (card-agent-enterprise feature/field-layout).
//
//   CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... PHOTO=./photo.jpg FAMILY=ae.delta CHROME=/usr/bin/google-chrome \
//   node e2e/field-layout.e2e.mjs
//
// Prerequisite: a programme whose reference images print a field outside the card definition's roi
// (the API test tests/test_field_layout.py builds one: ae.delta, name at the bottom), 3 references,
// and PHOTO = a photo of that card. Never run against production.
import { chromium } from "playwright-core"
import fs from "node:fs"
import path from "node:path"

const URL = process.env.CONSOLE_URL ?? "http://localhost:5173"
const TOKEN = process.env.ADMIN_TOKEN ?? ""
const PHOTO = process.env.PHOTO ?? "photo.jpg"
const FAMILY = process.env.FAMILY ?? "ae.delta"
const SHOTS = process.env.SHOTS ?? "e2e/screenshots-field-layout"
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome"
fs.mkdirSync(SHOTS, { recursive: true })

const results = []
let page
const body = () => page.evaluate(() => document.body.innerText)
const waitText = (t, timeout = 60000) => page.waitForFunction((s) => document.body.innerText.includes(s), t, { timeout })
const waitRe = (re, timeout = 60000) => page.waitForFunction((s) => new RegExp(s).test(document.body.innerText), re.source, { timeout })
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
const validate = async () => {
  await go("/validate")
  await page.getByLabel("Card photo photo").setInputFiles(PHOTO)
  await page.getByRole("button", { name: /^Validate$/ }).click()
  await waitRe(/Card accepted automatically|A person must decide|Card rejected/)
  await page.waitForTimeout(400)
}
const references = async () => {
  await go(`/cards/${FAMILY}`)
  await page.getByRole("tab", { name: "Reference images" }).click()
  await page.waitForTimeout(600)
  return page.locator("button[title]").filter({ has: page.locator("img") })
}
const openEditor = async (i) => {
  await (await references()).nth(i).click()
  await page.getByRole("button", { name: /Field layout/ }).click()
  await page.getByTestId("layout-frame").waitFor()
  await page.waitForTimeout(800)
}

const browser = await chromium.launch({ executablePath: CHROME, args: ["--no-sandbox"] })
page = await (await browser.newContext({ viewport: { width: 1480, height: 960 } })).newPage()
const pageErrors = []
page.on("pageerror", (e) => pageErrors.push(e.message))
page.on("dialog", (d) => d.accept())
console.log(`Field layout e2e — ${URL} — ${FAMILY}`)

await step("sign in", async () => {
  await go("/validate")
  await page.getByRole("button", { name: /Sign in/ }).click()
  await page.getByLabel("Admin token").fill(TOKEN)
  await page.getByRole("button", { name: /Connect as admin/ }).click()
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
})

await step("with the card's boxes the moved name is not read", async () => {
  await validate()
  const t = await body()
  if (!/holder_name/.test(t) || !/not read/.test(t)) throw new Error("expected holder_name not read")
  await shot("01-before")
})

await step("editor opens on a reference image with the card's boxes", async () => {
  await openEditor(0)
  const own = await page.locator('[data-testid^="layout-field-"]').filter({ hasText: "this image" }).count()
  if (own !== 0) throw new Error(`expected no own boxes, got ${own}`)
  await shot("02-editor-card-boxes", false)
})

await step("detect suggests a box for every field", async () => {
  await page.getByRole("button", { name: /^Detect$/ }).click()
  await waitRe(/Found all \d+ fields|Found \d+ of \d+ fields/)
  const own = await page.locator('[data-testid^="layout-field-"]').filter({ hasText: "this image" }).count()
  if (own !== 3) throw new Error(`expected 3 detected boxes, got ${own}`)
  const name = await page.getByTestId("layout-field-holder_name").innerText()
  if (!/found/.test(name)) throw new Error(`holder_name: ${name}`)
  await page.getByRole("button", { name: /OCR lines/ }).click()
  await shot("03-detected", false)
  await page.getByRole("button", { name: /OCR lines/ }).click()
})

await step("a box can be dragged and resized", async () => {
  const box = page.locator('[data-field="holder_name"]')
  await page.getByTestId("layout-field-holder_name").click()
  const b0 = await box.boundingBox()
  await page.mouse.move(b0.x + b0.width / 2, b0.y + b0.height / 2)
  await page.mouse.down()
  await page.mouse.move(b0.x + b0.width / 2 + 30, b0.y + b0.height / 2 - 6, { steps: 6 })
  await page.mouse.up()
  const b1 = await box.boundingBox()
  if (Math.abs(b1.x - b0.x - 30) > 3 || Math.abs(b1.width - b0.width) > 2) throw new Error(`move: ${JSON.stringify([b0, b1])}`)
  const h = box.locator('[data-handle="se"]')
  const hb = await h.boundingBox()
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2)
  await page.mouse.down()
  await page.mouse.move(hb.x + 20, hb.y + 10, { steps: 5 })
  await page.mouse.up()
  const b2 = await box.boundingBox()
  if (b2.width <= b1.width || b2.height <= b1.height) throw new Error(`resize: ${JSON.stringify([b1, b2])}`)
  // put it back to the detection
  await page.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2)
  await page.mouse.down()
  await page.mouse.move(b2.x + b2.width / 2 - 30, b2.y + b2.height / 2 + 6, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.press("Shift+ArrowLeft")
  await shot("04-adjusted", false)
})

await step("save stores the boxes; the thumbnail shows them", async () => {
  await page.getByRole("button", { name: /^Save$/ }).click()
  await waitText("Field boxes saved")
  await page.keyboard.press("Escape")
  await page.waitForTimeout(400)
  const t = await body()
  if (!/boxes/.test(t)) throw new Error("no 'boxes' badge on the thumbnail")
})

await step("detect and save the other reference images", async () => {
  for (const i of [1, 2]) {
    await openEditor(i)
    await page.getByRole("button", { name: /^Detect$/ }).click()
    await waitRe(/Found all \d+ fields|Found \d+ of \d+ fields/)
    await page.getByRole("button", { name: /^Save$/ }).click()
    await waitText("Field boxes saved")
    await page.keyboard.press("Escape")
    await page.waitForTimeout(300)
  }
  const n = await page.locator("button[title]").filter({ hasText: "boxes" }).count()
  if (n !== 3) throw new Error(`expected 3 references with boxes, got ${n}`)
  await shot("05-references")
})

await step("the card's layout tab points to the reference boxes", async () => {
  await go(`/cards/${FAMILY}`)
  await page.getByRole("tab", { name: "Field layout" }).click()
  await waitText("have their own field boxes")
  await shot("06-card-layout-tab")
})

await step("with the reference boxes the card is accepted and the name read from its box", async () => {
  await validate()
  if (!/Card accepted automatically/.test(await body())) throw new Error("not accepted")
  await shot("07-after")
  await page.getByRole("tab", { name: "Result" }).click()
  await page.waitForTimeout(400)
  const t = await body()
  if (!/layout box/.test(t) || !/ref boxes/.test(t)) throw new Error("source/layout not shown in the result")
  await shot("08-result-fields")
})

await step("use card layout removes a reference's boxes", async () => {
  await openEditor(0)
  await page.getByRole("button", { name: /Use card layout/ }).first().click()
  await page.getByRole("alertdialog").or(page.getByRole("dialog").last()).getByRole("button", { name: /Use card layout/ }).last().click()
  await waitText("uses the card's boxes again")
  await page.keyboard.press("Escape")
  await page.waitForTimeout(300)
  await page.keyboard.press("Escape")
  const n = await page.locator("button[title]").filter({ hasText: "boxes" }).count()
  if (n !== 2) throw new Error(`expected 2 references with boxes, got ${n}`)
})

await step("no page errors", async () => {
  if (pageErrors.length) throw new Error(pageErrors.join(" | "))
})

await browser.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length ? 1 : 0)
