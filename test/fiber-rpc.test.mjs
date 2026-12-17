import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { FiberRpcClient, LocalFiberHoldHub, centsToHexShannons, sha256Hex } from '../src/fiber.mjs';
import { ClearingCoordinator } from '../src/coordinator.mjs';

// Local fnn v0.10.1 JSON-RPC 2.0 test server verifying exact wire payloads & error propagation.
async function startStubFnnServer() {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    calls.push({ method: body.method, params: body.params[0] });

    const p = body.params[0] || {};
    let result = {};
    if (body.method === 'node_info') {
      result = { version: '0.10.1', node_id: '0x02abc', channel_count: '0x2' };
    } else if (body.method === 'new_invoice') {
      assert.equal(p.hash_algorithm, 'sha256');
      assert.match(p.payment_hash, /^0x[0-9a-f]{64}$/);
      assert.equal(p.payment_preimage, undefined); // Hold Invoice MUST omit preimage!
      result = { invoice_address: `fibt1stub${p.payment_hash.slice(2, 12)}` };
    } else if (body.method === 'send_payment') {
      assert.equal(p.dry_run, false);
      result = { status: 'InFlight', fee: '0x0' };
    } else if (body.method === 'settle_invoice') {
      assert.equal(sha256Hex(p.payment_preimage), p.payment_hash);
      result = {};
    } else if (body.method === 'cancel_invoice') {
      assert.match(p.payment_hash, /^0x[0-9a-f]{64}$/);
      result = {};
    } else {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, error: { code: -32601, message: 'Method not found' } }));
    }

    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return {
    rpcUrl: `http://127.0.0.1:${port}`,
    calls,
    close: () => new Promise((r) => server.close(r))
  };
}

test('FiberRpcClient: full fnn v0.10.1 Hold-Invoice wire sequence (node_info -> new_invoice -> send_payment -> settle_invoice)', async () => {
  const fnn = await startStubFnnServer();
  try {
    const client = new FiberRpcClient(fnn.rpcUrl, 'Fibt');
    const health = await client.health();
    assert.equal(health.mode, 'live_testnet');
    assert.equal(health.nodeInfo.version, '0.10.1');

    const coord = new ClearingCoordinator(client);
    const created = await coord.createCycle({
      title: 'Live RPC Wire Test',
      invoices: [
        { from: 'A', to: 'B', amountCents: 100_000 },
        { from: 'B', to: 'C', amountCents: 90_000 },
        { from: 'C', to: 'A', amountCents: 80_000 }
      ]
    });
    await coord.lockAllLegs(created.cycleId);
    const settled = await coord.settleCycle(created.cycleId);

    assert.equal(settled.mode, 'live_testnet');
    assert.equal(settled.status, 'SETTLED');
    assert.ok(fnn.calls.some((c) => c.method === 'new_invoice'));
    assert.ok(fnn.calls.some((c) => c.method === 'send_payment'));
    assert.ok(fnn.calls.some((c) => c.method === 'settle_invoice'));
  } finally {
    await fnn.close();
  }
});

test('FiberRpcClient: rollback sends exact cancel_invoice RPCs', async () => {
  const fnn = await startStubFnnServer();
  try {
    const client = new FiberRpcClient(fnn.rpcUrl, 'Fibt');
    const coord = new ClearingCoordinator(client);
    const created = await coord.createCycle({
      invoices: [
        { from: 'A', to: 'B', amountCents: 50_000 },
        { from: 'B', to: 'C', amountCents: 40_000 },
        { from: 'C', to: 'A', amountCents: 30_000 }
      ]
    });
    const rolled = await coord.rollbackCycle(created.cycleId, { reason: 'timeout' });
    assert.equal(rolled.status, 'ROLLED_BACK');
    assert.equal(fnn.calls.filter((c) => c.method === 'cancel_invoice').length, created.legs.length);
  } finally {
    await fnn.close();
  }
});

test('LocalFiberHoldHub: rejects duplicate receiver invoice, bad hash, settle-before-lock, and cancel-after-paid', async () => {
  const hub = new LocalFiberHoldHub();
  const preimage = '0x' + crypto.randomBytes(32).toString('hex');
  const hash = sha256Hex(preimage);

  await assert.rejects(
    () => hub.newHoldInvoice({ legId: 'L1', receiver: 'Bob', amountCents: 100, paymentHash: '0x1234', expirySeconds: 300 }),
    /invalid payment_hash/
  );

  await hub.newHoldInvoice({ legId: 'L1', receiver: 'Bob', amountCents: 100, paymentHash: hash, expirySeconds: 300 });
  await assert.rejects(
    () => hub.newHoldInvoice({ legId: 'L2', receiver: 'Bob', amountCents: 100, paymentHash: hash, expirySeconds: 300 }),
    /duplicate hold invoice/
  );

  await assert.rejects(
    () => hub.settleInvoice({ receiver: 'Bob', paymentHash: hash, paymentPreimage: preimage }),
    /must be Received/
  );

  await hub.lockPayment({ receiver: 'Bob', paymentHash: hash });
  await hub.settleInvoice({ receiver: 'Bob', paymentHash: hash, paymentPreimage: preimage });

  await assert.rejects(
    () => hub.cancelInvoice({ receiver: 'Bob', paymentHash: hash }),
    /already Paid/
  );
});

test('CSPRNG uniqueness: 20 cycles generate 20 distinct payment hashes and never reuse secrets', async () => {
  const coord = new ClearingCoordinator(new LocalFiberHoldHub());
  const hashes = new Set();
  for (let i = 0; i < 20; i++) {
    const c = await coord.createCycle({
      invoices: [
        { from: 'A', to: 'B', amountCents: 1000 },
        { from: 'B', to: 'A', amountCents: 500 }
      ]
    });
    assert.equal(hashes.has(c.paymentHash), false);
    hashes.add(c.paymentHash);
    assert.equal(c.revealedPreimage, null);
  }
  assert.equal(hashes.size, 20);
});

test('centsToHexShannons converts integer cents to exact hex shannons', () => {
  assert.equal(centsToHexShannons(100), '0x' + (100n * 1000000n).toString(16));
  assert.equal(centsToHexShannons(15_000), '0x' + (15000n * 1000000n).toString(16));
});
