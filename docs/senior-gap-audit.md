# Senior gap audit: NetClear

2026-12-18 · Stage assumed: Hackathon MVP / public demo live on Vercel (`https://netclear.vercel.app`) with local `fnn v0.10.1` Testnet execution, no real customer money or accounts yet · Read fully: `src/netting.mjs`, `src/fiber.mjs`, `src/coordinator.mjs`, `src/server.mjs`, `public/dashboard.html`, `public/dashboard.js`, `public/landing.js`, `package.json`, `vercel.json`; scanned quantitatively: `public/styles.css`, `public/dashboard.css`, `public/index.html`, `test/*.test.mjs`; live-probed `https://netclear.vercel.app` and ran `npm test` (`76/76` passing, exit `0`).

> This is a gap-finding self-check, not an assurance audit. Closing these gaps brings the app close to what a senior engineer and designer would build; it doesn't certify that it is secure, production-ready or well designed.

---

## Verdict

**Senior Engineer:** The core domain logic is unusually strong for a hackathon build — exact integer-cent netting, CSPRNG preimage verification with `crypto.timingSafeEqual`, honest `live_testnet` vs `local_protocol_sim` mode separation, and 76 fast tests including 50 property-based fuzz graphs. What holds it back from a senior ship is the web/runtime shell around that core: untrusted invoice fields are injected straight into `innerHTML` (stored DOM XSS), all clearing state and preimage secrets live in ephemeral serverless RAM, Fiber RPC calls have no timeout, and dashboard mutations lack error/loading guards.

**Senior Product Designer:** The visual direction is cohesive and avoids the usual AI SaaS template look — bespoke SVGs, tabular numbers, restrained dark-obsidian dashboard, and clear B2B workflow tabs. The gaps are operational craft and consistency: the CSV upload button is unreachable by keyboard (`display:none` file input inside a non-focusable `<label>`), destructive actions (`Remove`, `Cancel & refund all`) fire immediately with no confirmation or loading feedback, and the CSS layer shows prompt-by-prompt drift (`22` font sizes, `12` border radii, and `83` inline styles on the landing page, plus duplicated tokens across two stylesheets).

**Engineering: 5/10 · Design: 5/10**

*(Both overall scores are capped at 5 by one Critical / blocking finding each — DOM XSS in Engineering, keyboard-blocked CSV upload in Design. Closing the top 6 items below lifts Engineering to ~7.5/10 and Design to ~7.5/10 for an MVP.)*

| Engineering area | Score | One-line reason |
|---|---:|---|
| 1. Security and access control | 4 | Open Critical DOM XSS via unescaped `innerHTML`; wildcard CORS (`*`) and no security headers; no auth (expected for public demo, blocks real users). |
| 2. Data model and integrity | 5 | Integer-cent math and conservation invariants are airtight, but all invoices, cycles, and preimages live in ephemeral process RAM (lost on serverless cold start/scale-out). |
| 3. Architecture and boundaries | 8 | Clean, zero-dependency, boringly readable module split (`netting`, `fiber`, `coordinator`, `server`); minor dead data files (`data/*.json`). |
| 4. Error handling and resilience | 5 | `FiberRpcClient.rpc()` has no fetch timeout; partial failure mid-`settleCycle()` loop leaves mixed leg states; dashboard `fetch()` calls lack `try/catch` and ignore `res.ok` in two places. |
| 5. Testing and verification | 8 | 76/76 passing tests (`exit 0`) covering fuzz invariants, wire payloads, CSV/FX, and HTTP E2E; no GitHub Actions CI workflow enforcing them on push. |
| 6. Code hygiene and consistency | 7 | Zero `TODO`/`FIXME`, single `console.log`, clean commit history; minor dead files (`data/fx-cache.json`, `data/presets.json`) and inconsistent `fetch` error handling. |
| 7. Performance | 8 | Sub-second netting, `<10ms` FX fallback, zero external npm bloat; `settleCycle` and `lockAllLegs` await legs sequentially rather than safely batching where independent. |
| 8. Operations and delivery | 6 | Auto-deployed on Vercel and live-verified; no CI gate, no error tracking, no `.env.example`, and stateful in-memory API running on stateless serverless containers. |
| 9. Dependencies and configuration | 8 | Zero third-party npm dependencies (zero supply-chain CVEs); env vars (`FIBER_RPC_URL`, `SHANNONS_PER_CENT`) are read raw without startup validation. |
| 10. Docs and developer experience | 8 | Clear `README.md`, `JUDGES.md`, `AUDIT.md`, `docs/TESTNET_PROOF.md`; missing `.env.example` for the 5 env vars used in code. |
| 11. Product and scope judgement | 8 | Tight focus on one real B2B clearing loop with zero dead tabs or "coming soon" stubs. |

