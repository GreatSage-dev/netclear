# NetClear — Backend Build Plan & Cut Order

## Architecture (Zero External Runtime Dependencies — Node 24 Native)
1. `src/netting.mjs` — Deterministic integer-cent multilateral cycle-netting engine (gross debt graph -> minimal net residual transfers + compression ratio).
2. `src/fiber.mjs` — `fnn v0.10.1` JSON-RPC client + deterministic local Hold-Invoice hub fallback.
3. `src/coordinator.mjs` — Two-Stroke atomic clearing state machine (`OPEN -> LOCKING -> ACCEPTED -> SETTLED | ROLLED_BACK`), CSPRNG preimage, TLC expiry guard.
4. `src/csv.mjs` & `src/fx.mjs` — Strict SME CSV parser + live `open.er-api.com` FX normalizer with disk-cached `<10ms` fallback.
5. `src/server.mjs` — Stateful REST API ready for any frontend (`/api/health`, `/api/judge/presets`, `/api/cycles/*`).

## Explicit Cut Order (If Behind Before `2026-12-18 23:59 UTC`)
1. Cut multi-currency FX conversion first (keep USD cents).
2. Cut CSV file upload second (keep JSON + pre-seeded SEA SME presets).
3. **Never Cut:** Deterministic netting math, CSPRNG shared-preimage Hold-Invoice coordinator, atomic `cancel_invoice` default rollback, real `fnn v0.10.1` RPC adapter, and `npm test` (`exit 0`).
