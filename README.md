# NetClear

**Cancel circular supplier debt by moving only the net balance.**

*Built for the **Show Me the Use Case: Fiber Network Product Hackathon** (Nervos Community Catalyst — Regional & Cross-Border B2B Payments).*

Regional SMEs owe each other in loops yet wire full gross balances, freezing working capital for days and paying gross wire fees on every invoice. Netting math does not need a blockchain: **Nervos Fiber Network (`fnn v0.10.1`) Hold Invoices** give all-or-nothing settlement across parties who do not trust each other, without anyone holding custody of funds.

- **Live Demo:** https://netclear.vercel.app (Workspace: https://netclear.vercel.app/dashboard)
- **Walkthrough Video:** *(Add video link before final CKBoost submission)*
- **Verified Live CKB Testnet Channel (`ChannelReady`):** [Explorer TX `0xd291b056...`](https://testnet.explorer.nervos.org/transaction/0xd291b05664f3a66d019011612064cd39c942bce2d3c198f6694ca8d309d2bbd2)
- **Live Testnet Node Receipts:** [docs/TESTNET_PROOF.md](docs/TESTNET_PROOF.md) (single-channel node-side RPC: `settle_invoice` **8ms**, `cancel_invoice` **22ms**, `0` fee)
- **Automated Verification:** **76 / 76 tests passing** (`npm test`) · **2-Minute Guide:** [JUDGES.md](JUDGES.md) · **Audit:** [AUDIT.md](AUDIT.md) · **License:** [MIT](LICENSE)

---

## How It Works (15-Second Overview)

1. **Open Invoices (`/dashboard`):** SMEs add open payables/receivables or upload a `.csv` file (or load a sample Southeast Asian supply-chain ring).
2. **Deterministic Netting (`src/netting.mjs`):** Collapses a 4-SME **\$3,700** circular loop down to **\$150 net** (`95.95%` debt cancelled, `24.67x` liquidity compression) in exact integer cents (`Σ net(p) = 0`).
3. **Atomic Fiber Clearing (`src/coordinator.mjs` & `src/fiber.mjs`):**
   - **Settle path (Accelerator Stroke):** Issues `fnn v0.10.1` Hold Invoices (`new_invoice` omitting preimage) → counterparties lock TLCs (`send_payment`) → coordinator reveals CSPRNG secret `s` (`settle_invoice`) → all open invoices mark `CLEARED`.
   - **Cancel path (Brake Stroke):** If any party stalls before funding, `cancel_invoice` unlocks held invoices at \$0 on-chain fee (node-side RPC measured at `22ms`; real multi-hop refunds also follow Fiber TLC expiry rules) and destroys `s`.

---

## Quick Start (Zero Dependencies — Node 22)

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
When `FIBER_RPC_URL` is configured, the API and dashboard switch automatically to **`mode: "live_testnet"`**. Without it (including the public Vercel serverless demo), they run in honestly labeled **`mode: "local_protocol_sim"`**.

---

## Radical Honesty: Implemented, Known Limits & Roadmap

| Capability / Limit | Status | Honest Scope & Evidence |
| :--- | :--- | :--- |
| Deterministic integer-cent cycle netting (`Σ net = 0`) | **Implemented** | [src/netting.mjs](src/netting.mjs) · 55 unit & fuzz tests |
| `fnn v0.10.1` Hold-Invoice RPC + CSPRNG coordinator | **Implemented** | [src/fiber.mjs](src/fiber.mjs) · [src/coordinator.mjs](src/coordinator.mjs) |
| Live CKB Testnet `fnn v0.10.1` Hold-Invoice execution | **Single-Channel Live** | Single-channel settle (`8ms` node-side RPC) & cancel (`22ms` node-side RPC) verified live on [TESTNET_PROOF.md](docs/TESTNET_PROOF.md). Full 4-party ring settles across 2-node Testnet locally or `local_protocol_sim` on Vercel. |
| Coordinator preimage custody | **Known Limit** | Today the coordinator holds secret `s` and triggers release/cancel (non-custodial on funds, trusted on timing). Next step: multi-party threshold preimage release or PTLC adaptor signatures. |
| AP/AR invoice ledger, CSV upload, live channels & JSON receipts | **Implemented** | [public/dashboard.html](public/dashboard.html) · [src/server.mjs](src/server.mjs) |
| Live USD→IDR/SGD/MYR/PHP/NGN FX with `<10ms` disk fallback | **Implemented** | [src/fx.mjs](src/fx.mjs) |
| Direct ERP connectors (Mekari Jurnal / Xero / QuickBooks) | **Planned** | Next 2 weeks post-hackathon |
| Multi-currency USDI stablecoin mainnet ring pilot | **Planned** | Target OJK/BI-licensed ramp partners (Month 1–2) |