| Design and UX area | Score | One-line reason |
|---|---:|---|
| 1. Hierarchy and layout | 7 | Clean 4-tab sidebar and clear KPIs; Open invoices screen has two competing primary buttons (`Start clearing run` and `Add to ledger`). |
| 2. Typography | 6 | Good font pairing (`DM Sans` + `Inter`) and tabular numerals (`tnum`), but `public/styles.css` drifts across 22 distinct `font-size` values. |
| 3. Colour, contrast and theming | 7 | Cohesive obsidian/mint/daylight palette; 12 raw hex and 36 raw `rgba` values sit outside `:root` in `styles.css`. |
| 4. Component consistency | 5 | Dynamically rendered table buttons in `dashboard.js` use inline `style="height:26px;..."` instead of shared CSS variants; `12` distinct border radii in `styles.css`. |
| 5. Navigation and information architecture | 8 | Clear task-oriented tabs (`Open invoices`, `Active clearing`, `Settlement history`, `Fiber node`) with active state and matching headers. |
| 6. Core flows and feedback | 5 | Main clearing flow is fast, but destructive actions (`Remove`, `Cancel & refund all`) have no confirmation/undo, and buttons show no pending/loading state. |
| 7. Forms and input | 7 | Visible `<label for="...">` on every field and sensible types; hardcoded `value="2026-12-25"` due date and no submit-disable guard against double-clicks. |
| 8. States: loading, empty, error, success | 6 | Empty states are helpful, but there are no loading indicators on async mutations and failed network calls fail silently in `dashboard.js`. |
| 9. Accessibility | 4 | CSV upload (`<input type="file" style="display:none">` inside `<label>`) cannot be reached by keyboard; `dashboard.css` lacks `prefers-reduced-motion`; tabs lack `aria-controls`/arrow-key support. |
| 10. Responsive and mobile | 7 | Zero horizontal overflow at `390×844` and working mobile drawer; table action buttons (`26px`–`28px` height) are small for touch targets. |
| 11. Copy and microcopy | 8 | Plain, specific B2B copy (`Release preimage & settle all`), zero AI buzzwords (`0` hits for `seamlessly`/`unlock`/`elevate`), honest mode labels. |

---

## Fix first

1. **[Engineering · Critical · Effort S] Escape all user data before rendering in `public/dashboard.js` (DOM XSS)**
   - **What's wrong:** `inv.from`, `inv.to`, `inv.id`, `leg.from`, `leg.to`, `e.detail`, and `c.title` are interpolated raw into `innerHTML`.
   - **Why a senior cares:** Anyone pasting `<img src=x onerror=alert(1)>` into an invoice form or CSV executes arbitrary JS in the clearing operator's browser.
   - **Evidence:** `public/dashboard.js:113-124`, `182`, `228-233`, `241-257`, `361-374`.
   - **Fix:** Add a 5-line `escapeHtml(str)` helper (or build rows with `document.createElement` + `textContent`) and wrap every dynamic value before insertion.

2. **[Design · Critical · Effort S] Make CSV upload keyboard-accessible (`public/dashboard.html`)**
   - **What's wrong:** `<input type="file" id="csvFileInput" style="display:none;">` inside a `<label>` cannot be focused or activated with Tab/Enter/Space.
   - **Why a senior cares:** Blocks a core workflow (CSV import) for keyboard-only and screen-reader users (WCAG 2.1.1).
   - **Evidence:** `public/dashboard.html:123-126`.
   - **Fix:** Replace `<label>` with a real `<button type="button" id="btnUploadCsv" class="btn btn-secondary">Upload CSV</button>` that triggers `document.getElementById('csvFileInput').click()`, or use `.sr-only` with `:focus-within` ring.

