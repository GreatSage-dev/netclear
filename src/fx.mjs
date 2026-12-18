import fxFallbackData from '../data/fx-cache.json' with { type: 'json' };

const CURRENCIES = ['USD', 'IDR', 'SGD', 'MYR', 'PHP', 'NGN'];

let memoryCache = null;

function readDiskCache() {
  return structuredClone(fxFallbackData);
}

export async function getFxRates({ allowNetwork = true } = {}) {
  if (memoryCache && Date.now() - memoryCache.fetchedAtMs < 300_000) {
    return memoryCache.payload;
  }
  if (allowNetwork) {
    try {
      const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(3500) });
      if (res.ok) {
        const data = await res.json();
        const rates = {};
        for (const c of CURRENCIES) {
          if (typeof data?.rates?.[c] === 'number') rates[c] = data.rates[c];
        }
        const payload = {
          base: 'USD',
          source: 'live_open_er_api',
          updatedAt: data.time_last_update_utc || new Date().toISOString(),
          rates
        };
        memoryCache = { fetchedAtMs: Date.now(), payload };
        return payload;
      }
    } catch {
      // Fall through cleanly to <10ms disk-cached fixture.
    }
  }
  const fallback = readDiskCache();
  memoryCache = { fetchedAtMs: Date.now(), payload: fallback };
  return fallback;
}
