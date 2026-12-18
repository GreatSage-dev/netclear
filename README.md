# NetClear

**Cancel circular supplier debt by moving only the net balance.**

Regional SMEs owe each other in loops yet wire full gross balances, freezing working capital for days and paying bank fees four times. NetClear cancels circular payables with deterministic integer-cent math and settles only the tiny residual using **Nervos Fiber Network (`fnn v0.10.1`) Hold Invoices**. If any single business stalls, `cancel_invoice` refunds every other party in under 100ms at \$0 on-chain fee.

- **Verified Live CKB Testnet Channel (`ChannelReady`):** [Explorer TX `0xd291b056...`](https://testnet.explorer.nervos.org/transaction/0xd291b05664f3a66d019011612064cd39c942bce2d3c198f6694ca8d309d2bbd2)
- **Live Testnet Receipts:** [docs/TESTNET_PROOF.md](docs/TESTNET_PROOF.md) (`settle_invoice` in **8ms**, `cancel_invoice` in **22ms**, `0` fee)
- **Automated Verification:** **76 / 76 tests passing** (`npm test`, 50 property-based fuzz graphs + `fnn v0.10.1` RPC wire tests)
- **2-Minute Evaluator Guide:** [JUDGES.md](JUDGES.md) · **Security & Edge Audit:** [AUDIT.md](AUDIT.md)

---

## How It Works (15-Second Overview)

1. **Open Invoices (`/dashboard`):** SMEs add open payables/receivables or upload a `.csv` file (or load a real Southeast Asian supply-chain ring).
2. **Deterministic Netting (`src/netting.mjs`):** Collapses a 4-SME **\$3,700** circular loop down to **\$150 net** (`95.95%` debt cancelled, `24.67x` liquidity compression) in exact integer cents (`Σ net(p) = 0`).
3. **Atomic Fiber Clearing (`src/coordinator.mjs` & `src/fiber.mjs`):**
   - **Accelerator Stroke:** Issues `fnn v0.10.1` Hold Invoices (`new_invoice` omitting preimage) → counterparties lock TLCs (`send_payment`) → coordinator reveals CSPRNG secret `s` (`settle_invoice`) → all open invoices mark `CLEARED` atomically.
   - **Brake Stroke:** If any party stalls before funding, `cancel_invoice` refunds every locked leg immediately at **\$0 on-chain fee** and destroys `s`.

---

## Quick Start (Zero Dependencies — Node 22+)

```bash
git clone https://github.com/GreatSage-dev/netclear.git
cd netclear
npm test        # Runs all 76 deterministic unit, fuzz, RPC wire, and HTTP E2E tests
npm start       # Starts landing page (/) and SME clearing workspace (/dashboard) on :4000
```

### Connect Live `fnn v0.10.1` Testnet Nodes
```bash
FIBER_RPC_URL=http://127.0.0.1:8237 \
FIBER_PAYER_RPC_URL=http://127.0.0.1:8227 \
FIBER_CURRENCY=Fibt \
SHANNONS_PER_CENT=100000 \
npm start
```
When `FIBER_RPC_URL` is configured, the API and dashboard switch automatically to **`mode: "live_testnet"`**. Without it, they run in honestly labeled **`mode: "local_protocol_sim"`**.

---

## Radical Honesty: Implemented vs. Roadmap

| Capability | Status | Evidence |
| :--- | :--- | :--- |
| Deterministic integer-cent cycle netting (`Σ net = 0`) | **Implemented** | [src/netting.mjs](src/netting.mjs) · 55 unit & fuzz tests |
| `fnn v0.10.1` Hold-Invoice RPC + CSPRNG atomic coordinator | **Implemented** | [src/fiber.mjs](src/fiber.mjs) · [src/coordinator.mjs](src/coordinator.mjs) |
| Live CKB Testnet `ChannelReady` settle (`8ms`) & cancel (`22ms`) | **Verified Live** | [docs/TESTNET_PROOF.md](docs/TESTNET_PROOF.md) |
| AP/AR invoice ledger, CSV upload, live channels & JSON receipts | **Implemented** | [public/dashboard.html](public/dashboard.html) · [src/server.mjs](src/server.mjs) |
| Live USD→IDR/SGD/MYR/PHP/NGN FX with `<10ms` disk fallback | **Implemented** | [src/fx.mjs](src/fx.mjs) |
| Direct ERP OAuth connectors (Mekari Jurnal / Xero / QuickBooks) | **Planned** | Next 2 weeks post-hackathon |
| Multi-currency USDI stablecoin mainnet ring pilot | **Planned** | Month 1–2 with licensed OJK/BI ramp partners |
