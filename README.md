# Card Agent Console — enterprise edition

Web console for the **card-agent-enterprise** API (API v1). It works with result schema 2.0 (`feature/qdrant-platform`) and with schema 2.1 two-sided cards (`feature/two-sided-cards`: front and back photos in one validation). It gives operations, review and platform teams a screen for every operation the service exposes. Those operations are validating cards (with a live step-by-step trace), managing card programmes and their reference images, the human review queue, run history, statistics, runtime decision thresholds, accuracy evaluations, Git registry sync, and health.

It is a thin, typed client: every decision is made by the server. Nothing is simulated in the browser.

![Live validation](docs/screenshots/validate-live.jpg)

| Documentation | |
|---|---|
| [docs/PLATFORM.md](docs/PLATFORM.md) | How the console was built and verified, the architecture, how each API endpoint maps to a screen, the operating procedures, and the security model |
| Backend API reference | `docs/API.md` in card-agent-enterprise, and OpenAPI at `/docs` on the server |

## What it covers

| Area | Screens | API |
|---|---|---|
| Validation | Live validation with **one photo, front and back, or two photos of unknown sides** (SSE timeline with per-photo evidence, straightened photos with field regions per side, JSON); batch validation that pairs `*_front`/`*_back` files | `POST /v1/cards/validate`, `/validate/stream`, `GET /v1/pipeline/steps` |
| Card programmes | List; detail with YAML editor (live schema lint), form editor with **sides** (front only or front + back, per-side required/optional), **field-layout editor per side drawn on a real reference image**, reference images per variant and side, delete; onboarding wizard; YAML import | `/v1/cards…` (GET, PUT JSON/YAML, DELETE, references upload/list/image/delete, `force` for Git-owned cards) |
| Registry | Loaded version and counts, Git sync (prune / re-embed), reload | `/v1/registry`, `/sync`, `/reload` |
| Review | Review queue with keyboard navigation; accept/reject with corrected identification and fields; enrol the photo(s) as references, choosing each photo's side | `GET /v1/review`, `POST /v1/runs/{id}/review` |
| Runs | History with filters and cursor paging; run detail (photo, result, review, JSON); re-validate with current settings; delete; prune | `/v1/runs…` |
| Overview | KPIs, decisions per day, outcomes by programme, top reasons, review load, platform state | `GET /v1/stats`, `/health/ready` |
| Decision settings | Every tunable threshold/weight with defaults and overrides, a merge-patch diff, **what-if evaluation before applying**, reset per section or all | `GET/PATCH/DELETE /v1/settings` |
| Evaluations | Sets (zip upload or built from reviewed runs), runs with live progress, report (gate, precision, agreement, field accuracy, confusion matrix, per-photo rows), comparison with an earlier run | `/v1/evaluation-sets…`, `/v1/evaluations…` |
| System | Readiness, connection, pipeline definition, Prometheus metrics | `/health/live`, `/health/ready`, `/metrics` |

## Two-sided cards (schema 2.1)

Some programmes print data on both sides. Against a 2.1 server the console can:

- **Validate** one photo (unchanged, field `image`), the front and the back (`front` + `back`), or two photos whose sides are unknown (`images`). A rejected `SIDE_REQUIRED:<side>` result offers **Add a photo of the back/front** and re-validates both. If the labels were swapped, the result says "side corrected".
- **Explain** each photo: quality, OCR and embedding per photo in the timeline, the side each field was read from, and the fields that could not be read because their side was not photographed.
- **Define** sides on a programme, assign each field to a side, draw regions on each side's reference image, and manage reference images per side (`missing_references` is shown as a warning).
- **Review** two-photo runs: both photos are shown, and the reviewer chooses which side each photo is enrolled as (`photo_sides`).
- **Evaluate** two-photo cases (`files` in `manifest.json`) and tune `scoring.sides_mismatch_geometry`.

