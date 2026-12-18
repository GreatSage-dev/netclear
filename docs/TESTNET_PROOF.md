# NetClear — Live Nervos Fiber Testnet Proof (`fnn v0.10.1`)

All receipts below were executed live on **Nervos CKB Testnet (`Pudge`)** using two official **`fnn v0.10.1` (`d9b6bbd`)** nodes (`netclear-node1` and `netclear-node2`) connected over a funded `ChannelReady` Fiber payment channel.

## 1. On-Chain CKB Testnet Channel Funding
- **Channel Outpoint:** `0xd291b05664f3a66d019011612064cd39c942bce2d3c198f6694ca8d309d2bbd200000000`
- **CKB Testnet Explorer TX:** https://testnet.explorer.nervos.org/transaction/0xd291b05664f3a66d019011612064cd39c942bce2d3c198f6694ca8d309d2bbd2
- **Channel State:** `ChannelReady`
- **Opening Off-Chain Balance:** `local = 0x9502f9000` (`400.0 CKB`), `remote = 0x0` (`0.0 CKB`)

## 2. Accelerator Stroke — Live `settle_invoice` (`8ms`, `0` Fee)
- **Amount:** `0x5f5e100` (`1.0 CKB` / `Fibt`)
- **Payment Hash (`SHA-256`):** `0xbbfd84014cb2f058f5deedaa410ec9ba0ef96e4b582a7a27d1ad2705b60b4ba2`
- **Revealed CSPRNG Preimage:** `0xbbb99e7706aca912ea420b237d3e8dba8dab3d220e896c7ad5884ea44736cdea`
- **State Transition:** `Open` -> `Received` (TLC locked) -> **`Paid`** in **`8ms`** (`fee: 0x0`)

## 3. Brake Stroke — Live `cancel_invoice` Rollback (`22ms`, `0` Fee)
- **Amount:** `0x5f5e100` (`1.0 CKB` / `Fibt`)
- **Payment Hash (`SHA-256`):** `0x7822dac21c58a481b2402cd6190046d7bb337a3c654bbccbaca74e754ce93b51`
- **State Transition:** `Open` -> `Received` (TLC locked) -> **`Cancelled`** in **`22ms`** (`fee: 0x0`)

## 4. Post-Execution Channel Balance (Exact Conservation)
- **`node1` (Payer / Local):** `0x94a39af00` (`399.0 CKB`)
- **`node2` (Receiver / Remote):** `0x5f5e100` (`1.0 CKB`)
- **Net Moved:** Exactly `1.0 CKB` from Stroke 1 (`Paid`), `0.0 CKB` lost on Stroke 2 (`Cancelled`).
