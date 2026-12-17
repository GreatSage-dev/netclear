import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNetting } from '../src/netting.mjs';

test('collapses flagship 4-supplier $3,700 loop down to $150 net', () => {
  const result = computeNetting([
    { from: 'Supplier A', to: 'Distributor B', amountCents: 100_000 },
    { from: 'Distributor B', to: 'Wholesaler C', amountCents: 95_000 },
    { from: 'Wholesaler C', to: 'Logistics D', amountCents: 90_000 },
    { from: 'Logistics D', to: 'Supplier A', amountCents: 85_000 }
  ]);

  assert.equal(result.metrics.grossVolumeCents, 370_000);
  assert.equal(result.metrics.netVolumeCents, 15_000);
  assert.equal(result.metrics.cancelledVolumeCents, 355_000);
  assert.equal(result.metrics.savingsPct, 95.95);
  assert.equal(result.metrics.compressionRatio, 24.67);
  assert.equal(result.netLegs.length, 3);

  // Conservation of value: net position from netLegs equals gross position for every party.
  const after = new Map();
  for (const leg of result.netLegs) {
    after.set(leg.from, (after.get(leg.from) ?? 0) - leg.amountCents);
    after.set(leg.to, (after.get(leg.to) ?? 0) + leg.amountCents);
  }
  for (const p of result.participants) {
    assert.equal(after.get(p.party) ?? 0, p.netPositionCents);
  }
});

test('handles pure zero-cash loop with 100% debt cancelled and 0 net legs', () => {
  const result = computeNetting([
    { from: 'A', to: 'B', amountCents: 50_000 },
    { from: 'B', to: 'C', amountCents: 50_000 },
    { from: 'C', to: 'A', amountCents: 50_000 }
  ]);

  assert.equal(result.metrics.grossVolumeCents, 150_000);
  assert.equal(result.metrics.netVolumeCents, 0);
  assert.equal(result.metrics.cancelledVolumeCents, 150_000);
  assert.equal(result.metrics.zeroCashLoop, true);
  assert.equal(result.netLegs.length, 0);
});

test('rejects invalid inputs (self-invoice, floats, zero/negative amounts, empty)', () => {
  assert.throws(() => computeNetting([]), /non-empty/);
  assert.throws(() => computeNetting([{ from: 'A', to: 'A', amountCents: 100 }]), /self-invoice/);
  assert.throws(() => computeNetting([{ from: 'A', to: 'B', amountCents: 12.5 }]), /positive safe integer/);
  assert.throws(() => computeNetting([{ from: 'A', to: 'B', amountCents: -50 }]), /positive safe integer/);
});
