import test from 'node:test';
import assert from 'node:assert/strict';
import { LocalFiberHoldHub, sha256Hex } from '../src/fiber.mjs';
import { ClearingCoordinator } from '../src/coordinator.mjs';

const LOOP = [
  { from: 'Supplier A', to: 'Distributor B', amountCents: 100_000 },
  { from: 'Distributor B', to: 'Wholesaler C', amountCents: 95_000 },
  { from: 'Wholesaler C', to: 'Logistics D', amountCents: 90_000 },
  { from: 'Logistics D', to: 'Supplier A', amountCents: 85_000 }
];

test('Accelerator Stroke: locks all net legs and settles atomically with valid CSPRNG preimage', async () => {
  const coord = new ClearingCoordinator(new LocalFiberHoldHub());
  const created = await coord.createCycle({ title: 'Jakarta F&B Loop', invoices: LOOP });

  assert.equal(created.status, 'OPEN');
  assert.equal(created.revealedPreimage, null); // Secret MUST NOT leak before settlement.
  assert.equal(created.legs.length, 3);

  // Atomic guard: cannot settle before all legs are Received.
  await assert.rejects(() => coord.settleCycle(created.cycleId), /atomic guard/);

  await coord.lockAllLegs(created.cycleId);
  const settled = await coord.settleCycle(created.cycleId);

  assert.equal(settled.status, 'SETTLED');
  assert.ok(settled.revealedPreimage);
  assert.equal(sha256Hex(settled.revealedPreimage), settled.paymentHash);
  assert.ok(settled.legs.every((l) => l.status === 'Paid'));
});

test('Brake Stroke: partial lock + counterparty default triggers $0-fee cancel_invoice rollback', async () => {
  const coord = new ClearingCoordinator(new LocalFiberHoldHub());
  const created = await coord.createCycle({ title: 'Default Test', invoices: LOOP });

  // Only 1 of 3 legs locks; next party stalls.
  const locking = await coord.lockLeg(created.cycleId, created.legs[0].legId);
  assert.equal(locking.status, 'LOCKING');

  const rolled = await coord.rollbackCycle(created.cycleId, {
    reason: 'Supplier A stalled on LEG-2',
    defaultingParty: 'Supplier A'
  });

  assert.equal(rolled.status, 'ROLLED_BACK');
  assert.equal(rolled.revealedPreimage, null);
  assert.ok(rolled.legs.every((l) => l.status === 'Cancelled'));

  // Cannot settle after rollback even if retried.
  await assert.rejects(() => coord.settleCycle(created.cycleId), /rolled-back/);
});

test('Security: forged preimage is rejected by Fiber Hold-Invoice verifier and short TLC expiry blocked', async () => {
  const hub = new LocalFiberHoldHub();
  const coord = new ClearingCoordinator(hub);

  await assert.rejects(
    () => coord.createCycle({ invoices: LOOP, expirySeconds: 30 }),
    /expirySeconds must be >= 120/
  );

  const created = await coord.createCycle({ invoices: LOOP });
  await coord.lockLeg(created.cycleId, created.legs[0].legId);

  const forgedPreimage = '0x' + '11'.repeat(32);
  await assert.rejects(
    () => hub.settleInvoice({
      receiver: created.legs[0].to,
      paymentHash: created.paymentHash,
      paymentPreimage: forgedPreimage
    }),
    /preimage hash mismatch/
  );
});