Everything stays backward compatible. One-sided programmes, one-photo validation and their YAML are unchanged, and the console still works against a 2.0 server; the 23-step e2e suite passes against both. Details: [docs/PLATFORM.md §11](docs/PLATFORM.md#11-two-sided-cards-schema-21).

![Front and back validation](docs/screenshots/two-sided/01-front-back-accept.png)

## Field boxes per reference image (API branch `feature/ai-field-layout`, or `feature/field-layout` without AI)

The agent reads each field from the OCR lines that fall inside the field's box, and each reference image can have **its own boxes**, so a print run that puts the name or expiry elsewhere needs new boxes, not a new programme. In the console:

- **Reference images → open an image → Field layout.** The image is shown in the card frame with every field's box: dashed = the card definition's box, solid = this image's own. **Detect** reads the image with OCR and places each field on the text matching its format (or following its label); drag a box to move it, drag a corner to resize, drag on the image to draw the selected field's box, arrow keys to nudge (Shift resizes). **Save** stores the boxes; **Use card layout** removes them; the ↶ button on a field returns just that field to the card's box. Nothing is stored until you save.
- Thumbnails of images with their own boxes carry a **boxes** badge; the programme's *Field layout* tab lists them.
- **Results** say where each value was read: *layout box*, *box crop OCR*, *next to label*, *anywhere on card* or *vision model*, with **ref boxes** when the image's own boxes were used. The straightened card draws the box each value came from.

Against a server without per-reference boxes, the Field layout button is hidden and everything else is unchanged.

| Card definition's boxes: the name is printed elsewhere | After **Detect** |
|---|---|
| ![card boxes](docs/screenshots/field-layout/01-card-boxes.png) | ![detected](docs/screenshots/field-layout/02-detected.png) |

## Custom rules (API branch `feature/ai-field-layout`)

Checks on the finished result, after the pipeline has decided and before the result is stored and returned. Each programme has its own rules; rules under **All programmes** are shared. A failed rule makes the result REJECT or REVIEW; rules never loosen a decision, and the pipeline's own decision is always returned too (`custom_rules.pipeline`).

- **Quality → Custom rules** (admin): on/off switch; programmes on the left (All programmes + each programme with a summary such as "1 own · 2 of 3 shared"). For a programme: its own rules (switch, edit, delete), a **Rules on** switch, the shared rules with a switch per programme, **Copy rules…** from another programme (added switched off, or replace) and **Add rule**. The rule dialog: card value (programme, variant, country, issuer, a field, field values, confidence), condition, compare with a request parameter (or **+ New parameter…**) or a fixed value, what to do when the parameter is not sent or the value can't be read, the outcome, reason code and message, and a "Reads as" sentence. **Test on a run** checks a stored run against the saved rules without changing anything.
- **Custom rules → Request parameters** (admin): one list shared by every programme. Add, edit (renaming updates the rules using it) or delete (its rules are switched off) parameters of type text, number, date, list or JSON; a ready-to-copy example request.
- **Validate a card → Expected card (optional):** one input per parameter, sent under its name (programme and variant parameters get a list, dates a date picker, JSON a text area).
- **Results:** the headline says "Changed by custom rules · pipeline decided ACCEPT" when the rules changed the decision; the Result tab has a **Custom rules** panel: the rules used (the recognised programme, or All programmes when no card was recognised) and every check with its scope (shared or the programme), expected, got, reason and outcome.

| | |
|---|---|
| ![Rules by programme](docs/screenshots/custom-rules/01-rules-by-programme.png) | ![Rule dialog](docs/screenshots/custom-rules/02-rule-dialog.png) |
| ![Request parameters](docs/screenshots/custom-rules/03-parameters.png) | ![Result](docs/screenshots/custom-rules/04-result.png) |

## Quick start (development)

```bash
npm ci
CARD_AGENT_API=http://127.0.0.1:8080 npm run dev     # Vite proxies /v1, /health, /metrics → API (same origin, no CORS)
```
Open http://localhost:5173. Validation works without credentials. Click **Sign in** and enter the server's `CARDAGENT_API__ADMIN_TOKEN` for everything else.

Running the backend locally with demo data:
```bash
# in card-agent-enterprise (feature/qdrant-platform), see its README
export CARDAGENT_EMBEDDER__KIND=classic CARDAGENT_API__ADMIN_TOKEN=dev-admin-token CARDAGENT_QDRANT__PATH=./data/qdrant
python -m uvicorn cardagent.api.app:app --port 8080
# in this repo: two synthetic programmes, references, sample photos, runs, reviews, an evaluation set
python3 scripts/seed_demo.py --enterprise ../card-agent-enterprise --token dev-admin-token --out samples
```
`seed_demo.py` uses the backend's own synthetic test cards. Never point it at production.

## AI classification and API keys (server schema 2.2)

**Admin → AI & API keys** (`#/ai`) manages two things on the server:

- **AI classification.** Switch it on or off. Set the self-hosted model's endpoint, model name and secret key; the key is write-only and only its last 4 characters are shown. Set the mode (tie-break or weighted signal) and thresholds. **Test connection** checks the form as typed, before saving. Validation results show what the AI did, under *Programme candidates*.
- **OCR + AI** (API branch `feature/ai-field-layout`). Its own switch, on the same connection (AI classification can stay off); only OCR text is sent. Added on top of the pipeline: fields the marked field box could not read are read by the model from the full-card OCR text, in the field's format (checked against the format, a minimum confidence and, by default, the OCR text); when classification cannot recognise the card, the model names the card type from the OCR text and the card goes to review (`AI_CARD_TYPE`). Results show *AI from OCR text* as the field source and a note under *Extracted fields*.
- **Result message.** Every result with a reason has a `message` built from all its reasons, shown under the decision, worded for the status: REJECT *"The card could not be accepted: …"*, REVIEW *"The card needs a manual check: … Our team will check it and you will be informed of the result."*; no reasons, no message. Switch *AI writes it* on and the model writes it from the reasons and the status instead. Up to 5 languages, the first is the main one (`message`); all are in `messages` and shown as tabs, right to left for Arabic and Urdu. English and Arabic are built in without AI; other languages need the model. A caller can ask for others with `message_lang=ar` (or `ar,en`). Tone, maximum length and "say what to do next" are set on the card; *Try it…* takes a status (Rejected / Sent to review).
- **Request settings** (OCR + AI and Result message, each its own): model override, temperature, top_p, top_k, seed, max tokens, JSON mode, timeout and the instructions (system prompt), with the part the server always adds shown read-only. *Recommended settings* fills in the recommended values; *Try it…* sends one request with the settings on the card, saved or not, and shows the answer, how it would be used, the request sent and the raw answer. Nothing is stored.
- **API keys for validation.** Create a key (shown once), revoke it, and switch "Require a key" on or off.

An operator without the admin token can enter an API key in the sign-in dialog (*API key, validation only*). It is sent as `X-API-Key`. Server side: card-agent-enterprise `docs/AI_CLASSIFICATION.md` and `docs/API.md` §9.

| | |
|---|---|
| ![OCR + AI settings](docs/screenshots/ai-fields/01-settings.png) | ![Card type by OCR + AI in a result](docs/screenshots/ai-fields/02-result.png) |
| ![Message of a rejected card in three languages](docs/screenshots/ai-fields/03-message.png) | ![Request settings](docs/screenshots/ai-fields/04-request-settings.png) |
| ![Try OCR + AI](docs/screenshots/ai-fields/05-try-ocr.png) | ![Try the result message](docs/screenshots/ai-fields/06-try-message.png) |
| ![Message of a card sent to review](docs/screenshots/ai-fields/07-review-message.png) | |

### Card straightening (API branch `feature/ai-field-layout`)

Stage 2 finds the card's outline and corrects the perspective before the full-card OCR. **Decision settings → Normalise → straighten** switches it on or off for all traffic (`normalise.straighten`, default on). On **Validate a card**, *Straighten the card* (Setting / On / Off) overrides it for one request (`straighten=true|false`). Off = the photo is used as taken, for clients that send photos already cropped to the card. Results show it under *Straightened*: `yes (colour|edges)`, `already cropped — whole photo used`, `no outline — whole photo used` or `off — photo used as taken`; the *Normalise* stage says the same.

| | | |
|---|---|---|
| ![Straightening setting](docs/screenshots/straighten/01-setting.png) | ![Off for one request](docs/screenshots/straighten/02-request-off.png) | ![Dark card on a dark screen, straightened and read](docs/screenshots/straighten/03-dark-card.png) |

## Production deployment

```bash
docker build -f deploy/Dockerfile -t card-agent-console:1.0.0 --build-arg VITE_API_BASE=http://<api-server>:8080 .
docker run -d --name card-agent-console --restart unless-stopped -p 8081:8080 card-agent-console:1.0.0
```
The image serves the static build with Node (`serve`) on port 8080. The browser calls the API directly:

- `VITE_API_BASE` is the API address **as the users' browsers reach it**. It is built into the bundle: rebuild the image when it changes.
- The API must list the console's address in `api.cors_origins` (`CARDAGENT_API__CORS_ORIGINS='["http://<console-server>:8081"]'`), exactly as in the address bar, without a trailing `/`.
- `serve` does not send the security headers (Content-Security-Policy, `X-Frame-Options`, …) that the earlier nginx image sent. Add them, and TLS, in the gateway or reverse proxy in front of the console.

With Compose, from this repo: set `CARD_AGENT_API_URL` in `deploy/.env` and run `docker compose -f deploy/docker-compose.yml up -d --build` (settings are listed in that file).

API and console together, from ready-made images: `docs/DEPLOY_DOCKER.md` in card-agent-enterprise (branch `feature/docker-images`).

If a screen says **"The API address returned a web page instead of the card-agent API"**, the console was built without the right `VITE_API_BASE`, or the API base URL in the sign-in dialog is wrong. The sign-in dialog can override the built-in address in that browser.

## Quality gates

```bash
npm run typecheck   # TypeScript, strict
npm run lint        # oxlint
npm test            # vitest: field-box geometry, SSE parser, card schema mirror (incl. sides), front/back file pairing, PII masking, error mapping, metrics parser
npm run build
CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=samples npm run e2e             # 23 end-to-end steps, real browser + real API (2.0 or 2.1 server)
CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=samples npm run e2e:two-sided   # 16 two-sided steps (2.1 server)
CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... PHOTO=photo.jpg FAMILY=ae.delta npm run e2e:field-layout   # 11 steps: detect, drag, save, validate (field-layout server)
CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=samples npm run e2e:custom-rules   # 14 steps: rules by programme, parameters, rule dialog, copy, Validate inputs, test on a run
CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=samples AI_ENDPOINT=http://127.0.0.1:8099/v1 npm run e2e:ai-fields   # 15 steps: OCR + AI on/off, request settings, Try it, card type when classification fails, result message in several languages, for a reject and a review (AI_ENDPOINT: a private, e.g. fake, OpenAI-compatible server)
CONSOLE_URL=http://localhost:5173 ADMIN_TOKEN=... SAMPLES=samples FAZAA_PHOTO=../card-agent-enterprise/tests/data/fazaa_sample_on_screen.jpg npm run e2e:straighten   # 8 steps: setting on/off, per-request override, a dark card on a dark screen
```

## Project layout

```
src/api/          client.ts (fetch, token, errors, SSE POST) · sse.ts · endpoints.ts (one fn per operation) · queries.ts (TanStack Query) · types.ts
src/auth/         connection.tsx — base URL, admin token storage, role detection, preferences
src/components/   app-shell (nav, health, Ctrl K palette) · pipeline (live trace, per-photo detail) · photos (per-photo panel, side badges) · card-editor (YAML / form / ROI editor) · reference-manager · review-panel · result-view · common · ui/ (shadcn/ui, Radix)
src/lib/          card-schema.ts (zod mirror of registry/models.py, incl. sides) · pairing.ts (front/back file pairing) · format.ts · use-validation-stream.ts · use-save-card.ts
src/pages/        overview, validate, review, runs, run-detail, cards, card-detail, card-new, registry, settings, ai, evaluations, evaluation-set, evaluation-detail, system
deploy/           Dockerfile (Node), docker-compose.yml, nginx.conf.template (earlier image, not used by the Dockerfile)
e2e/              console.e2e.mjs, two-sided.e2e.mjs (Playwright, real API)
scripts/          seed_demo.py
docs/             PLATFORM.md, screenshots/
```

Tech stack: React 19 · TypeScript · Vite · Tailwind CSS v4 · shadcn/ui (Radix) · TanStack Query · React Router · CodeMirror 6 · Recharts · zod.