3. **[Engineering · High · Effort S] Add `AbortSignal.timeout` to `FiberRpcClient.rpc()` and error/loading guards to `dashboard.js`**
   - **What's wrong:** `src/fiber.mjs:26` has no network timeout on `fetch()`, and `public/dashboard.js` has no `try/catch`, no in-flight button disable, and ignores `res.ok` on `DELETE /api/invoices/:id` (`:128`) and `POST /api/invoices/load-ring` (`:467`).
   - **Why a senior cares:** A stalled Fiber node hangs requests indefinitely, and a double-click or network drop in the dashboard produces duplicate runs or silent failures.
   - **Evidence:** `src/fiber.mjs:25-35`; `public/dashboard.js:76-81, 127-130, 272-336, 442-491`.
   - **Fix:** Pass `signal: AbortSignal.timeout(8000)` in `FiberRpcClient.rpc()`; wrap dashboard fetches in one `apiRequest(url, opts)` helper with `try/catch`, `res.ok` checking, and a button-busy helper.

4. **[Design · High · Effort S] Add confirmation on `Cancel & refund all` and remove competing primary button**
   - **What's wrong:** Clicking `Cancel & refund all ($0 fee)` destroys the clearing preimage immediately with no confirmation; Open invoices shows two equal `btn-primary` buttons (`Start clearing run` and `Add to ledger`).
   - **Why a senior cares:** Irreversible actions need friction; every screen needs one clear primary action.
   - **Evidence:** `public/dashboard.html:87, 176, 196`; `public/dashboard.js:324-336`.
   - **Fix:** Require a quick inline confirm step (or `window.confirm` for MVP) before rollback; demote `Add to ledger` to `btn-secondary` so `Start clearing run` owns the primary visual weight.

5. **[Engineering · High · Effort M] Persist clearing state outside serverless RAM (before real users)**
   - **What's wrong:** `openInvoices`, `coordinator.cycles`, and `coordinator._secrets` live in Node process memory.
   - **Why a senior cares:** On Vercel serverless, a cold start or second instance loses open invoices and held preimages mid-cycle.
   - **Evidence:** `src/server.mjs:74`; `src/coordinator.mjs:11-12`.
   - **Fix:** Back `openInvoices` and `cycles` with Postgres/Upstash Redis (and encrypt `_secrets` with a KMS/env key) before onboarding external SMEs. *(Acceptable to defer for the hackathon demo if documented clearly, which `README.md` partially does.)*

6. **[Engineering · Medium · Effort S] Add `.github/workflows/ci.yml`, `.env.example`, security headers, and remove dead `data/*.json`**
   - **What's wrong:** No CI runs `npm test` automatically; 5 env vars have no `.env.example`; no `X-Content-Type-Options`/`X-Frame-Options` headers; `data/fx-cache.json` and `data/presets.json` are unused after migrating to `src/*-data.mjs`.
   - **Evidence:** Repo root (no `.github/workflows/`, no `.env.example`); `src/server.mjs:31,38`; `data/fx-cache.json`, `data/presets.json`.
   - **Fix:** Add a 15-line GitHub Actions workflow running `npm test`, add `.env.example`, set baseline security headers in `vercel.json`/`src/server.mjs`, and delete unused `data/*.json` (or document them as fixtures).

---

## Engineering findings

### 1. Security and access control
- **Critical · Effort S · Stored/Reflected DOM XSS in dashboard tables and SVG graph**
  - **Evidence:** `public/dashboard.js:113-124` (`inv.id`, `inv.from`, `inv.to`), `182` (`short`), `228-233` (`e.event`, `e.detail`), `241-257` (`leg.from`, `leg.to`), `361-374` (`c.title`) interpolated directly into `innerHTML`.
  - **Fix:** Escape HTML entities via `escapeHtml()` or construct DOM nodes using `textContent`.
