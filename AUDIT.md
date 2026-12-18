# NetClear — Second-Pass Security, State & Submission Audit (`AUDIT.md`)

Adversarial pre-submission audit across Security (`S`), State & Settlement (`B`), and Submission Integrity (`M`).

| ID | Axis | Risk Audited | Mitigation & Verified Regression Test | Status |
| :--- | :--- | :--- | :--- | :--- |
| **S-01** | Security | Predictable or public-input preimage derivation allowing early theft | Secret `s = randomBytes(32)` generated via Node CSPRNG; never returned before `SETTLED`; verified via `crypto.timingSafeEqual` in `src/fiber.mjs` and tested in `test/coordinator.test.mjs` + `test/fiber-rpc.test.mjs`. | **PASS** |
| **S-02** | Security | Forged or malformed preimage submitted to `settle_invoice` | Strict 32-byte `0x`-hex validation + SHA-256 constant-time check rejects forged preimages (`test/coordinator.test.mjs`). | **PASS** |
| **S-03** | Security | Static file path traversal on `public/` server | `path.resolve` prefix check (`fullPath.startsWith(PUBLIC_DIR + path.sep)`) blocks `../` escapes in `src/server.mjs`. | **PASS** |
| **S-04** | Security | Unbounded HTTP JSON body DoS | Hard `256KB` body ceiling (`MAX_BODY_BYTES`) in `readJsonBody()` (`src/server.mjs`). | **PASS** |
| **B-01** | State | Floating-point rounding drift in SME ledgers | All arithmetic strictly integer cents (`Number.isSafeInteger` validated at boundary); 50 seeded fuzz graphs verify `gross === net + cancelled` and `Σ net(p) === 0` (`test/fuzz-invariants.test.mjs`). | **PASS** |
| **B-02** | State | Partial settlement if one counterparty stalls | Atomic guard blocks `settleCycle` unless 100% of legs are `Received`; `rollbackCycle` cancels all legs and deletes secret `s` so rolled-back cycles can never settle later (`test/coordinator.test.mjs`). | **PASS** |
| **B-03** | State | Short TLC expiry risking mid-clearing timeout | Enforces `expirySeconds >= 120` minimum (`MIN_TLC_EXPIRY_SECONDS`) before issuing Hold Invoices. | **PASS** |
| **B-04** | State | Single-receiver `fnn v0.10.1` duplicate `payment_hash` rejection on multi-leg cycles | `ClearingCoordinator` assigns unique per-leg hashes in single-receiver `live_testnet` mode and settles all legs atomically once 100% reach `Received` (verified live on `node1 -> node2`, `45ms`). | **PASS** |
| **M-01** | Media/UI | Fake live-testnet badges or mocked receipts | Every API & UI surface reports exact `mode: "live_testnet"` vs `"local_protocol_sim"` with distinct visual dots. | **PASS** |
| **M-02** | Media/UI | Mobile horizontal overflow or console errors | Playwright verified `0` console errors and `scrollWidth <= clientWidth` at `1440×900` and `390×844` on both `/` and `/dashboard`. | **PASS** |
