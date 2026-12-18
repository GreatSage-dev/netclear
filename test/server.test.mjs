import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server.mjs';
import { LocalFiberHoldHub } from '../src/fiber.mjs';

async function startTestServer() {
  const { server } = createApp({ fiberAdapter: new LocalFiberHoldHub(), allowFxNetwork: false });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

async function reqJson(baseUrl, method, path, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  return { status: res.status, data: await res.json() };
}

test('HTTP E2E: health, FX cache, presets, Two-Stroke settle & default rollback', async () => {
  const srv = await startTestServer();
  try {
    const health = await reqJson(srv.baseUrl, 'GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.mode, 'local_protocol_sim');

    const fx = await reqJson(srv.baseUrl, 'GET', '/api/fx');
    assert.equal(fx.status, 200);
    assert.equal(fx.data.base, 'USD');
    assert.ok(fx.data.rates.IDR > 10000);

    const presetsRes = await reqJson(srv.baseUrl, 'GET', '/api/judge/presets');
    assert.equal(presetsRes.status, 200);
    const jakarta = presetsRes.data.presets[0];

    // Accelerator Stroke: Create -> Lock All -> Settle
    const created = await reqJson(srv.baseUrl, 'POST', '/api/cycles', {
      title: jakarta.title,
      invoices: jakarta.invoices
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.metrics.grossVolumeCents, 370_000);
    assert.equal(created.data.metrics.netVolumeCents, 15_000);
    assert.equal(created.data.revealedPreimage, null);

    // Premature settle must fail with 400 (atomic guard)
    const premature = await reqJson(srv.baseUrl, 'POST', `/api/cycles/${created.data.cycleId}/settle`, {});
    assert.equal(premature.status, 400);

    const locked = await reqJson(srv.baseUrl, 'POST', `/api/cycles/${created.data.cycleId}/lock`, {});
    assert.equal(locked.status, 200);
    assert.equal(locked.data.status, 'ACCEPTED');

    const settled = await reqJson(srv.baseUrl, 'POST', `/api/cycles/${created.data.cycleId}/settle`, {});
    assert.equal(settled.status, 200);
    assert.equal(settled.data.status, 'SETTLED');
    assert.ok(settled.data.revealedPreimage);

    // Brake Stroke: CSV import -> Partial lock -> Default Rollback ($0 fee)
    const csv = [
      'from,to,amount_usd,memo',
      'Mill A,Dye B,1200,Yarn batch',
      'Dye B,Sew C,1150,Finishing',
      'Sew C,Mill A,1100,Return credit'
    ].join('\n');

    const fromCsv = await reqJson(srv.baseUrl, 'POST', '/api/cycles/import-csv', {
      title: 'CSV Ring',
      csv
    });
    assert.equal(fromCsv.status, 201);
    assert.equal(fromCsv.data.metrics.grossVolumeCents, 345_000);
    assert.equal(fromCsv.data.metrics.netVolumeCents, 10_000);

    await reqJson(srv.baseUrl, 'POST', `/api/cycles/${fromCsv.data.cycleId}/lock`, {
      legId: fromCsv.data.legs[0].legId
    });
    const rolled = await reqJson(srv.baseUrl, 'POST', `/api/cycles/${fromCsv.data.cycleId}/rollback`, {
      reason: 'Mill A timed out',
      defaultingParty: 'Mill A'
    });
    assert.equal(rolled.status, 200);
    assert.equal(rolled.data.status, 'ROLLED_BACK');
    assert.ok(rolled.data.legs.every((l) => l.status === 'Cancelled'));

    // Security headers present on API and static routes
    const healthRaw = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(healthRaw.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRaw.headers.get('x-frame-options'), 'DENY');
    assert.equal(healthRaw.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');

    const dashRaw = await fetch(`${srv.baseUrl}/dashboard`);
    assert.equal(dashRaw.status, 200);
    assert.equal(dashRaw.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(dashRaw.headers.get('x-frame-options'), 'DENY');
  } finally {
    await srv.close();
  }
});
