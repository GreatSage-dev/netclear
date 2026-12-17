// Strict CSV parser for SME payables/receivables: header `from,to,amount_usd,memo` (or `amount_cents`).

export function parseInvoicesCsv(csvText) {
  if (typeof csvText !== 'string' || !csvText.trim()) {
    throw new Error('CSV input is empty');
  }
  const lines = csvText.trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) throw new Error('CSV must include a header row and at least one invoice row');

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const fromIdx = headers.indexOf('from');
  const toIdx = headers.indexOf('to');
  const usdIdx = headers.indexOf('amount_usd');
  const centsIdx = headers.indexOf('amount_cents');
  const memoIdx = headers.indexOf('memo');

  if (fromIdx === -1 || toIdx === -1 || (usdIdx === -1 && centsIdx === -1)) {
    throw new Error('CSV header must include: from, to, and amount_usd (or amount_cents)');
  }

  return lines.slice(1).map((line, i) => {
    const cols = line.split(',').map((c) => c.trim());
    const from = cols[fromIdx] || '';
    const to = cols[toIdx] || '';
    const memo = memoIdx !== -1 ? (cols[memoIdx] || '') : '';
    let amountCents;
    if (centsIdx !== -1) {
      amountCents = Number(cols[centsIdx]);
    } else {
      const usd = Number(cols[usdIdx]);
      if (!Number.isFinite(usd) || usd <= 0) throw new Error(`CSV row ${i + 2}: invalid amount_usd`);
      amountCents = Math.round(usd * 100);
    }
    return { id: `CSV-${i + 1}`, from, to, amountCents, memo };
  });
}
