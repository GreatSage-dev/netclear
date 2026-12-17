// Deterministic integer-cent multilateral invoice netting engine.
// Invariant: for every participant, (inflow - outflow) is identical before and after netting.

export function validateInvoices(invoices) {
  if (!Array.isArray(invoices) || invoices.length === 0) {
    throw new Error('invoices must be a non-empty array');
  }
  return invoices.map((inv, idx) => {
    const from = typeof inv?.from === 'string' ? inv.from.trim() : '';
    const to = typeof inv?.to === 'string' ? inv.to.trim() : '';
    const amountCents = inv?.amountCents;
    if (!from || !to) throw new Error(`invoice[${idx}]: from and to are required`);
    if (from === to) throw new Error(`invoice[${idx}]: self-invoice (${from} -> ${to}) is not allowed`);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      throw new Error(`invoice[${idx}]: amountCents must be a positive safe integer`);
    }
    return {
      id: typeof inv.id === 'string' && inv.id.trim() ? inv.id.trim() : `INV-${idx + 1}`,
      from,
      to,
      amountCents,
      memo: typeof inv.memo === 'string' ? inv.memo.trim() : ''
    };
  });
}

export function computeNetting(rawInvoices) {
  const invoices = validateInvoices(rawInvoices);
  const positions = new Map();
  let grossVolumeCents = 0;

  for (const inv of invoices) {
    grossVolumeCents += inv.amountCents;
    positions.set(inv.from, (positions.get(inv.from) ?? 0) - inv.amountCents);
    positions.set(inv.to, (positions.get(inv.to) ?? 0) + inv.amountCents);
  }

  let checksum = 0;
  for (const bal of positions.values()) checksum += bal;
  if (checksum !== 0) throw new Error(`conservation invariant violated: checksum=${checksum}`);

  const debtors = [];
  const creditors = [];
  for (const [party, bal] of positions.entries()) {
    if (bal < 0) debtors.push({ party, amountCents: -bal });
    else if (bal > 0) creditors.push({ party, amountCents: bal });
  }

  // Deterministic ordering: largest balance first, tie-break alphabetically.
  const bySizeDesc = (a, b) => b.amountCents - a.amountCents || a.party.localeCompare(b.party);
  debtors.sort(bySizeDesc);
  creditors.sort(bySizeDesc);

  const netLegs = [];
  let i = 0;
  let j = 0;
  let netVolumeCents = 0;

  while (i < debtors.length && j < creditors.length) {
    const transfer = Math.min(debtors[i].amountCents, creditors[j].amountCents);
    netLegs.push({
      legId: `LEG-${netLegs.length + 1}`,
      from: debtors[i].party,
      to: creditors[j].party,
      amountCents: transfer
    });
    netVolumeCents += transfer;
    debtors[i].amountCents -= transfer;
    creditors[j].amountCents -= transfer;
    if (debtors[i].amountCents === 0) i++;
    if (creditors[j].amountCents === 0) j++;
  }

  const cancelledVolumeCents = grossVolumeCents - netVolumeCents;
  const savingsPct = Number(((cancelledVolumeCents / grossVolumeCents) * 100).toFixed(2));
  const compressionRatio = netVolumeCents === 0
    ? null
    : Number((grossVolumeCents / netVolumeCents).toFixed(2));

  // 2.5% traditional gross wire/factoring benchmark vs 0.15% NetClear fee on cancelled volume.
  const estimatedBankFeeCents = Math.round(grossVolumeCents * 0.025);
  const netClearFeeCents = cancelledVolumeCents > 0 ? Math.max(1, Math.round(cancelledVolumeCents * 0.0015)) : 0;

  const participantSummary = [...positions.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([party, netPositionCents]) => ({
      party,
      netPositionCents,
      role: netPositionCents < 0 ? 'NET_PAYER' : netPositionCents > 0 ? 'NET_RECEIVER' : 'BALANCED_ZERO'
    }));

  return {
    invoices,
    participants: participantSummary,
    netLegs,
    metrics: {
      invoiceCount: invoices.length,
      netTransferCount: netLegs.length,
      grossVolumeCents,
      netVolumeCents,
      cancelledVolumeCents,
      savingsPct,
      compressionRatio,
      zeroCashLoop: netVolumeCents === 0,
      estimatedBankFeeCents,
      netClearFeeCents,
      estimatedFeeSavingsCents: Math.max(0, estimatedBankFeeCents - netClearFeeCents)
    }
  };
}
