import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNetting } from '../src/netting.mjs';

// Deterministic PRNG (Mulberry32) so every fuzz run is 100% reproducible.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 50 deterministic property-based fuzz graphs: conservation of value, <= N-1 net legs, exact integer arithmetic.
for (let seed = 1; seed <= 50; seed++) {
  test(`property fuzz #${seed}: conservation of value and minimal net legs`, () => {
    const rand = mulberry32(seed * 9973);
    const partyCount = 3 + Math.floor(rand() * 14); // 3..16 SMEs
    const parties = Array.from({ length: partyCount }, (_, i) => `SME_${i + 1}`);
    const invoiceCount = partyCount + Math.floor(rand() * 35); // up to ~50 invoices

    const invoices = [];
    for (let k = 0; k < invoiceCount; k++) {
      const fromIdx = Math.floor(rand() * partyCount);
      let toIdx = Math.floor(rand() * partyCount);
      if (toIdx === fromIdx) toIdx = (toIdx + 1) % partyCount;
      const amountCents = 100 + Math.floor(rand() * 500_000); // $1 .. $5,000
      invoices.push({ from: parties[fromIdx], to: parties[toIdx], amountCents });
    }

    const res = computeNetting(invoices);

    // 1. Net transfer count is strictly <= N - 1
    assert.ok(res.netLegs.length <= partyCount - 1);

    // 2. Gross = Net + Cancelled (exact integer identity)
    assert.equal(res.metrics.grossVolumeCents, res.metrics.netVolumeCents + res.metrics.cancelledVolumeCents);
    assert.ok(res.metrics.netVolumeCents >= 0);
    assert.ok(res.metrics.cancelledVolumeCents >= 0);

    // 3. Exact conservation of value for every participant
    const netFromLegs = new Map();
    for (const leg of res.netLegs) {
      assert.ok(Number.isSafeInteger(leg.amountCents) && leg.amountCents > 0);
      assert.notEqual(leg.from, leg.to);
      netFromLegs.set(leg.from, (netFromLegs.get(leg.from) ?? 0) - leg.amountCents);
      netFromLegs.set(leg.to, (netFromLegs.get(leg.to) ?? 0) + leg.amountCents);
    }
    let sumNet = 0;
    for (const p of res.participants) {
      sumNet += p.netPositionCents;
      assert.equal(netFromLegs.get(p.party) ?? 0, p.netPositionCents);
    }
    assert.equal(sumNet, 0);

    // 4. Determinism: identical input produces byte-identical output
    const res2 = computeNetting(invoices);
    assert.deepEqual(res.netLegs, res2.netLegs);
    assert.deepEqual(res.metrics, res2.metrics);
  });
}

// 10 edge-case topologies
test('edge: single bilateral invoice has 0% cancellation and 0 NetClear fee', () => {
  const res = computeNetting([{ from: 'A', to: 'B', amountCents: 25_000 }]);
  assert.equal(res.metrics.cancelledVolumeCents, 0);
  assert.equal(res.metrics.netVolumeCents, 25_000);
  assert.equal(res.metrics.netClearFeeCents, 0);
  assert.equal(res.netLegs.length, 1);
});

test('edge: mutual bilateral offset (A->B $100, B->A $100) cancels 100%', () => {
  const res = computeNetting([
    { from: 'A', to: 'B', amountCents: 10_000 },
    { from: 'B', to: 'A', amountCents: 10_000 }
  ]);
  assert.equal(res.metrics.zeroCashLoop, true);
  assert.equal(res.metrics.netVolumeCents, 0);
  assert.equal(res.netLegs.length, 0);
});

test('edge: duplicate directed invoices between same pair aggregate cleanly', () => {
  const res = computeNetting([
    { from: 'A', to: 'B', amountCents: 40_000 },
    { from: 'A', to: 'B', amountCents: 60_000 },
    { from: 'B', to: 'A', amountCents: 90_000 }
  ]);
  assert.equal(res.metrics.grossVolumeCents, 190_000);
  assert.equal(res.metrics.netVolumeCents, 10_000);
  assert.equal(res.netLegs.length, 1);
  assert.deepEqual({ from: res.netLegs[0].from, to: res.netLegs[0].to, amountCents: res.netLegs[0].amountCents }, {
    from: 'A',
    to: 'B',
    amountCents: 10_000
  });
});

test('edge: disconnected two-ring supply chain nets both rings simultaneously', () => {
  const res = computeNetting([
    { from: 'A1', to: 'A2', amountCents: 10_000 },
    { from: 'A2', to: 'A1', amountCents: 10_000 },
    { from: 'B1', to: 'B2', amountCents: 30_000 },
    { from: 'B2', to: 'B3', amountCents: 30_000 },
    { from: 'B3', to: 'B1', amountCents: 25_000 }
  ]);
  assert.equal(res.metrics.grossVolumeCents, 105_000);
  assert.equal(res.metrics.netVolumeCents, 5_000);
  assert.equal(res.netLegs.length, 1);
});

test('edge: large enterprise invoice amounts ($50M) preserve exact integer precision', () => {
  const res = computeNetting([
    { from: 'CorpA', to: 'CorpB', amountCents: 5_000_000_000 },
    { from: 'CorpB', to: 'CorpC', amountCents: 4_999_999_999 },
    { from: 'CorpC', to: 'CorpA', amountCents: 4_999_999_998 }
  ]);
  assert.equal(res.metrics.netVolumeCents, 2);
  assert.equal(res.metrics.cancelledVolumeCents, 14_999_999_995);
});