- **High · Effort M · No authentication, ownership checks, or rate limiting on mutating routes**
  - **Evidence:** `src/server.mjs:80-224` — all `POST`/`DELETE` routes are public and unthrottled; `src/server.mjs:40` sets `access-control-allow-origin: *`.
  - **Fix:** Fine for a public hackathon demo, but before real SMEs, restrict CORS to the app origin, require authenticated sessions with tenant-scoped ownership checks, and rate-limit cycle creation.
- **Medium · Effort S · Missing HTTP security headers**
  - **Evidence:** `src/server.mjs:31,38` and `vercel.json` omit `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, and `Content-Security-Policy`.
  - **Fix:** Add a `headers` block in `vercel.json` and mirror in `src/server.mjs`.

### 2. Data model and integrity
- **High · Effort M · Ephemeral in-memory state on stateless serverless deployment**
  - **Evidence:** `src/server.mjs:74` (`let openInvoices`), `src/coordinator.mjs:11-12` (`this.cycles = new Map()`, `this._secrets = new Map()`).
  - **Fix:** Move invoices and cycles to durable storage (Postgres/Redis) with transactional state updates before production use.
- **Medium · Effort M · Partial failure inside `settleCycle()` loop**
  - **Evidence:** `src/coordinator.mjs:141-149` awaits `this.fiber.settleInvoice(...)` per leg in a sequential `for` loop. If leg 1 settles (`Paid`) and leg 2 fails on RPC, the cycle stays in `ACCEPTED` with mixed leg states and no `SETTLING` recovery state.
  - **Fix:** Transition cycle to `SETTLING` before the loop, record per-leg settlement idempotently, and allow retrying `settleCycle()` on remaining `Received` legs.

### 3. Architecture and boundaries
- **Low · Tell · Effort S · Dead JSON files left behind after ESM migration**
  - **Evidence:** `data/fx-cache.json` and `data/presets.json` are no longer imported anywhere in `src/` (replaced by `src/fx-fallback.mjs` and `src/presets-data.mjs` for Vercel).
  - **Fix:** Delete `data/fx-cache.json` and `data/presets.json` so there is one source of truth.

### 4. Error handling and resilience
- **High · Effort S · No network timeout on `FiberRpcClient.rpc()`**
  - **Evidence:** `src/fiber.mjs:26` calls `fetch(targetUrl, ...)` with no `signal: AbortSignal.timeout(...)`, whereas `src/fx.mjs:18` uses `AbortSignal.timeout(3500)`.
  - **Fix:** Add `signal: AbortSignal.timeout(8000)` to `FiberRpcClient.rpc()`.
- **Medium · Tell · Effort S · Unhandled `fetch()` errors and ignored `res.ok` in `public/dashboard.js` and `public/landing.js`**
  - **Evidence:** `public/dashboard.js:77, 128, 278, 296, 310, 326, 339, 396-398, 452, 467, 481` have zero `try/catch`; lines `128` and `467` never check `res.ok`. `public/landing.js:142-214` also omits `try/catch` and `res.ok` checks on button clicks.
  - **Fix:** Route all client calls through a single `apiFetch(url, opts)` wrapper that checks `res.ok` and surfaces a clear banner message on network/server failure.
- **Medium · Effort S · Broad string-matching HTTP status mapper in `src/server.mjs`**
  - **Evidence:** `src/server.mjs:232` infers `404` vs `400` vs `500` by regex-matching `err.message`.
  - **Fix:** Throw a tiny typed error (e.g., `HttpError(status, message)`) so unexpected internal errors containing the word `"invalid"` or `"must"` aren't misclassified as `400`.

### 5. Testing and verification
- **Medium · Effort S · No CI workflow enforcing tests on push/PR**
  - **Evidence:** No `.github/workflows/` directory exists in the repo.
  - **Fix:** Add `.github/workflows/ci.yml` running `npm test` on Node 22 on every push and PR.

### 6. Code hygiene and consistency
- **Low · Tell · Effort S · Narrating / meta-prompt comments in frontend files**
  - **Evidence:** `public/dashboard.js:1` (`// NetClear — Real Usable B2B SME Invoice Clearing Workflow (Zero Sandbox / Zero Mock)`), `public/dashboard.html:15, 91, 182, 254, 285` (`REAL AP/AR LEDGER`, `REAL MULTI-PARTY SETTLEMENT ROOM`).
  - **Fix:** Replace prompt-echo comments with plain section names (or remove them).

