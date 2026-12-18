# NetClear — 2-Minute Judge Evaluation Guide (`JUDGES.md`)

No wallet setup or local Fiber daemon is required to evaluate NetClear end-to-end.

## 1. Run Deterministic Tests (`1.5 seconds`)
```bash
npm test
```
Expected: **`76 / 76` passing (`exit code 0`)** covering:
- 50 seeded property-based fuzz graphs (`test/fuzz-invariants.test.mjs`) proving `Σ net(p) = 0` and `<= N - 1` transfers.
- Full `fnn v0.10.1` JSON-RPC 2.0 wire verification (`test/fiber-rpc.test.mjs`).
- CSPRNG preimage security, forged preimage rejection, short TLC expiry block, and `$0`-fee rollback (`test/coordinator.test.mjs`).
- CSV edge cases, `<10ms` FX fallback, and live HTTP E2E flows (`test/csv-fx.test.mjs`, `test/server.test.mjs`).

## 2. Test the Two-Stroke Clearing Workflow (`60 seconds`)
Start `npm start` and open **`http://localhost:4000/dashboard`**:
1. **Open Invoices Tab (Default):** Inspect the 4 open Jakarta SME invoices (`$3,700` gross → `$150` net · `95.95%` cancelled). Optionally add your own invoice or upload a `.csv`.
2. **Accelerator Stroke (Green Path):**
   - Click **Start clearing run** → issues 3 Fiber Hold Invoices (`fibt1...`).
   - Click **Lock all counterparty TLCs** → all 3 legs reach `Received`.
   - Click **Release preimage & settle all** → reveals CSPRNG secret `s`, settles atomically, and marks all open invoices `CLEARED`.
3. **Brake Stroke (Red Path):**
   - Reload a ring from **Load sample SME ring…** → click **Start clearing run** → click **Pay / Lock** on only `LEG-1`.
   - Click **Cancel & refund all ($0 fee)** → calls `cancel_invoice` on all legs, refunds `LEG-1` at `$0` fee, and destroys `s`.
4. **Settlement History & Fiber Node Tabs:** Download the JSON accounting receipt and inspect live `fnn v0.10.1` node/channel telemetry.

## 3. Verify Real On-Chain CKB Testnet Proof (`30 seconds`)
- **Channel Funding TX (`ChannelReady`):** https://testnet.explorer.nervos.org/transaction/0xd291b05664f3a66d019011612064cd39c942bce2d3c198f6694ca8d309d2bbd2
- **Recorded Live Receipts (`8ms settle`, `22ms cancel`):** [docs/TESTNET_PROOF.md](docs/TESTNET_PROOF.md)
