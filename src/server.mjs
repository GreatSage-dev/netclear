import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeNetting } from './netting.mjs';
import { createFiberAdapter } from './fiber.mjs';
import { ClearingCoordinator } from './coordinator.mjs';
import { parseInvoicesCsv } from './csv.mjs';
import { getFxRates } from './fx.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRESETS_PATH = path.join(__dirname, '..', 'data', 'presets.json');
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

function tryServeStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname === '/dashboard' ? 'dashboard.html' : pathname.replace(/^\/+/, '');
  const fullPath = path.resolve(PUBLIC_DIR, rel);
  if (!fullPath.startsWith(PUBLIC_DIR + path.sep) && fullPath !== PUBLIC_DIR) return false;
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) return false;
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, { 'content-type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type'
  });
  res.end(body);
}

async function readJsonBody(req) {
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
  const presets = JSON.parse(fs.readFileSync(PRESETS_PATH, 'utf8'));

  const server = http.createServer(async (req, res) => {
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
          return sendJson(res, 200, await coordinator.settleCycle(cycleId));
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
      return sendJson(res, status, { error: msg });
    }
  });

  return { server, coordinator };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 4000);
  const { server } = createApp();
  server.listen(port, () => {
    console.log(`NetClear backend listening on http://localhost:${port}`);
  });
}
