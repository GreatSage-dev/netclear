import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRESETS as presetsData } from './presets-data.mjs';
import { computeNetting } from './netting.mjs';
import { createFiberAdapter } from './fiber.mjs';
import { ClearingCoordinator } from './coordinator.mjs';
import { parseInvoicesCsv } from './csv.mjs';
import { getFxRates } from './fx.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_BODY_BYTES = 256 * 1024;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png'
};

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin'
};

function tryServeStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname === '/dashboard' ? 'dashboard.html' : pathname.replace(/^\/+/, '');
  const fullPath = path.resolve(PUBLIC_DIR, rel);
  if (!fullPath.startsWith(PUBLIC_DIR + path.sep) && fullPath !== PUBLIC_DIR) return false;
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) return false;
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, {
    'content-type': MIME_TYPES[ext] || 'application/octet-stream',
    ...SECURITY_HEADERS
  });
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
    'access-control-allow-headers': 'content-type',
    ...SECURITY_HEADERS
  });
  res.end(body);
}

async function readJsonBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      const trimmed = req.body.trim();
      return trimmed ? JSON.parse(trimmed) : {};
    }
    return req.body && typeof req.body === 'object' ? req.body : {};
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) throw new Error('request body too large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('invalid JSON body');
  }
}

export function createApp({ fiberAdapter = createFiberAdapter(), allowFxNetwork = true } = {}) {
  const coordinator = new ClearingCoordinator(fiberAdapter);
  const presets = presetsData;
  let openInvoices = presets[0].invoices.map((inv) => ({
    ...inv,
    dueDate: '2026-12-20',
    status: 'OPEN'
  }));

  const handleRequest = async (req, res) => {
    if (req.method === 'OPTIONS') return sendJson(res, 204, {});

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    try {
      if (req.method === 'GET' && pathname === '/api/health') {
        const fiber = await fiberAdapter.health();
        return sendJson(res, 200, {
          ok: true,
          service: 'netclear-backend',
          mode: fiber.mode,
          fiber,
          cycleCount: coordinator.listCycles().length,
          timestamp: new Date().toISOString()
        });
      }

      if (req.method === 'GET' && pathname === '/api/fx') {
        const fx = await getFxRates({ allowNetwork: allowFxNetwork });
        return sendJson(res, 200, fx);
      }

      if (req.method === 'GET' && pathname === '/api/judge/presets') {
        return sendJson(res, 200, { presets });
      }

      if (req.method === 'GET' && pathname === '/api/fiber/channels') {
        const ch = await fiberAdapter.listChannels();
        return sendJson(res, 200, ch);
      }

      if (req.method === 'GET' && pathname === '/api/invoices') {
        const active = openInvoices.filter((i) => i.status === 'OPEN');
        let summary = null;
        if (active.length > 0) {
          try { summary = computeNetting(active); } catch { summary = null; }
        }
        return sendJson(res, 200, { invoices: openInvoices, openCount: active.length, nettingSummary: summary });
      }

      if (req.method === 'POST' && pathname === '/api/invoices') {
        const body = await readJsonBody(req);
        const from = typeof body.from === 'string' ? body.from.trim() : '';
        const to = typeof body.to === 'string' ? body.to.trim() : '';
        const amountCents = Number.isSafeInteger(body.amountCents)
          ? body.amountCents
          : Math.round(Number(body.amountUsd) * 100);
        if (!from || !to) throw new Error('from and to are required');
        if (from === to) throw new Error('self-invoice is not allowed');
        if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error('amount must be a positive number');
        const inv = {
          id: `INV-${Date.now().toString().slice(-5)}`,
          from,
          to,
          amountCents,
          memo: typeof body.memo === 'string' ? body.memo.trim() : '',
          dueDate: typeof body.dueDate === 'string' && body.dueDate ? body.dueDate : '2026-12-25',
          status: 'OPEN'
        };
        openInvoices.push(inv);
        return sendJson(res, 201, inv);
      }

      if (req.method === 'POST' && pathname === '/api/invoices/import-csv') {
        const body = await readJsonBody(req);
        const parsed = parseInvoicesCsv(body.csv).map((inv, idx) => ({
          ...inv,
          id: `INV-${Date.now().toString().slice(-4)}-${idx + 1}`,
          dueDate: '2026-12-25',
          status: 'OPEN'
        }));
        openInvoices = body.replace ? parsed : [...openInvoices, ...parsed];
        return sendJson(res, 201, { added: parsed.length, invoices: openInvoices });
      }

      if (req.method === 'POST' && pathname === '/api/invoices/load-ring') {
        const body = await readJsonBody(req);
        const preset = presets.find((p) => p.presetId === body.presetId) || presets[0];
        openInvoices = preset.invoices.map((inv) => ({ ...inv, dueDate: '2026-12-20', status: 'OPEN' }));
        return sendJson(res, 200, { presetId: preset.presetId, invoices: openInvoices });
      }

      const invDelMatch = pathname.match(/^\/api\/invoices\/([A-Za-z0-9-]+)$/);
      if (invDelMatch && req.method === 'DELETE') {
        const id = invDelMatch[1];
        const before = openInvoices.length;
        openInvoices = openInvoices.filter((i) => i.id !== id);
        if (openInvoices.length === before) return sendJson(res, 404, { error: `invoice ${id} not found` });
        return sendJson(res, 200, { deleted: id });
      }

      if (req.method === 'GET' && pathname === '/api/cycles') {
        return sendJson(res, 200, { cycles: coordinator.listCycles() });
      }

      if (req.method === 'POST' && pathname === '/api/cycles/preview') {
        const body = await readJsonBody(req);
        return sendJson(res, 200, computeNetting(body.invoices));
      }

      if (req.method === 'POST' && pathname === '/api/cycles') {
        const body = await readJsonBody(req);
        const cycle = await coordinator.createCycle(body);
        return sendJson(res, 201, cycle);
      }

      if (req.method === 'POST' && pathname === '/api/cycles/import-csv') {
        const body = await readJsonBody(req);
        const invoices = parseInvoicesCsv(body.csv);
        const cycle = await coordinator.createCycle({
          title: body.title || 'CSV Imported SME Cycle',
          invoices,
          expirySeconds: body.expirySeconds ?? 600
        });
        return sendJson(res, 201, cycle);
      }

      const cycleMatch = pathname.match(/^\/api\/cycles\/([A-Z0-9-]+)(?:\/(lock|settle|rollback))?$/);
      if (cycleMatch) {
        const [, cycleId, action] = cycleMatch;
        if (req.method === 'GET' && !action) {
          return sendJson(res, 200, coordinator.getCycle(cycleId));
        }
        if (req.method === 'POST' && action === 'lock') {
          const body = await readJsonBody(req);
          const cycle = body.legId
            ? await coordinator.lockLeg(cycleId, body.legId)
            : await coordinator.lockAllLegs(cycleId);
          return sendJson(res, 200, cycle);
        }
        if (req.method === 'POST' && action === 'settle') {
          const settled = await coordinator.settleCycle(cycleId);
          // Mark matching open invoices as CLEARED when a clearing run settles.
          const settledIds = new Set((settled.invoices || []).map((i) => i.id));
          openInvoices = openInvoices.map((inv) => (settledIds.has(inv.id) ? { ...inv, status: 'CLEARED', clearedBy: cycleId } : inv));
          return sendJson(res, 200, settled);
        }
        if (req.method === 'POST' && action === 'rollback') {
          const body = await readJsonBody(req);
          return sendJson(res, 200, await coordinator.rollbackCycle(cycleId, body));
        }
      }

      if (req.method === 'GET' && !pathname.startsWith('/api/')) {
        if (tryServeStatic(res, pathname)) return;
      }

      return sendJson(res, 404, { error: `Route not found: ${req.method} ${pathname}` });
    } catch (err) {
      const msg = err?.message || 'internal error';
      const status = /not found/i.test(msg) ? 404 : /invalid|must|required|atomic guard|cannot|self-invoice|empty|too large/i.test(msg) ? 400 : 500;
      if (status === 500) console.error('[netclear]', err);
      return sendJson(res, status, { error: msg });
    }
  };

  const server = http.createServer(handleRequest);
  return { server, coordinator, handleRequest };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 4000);
  const { server } = createApp();
  server.listen(port, () => {
    console.log(`NetClear backend listening on http://localhost:${port}`);
  });
}

let vercelHandler = null;
export default function handler(req, res) {
  if (!vercelHandler) vercelHandler = createApp().handleRequest;
  return vercelHandler(req, res);
}