### 7. Performance
- **Low · Effort S · Sequential RPC `await` inside `createCycle` and `lockAllLegs`**
  - **Evidence:** `src/coordinator.mjs:27-46` and `120-122` await each leg sequentially; acceptable for 3–5 legs on local `fnn`, will add latency on 20+ leg rings.

### 8. Operations and delivery
- **Medium · Effort S · No error tracking or structured server logs**
  - **Evidence:** `src/server.mjs:230-234` returns `{ error: msg }` to the client without logging `500` stack traces to `stderr` for Vercel Runtime Logs.
  - **Fix:** `console.error(err)` on `status === 500` in `src/server.mjs:232`.

### 9. Dependencies and configuration
- **Low · Effort S · Raw `process.env` reads without startup validation**
  - **Evidence:** `src/fiber.mjs:4, 185-190` reads `SHANNONS_PER_CENT` (`BigInt(...)` crashes with an unclear `SyntaxError` if malformed) and `FIBER_RPC_URL` (no URL format check).
  - **Fix:** Validate `FIBER_RPC_URL` with `new URL(...)` and `SHANNONS_PER_CENT` with `/^\d+$/` at startup.

### 10. Docs and developer experience
- **Medium · Effort S · Missing `.env.example`**
  - **Evidence:** Code reads 5 env vars (`PORT`, `FIBER_RPC_URL`, `FIBER_PAYER_RPC_URL`, `FIBER_CURRENCY`, `SHANNONS_PER_CENT`), but no `.env.example` exists in the repo.
  - **Fix:** Add `.env.example` with commented defaults for both `local_protocol_sim` and `live_testnet`.

### 11. Product and scope judgement
- No blocking gaps — scope is tight and every tab is functional.

---

## Design and UX findings

### 1. Hierarchy and layout
- **Medium · Effort S · Two primary buttons competing on the Open invoices screen**
  - **Evidence:** `public/dashboard.html:87` (`Start clearing run`, `.btn-primary`) and `public/dashboard.html:176` (`Add to ledger`, `.btn-primary`) appear simultaneously above the fold.
  - **Fix:** Make `Add to ledger` `.btn-secondary` so `Start clearing run` is the unmistakable primary CTA.

### 2. Typography
- **Medium · Tell · Effort M · Ad hoc font-size proliferation on the landing page**
  - **Evidence:** `public/styles.css` declares **22 distinct `font-size` values** (mixing CSS variables with raw `11px`, `12px`, `12.5px`, `13px`, `13.5px`, `14px`, `15px`, `15.5px`, `16px`, `34px`, `36px`, `38px`).
  - **Fix:** Collapse to 6–7 named `--text-*` tokens shared across both pages.

### 3. Colour, contrast and theming
- **Medium · Tell · Effort S · Raw hex and `rgba()` values bypassing CSS tokens**
  - **Evidence:** `public/styles.css` has **12 raw hex** and **36 raw `rgba()`** values outside `:root`; `public/dashboard.css` has **4 raw hex** and **5 raw `rgba()`** values outside `:root` and duplicates the `:root` palette instead of sharing a `tokens.css`.
  - **Fix:** Extract shared colour/type/radius tokens into `public/tokens.css` and replace raw hex values.

### 4. Component consistency
- **Medium · Tell · Effort S · Inline-styled table buttons bypassing button variants + 12 border radii**
  - **Evidence:** `public/dashboard.js:121, 250, 253, 370, 371` inject `style="height:26px;padding:0 10px;font-size:12px;"`; `public/index.html` contains **83 inline `style="..."`** attributes; `public/styles.css` uses **12 distinct `border-radius` values** (`8px`, `10px`, `12px`, `14px`, `18px`, `20px`, `22px`, `26px`, `50%`, `999px`, `9999px`, `10px 10px 0 0`).
  - **Fix:** Add `.btn-sm` in `dashboard.css`, remove inline button styles in `dashboard.js`, and snap radii to 4 tokens (`6px`, `10px`, `16px`, `999px`).

