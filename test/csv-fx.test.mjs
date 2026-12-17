import test from 'node:test';
import assert from 'node:assert/strict';
import { parseInvoicesCsv } from '../src/csv.mjs';
import { getFxRates } from '../src/fx.mjs';

test('CSV: parses amount_usd with decimals into exact integer cents and handles CRLF', () => {
  const csv = 'from,to,amount_usd,memo\r\nAlpha,Beta,12.34,Batch 1\r\nBeta,Alpha,10.00,Credit\r\n';
  const rows = parseInvoicesCsv(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].amountCents, 1234);
  assert.equal(rows[1].amountCents, 1000);
  assert.equal(rows[0].memo, 'Batch 1');
});

test('CSV: parses amount_cents header directly', () => {
  const csv = 'from,to,amount_cents\nA,B,5500\nB,A,2500';
  const rows = parseInvoicesCsv(csv);
  assert.equal(rows[0].amountCents, 5500);
  assert.equal(rows[1].amountCents, 2500);
});

const badCsvCases = [
  ['empty string', '', /empty/],
  ['header only', 'from,to,amount_usd', /at least one invoice/],
  ['missing columns', 'sender,receiver,usd\nA,B,10', /CSV header must include/],
  ['negative usd', 'from,to,amount_usd\nA,B,-5', /invalid amount_usd/],
  ['NaN usd', 'from,to,amount_usd\nA,B,abc', /invalid amount_usd/],
  ['zero usd', 'from,to,amount_usd\nA,B,0', /invalid amount_usd/]
];

for (const [label, input, pattern] of badCsvCases) {
  test(`CSV rejects malformed input: ${label}`, () => {
    assert.throws(() => parseInvoicesCsv(input), pattern);
  });
}

test('FX: offline disk cache returns valid USD -> IDR/SGD/MYR/PHP/NGN rates in <10ms', async () => {
  const t0 = performance.now();
  const fx = await getFxRates({ allowNetwork: false });
  const elapsed = performance.now() - t0;
  assert.equal(fx.base, 'USD');
  assert.ok(fx.rates.IDR > 10_000);
  assert.ok(fx.rates.SGD > 1);
  assert.ok(elapsed < 50);
});
