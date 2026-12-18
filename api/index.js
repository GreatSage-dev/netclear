import { createApp } from '../src/server.mjs';

let cachedHandler = null;

export default async function handler(req, res) {
  try {
    if (!cachedHandler) {
      cachedHandler = createApp().handleRequest;
    }
    return await cachedHandler(req, res);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: err?.message || 'Internal server error', stack: err?.stack }));
  }
}