### 6. Core flows and feedback
- **High · Effort S · Destructive actions execute immediately without confirmation**
  - **Evidence:** `public/dashboard.js:324-336` (`Cancel & refund all ($0 fee)` destroys the cycle preimage on single click) and `public/dashboard.js:127-130` (`Remove` deletes an invoice with no undo).
  - **Fix:** Add a confirmation step on `Cancel & refund all` and a lightweight undo or confirm on invoice removal.

### 7. Forms and input
- **Low · Effort S · Hardcoded static due date + no submitting disable state**
  - **Evidence:** `public/dashboard.html:169` hardcodes `value="2026-12-25"`; `public/dashboard.js:442-462` does not disable the submit button while `POST /api/invoices` is in flight.
  - **Fix:** Default `invDue` dynamically to today + 7 days in `boot()`, and disable the submit button while submitting.

### 8. States: loading, empty, error, success
- **Medium · Effort S · Missing loading states and error feedback on mutations**
  - **Evidence:** `startClearingFromOpenInvoices`, `lockLeg`, `settleActive`, `cancelActive`, `refreshInvoices`, and `refreshNode` in `public/dashboard.js` show no loading indicator and catch no network errors.
  - **Fix:** Disable the active action button with `"Working..."` text during requests and show errors in `clearingFeedback` / `invoiceFeedback`.

### 9. Accessibility
- **Critical · Effort S · CSV upload unreachable by keyboard**
  - **Evidence:** `public/dashboard.html:123-126` hides `<input type="file">` with `display:none` inside a non-focusable `<label>`.
  - **Fix:** Trigger the file input from a real `<button type="button">` (or visually-hidden `.sr-only` input with visible `:focus-within` outline).
- **Medium · Effort S · `dashboard.css` omits `prefers-reduced-motion` and tablist lacks ARIA linkage**
  - **Evidence:** `public/dashboard.css` has `0` `prefers-reduced-motion` rules (unlike `styles.css`); `public/dashboard.html:31-46` `role="tab"` buttons lack `aria-controls` and arrow-key navigation.
  - **Fix:** Add `@media (prefers-reduced-motion: reduce)` to `dashboard.css` and wire `aria-controls` + `ArrowUp`/`ArrowDown` on `.sidebar-nav`.

### 10. Responsive and mobile
- **Low · Effort S · Compact table buttons (`26px`–`28px`) below comfortable mobile tap targets**
  - **Evidence:** `public/dashboard.js:121, 250, 253, 370, 371` set `height: 26px` / `28px`.
  - **Fix:** Bump `.btn-sm` to `min-height: 32px` desktop / `36px` mobile.

---

## What reads as AI-generated

| Kind | Signal found | Evidence | Perception vs Risk |
|---|---|---|---|
| **Code tell** | Meta-prompt comments defending against mocks | `public/dashboard.js:1` (`Zero Sandbox / Zero Mock`), `public/dashboard.html:91,182` (`REAL AP/AR LEDGER`) | Perception only |
| **Code tell** | Inconsistent `fetch` resilience across files | `src/fx.mjs:18` has `AbortSignal.timeout(3500)`, `src/fiber.mjs:26` has none; `dashboard.js` has 0 `try/catch` | **Carries risk** |
| **Code tell** | Leftover dead files after refactor | `data/fx-cache.json`, `data/presets.json` unused after ESM conversion | Perception + drift risk |
| **Design tell** | Token drift & inline style sprawl | `22` font sizes, `12` radii, `36` raw `rgba()` in `styles.css`; `83` inline `style=""` in `index.html`; inline button heights in `dashboard.js` | Perception + maintainability |
| **Design tell** | Two disconnected stylesheets duplicating `:root` | `public/styles.css` and `public/dashboard.css` redefine the same palette independently | Perception |

*(Notably absent: zero `TODO`s, zero AI marketing buzzwords like "seamlessly"/"unlock"/"supercharge", zero emoji headings, zero unused npm packages.)*

---

## Already at senior level

- **Integer-cent ledger & conservation invariants (`src/netting.mjs`):** All arithmetic uses exact integers with explicit float/zero/self-invoice rejection; proven across 50 seeded fuzz graphs (`test/fuzz-invariants.test.mjs`).
- **Cryptographic Hold-Invoice hygiene (`src/coordinator.mjs:21`, `src/fiber.mjs:162`):** CSPRNG 32-byte preimages, constant-time `crypto.timingSafeEqual` hash verification, preimage destruction on rollback (`this._secrets.delete(cycleId)`), and `MIN_TLC_EXPIRY_SECONDS = 120` guard.
- **High-signal test suite (`npm test` -> `76/76` pass, `1.2s`, zero dependencies):** Real behavioural assertions on math, `fnn v0.10.1` JSON-RPC wire payloads, CSV edge cases, offline FX cache, and full HTTP E2E flows.
- **Radical honesty in mode & proof (`README.md`, `AUDIT.md`, `docs/TESTNET_PROOF.md`):** Explicit `mode: "live_testnet"` vs `"local_protocol_sim"` everywhere, honest disclosure of single-channel live proof vs 4-party simulation, and real verifiable Nervos Testnet TX link.
- **Clean atomic git history:** 23 purposeful, conventional-commit messages (`feat(netting)`, `test(api)`, `fix(vercel)`) with no giant mystery dumps.

---

## Not checked

- **Automated accessibility scan (`axe-core`) & screen-reader walkthrough** (NVDA/VoiceOver) on desktop and mobile — run `@axe-core/playwright` against `/` and `/dashboard` to catch contrast or ARIA edge cases.
- **Multi-user concurrent clearing load test** — concurrent `POST /api/cycles/:id/lock` and `settle` requests were not stress-tested.
- **4-node live Nervos Fiber Testnet ring** — only a 2-node (`node1 -> node2`) live Testnet channel was executed; multi-hop 4-party routing on live Testnet remains unverified.

---

## Re-audit status (2026-12-18)

Closed 5 of the 6 "Fix first" items (`npm test` -> `76/76` passing, `exit 0`):
- **#1 DOM XSS (`public/dashboard.js`) — Closed:** Added `escapeHtml()` across every dynamic table, SVG graph, audit log, and channel template.
- **#2 Keyboard CSV upload (`public/dashboard.html`) — Closed:** Replaced hidden `<label>` input with a focusable `<button id="btnUploadCsv">`, added `aria-controls` + arrow-key tab navigation, and added `@media (prefers-reduced-motion: reduce)` + `.btn-sm` (`32px`/`36px`) in `public/dashboard.css`.
- **#3 RPC timeout & dashboard fetch guards (`src/fiber.mjs`, `public/dashboard.js`) — Closed:** Added `AbortSignal.timeout(8000)` on `FiberRpcClient.rpc()`, unified `apiFetch()` with `try/catch` + `res.ok` checks, and added `withBusy()` double-click protection.
- **#4 Rollback confirmation & single primary CTA (`public/dashboard.html`, `public/dashboard.js`) — Closed:** Added confirmation prompt before `Cancel & refund all ($0 fee)` and demoted `Add to ledger` to `.btn-secondary`.
- **#5 Durable persistence (`src/server.mjs`, `src/coordinator.mjs`) — Open (deferred post-hackathon):** Still in-memory for the public demo; required before real SMEs.
- **#6 CI, `.env.example`, security headers, dead JSON cleanup — Closed:** Added `.github/workflows/ci.yml`, `.env.example`, `X-Content-Type-Options`/`X-Frame-Options`/`Referrer-Policy` headers in `src/server.mjs` and `vercel.json` (with test assertions in `test/server.test.mjs`), 500 `console.error` logging, and removed unused `data/fx-cache.json` and `data/presets.json`.

**Updated MVP scores: Engineering: 7.5/10 · Design: 7/10**

---

## Re-audit when

- After closing the 6 items in **Fix first** (especially DOM XSS escaping and keyboard CSV upload) to confirm both scores clear 7/10.
- Before onboarding any real SME or moving real funds (requires durable DB persistence, auth/tenant isolation, encrypted secret storage, and multi-node Fiber Testnet settlement).
