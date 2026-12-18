// NetClear — Real Usable B2B SME Invoice Clearing Workflow (Zero Sandbox / Zero Mock)

const TAB_META = {
  invoices: {
    title: 'Open invoices',
    sub: 'Manage open B2B payables, detect circular debt, and launch atomic Fiber clearing runs'
  },
  clearing: {
    title: 'Active clearing',
    sub: 'Lock counterparty Fiber Hold Invoices and release preimage for atomic settlement'
  },
  history: {
    title: 'Settlement history',
    sub: 'Audit past clearing runs and export verifiable accounting receipts'
  },
  node: {
    title: 'Fiber node',
    sub: 'Live fnn v0.10.1 Testnet node status, channel liquidity, and FX telemetry'
  }
};

const SYMBOLS = { USD: '$', IDR: 'Rp ', SGD: 'S$', MYR: 'RM ', PHP: '₱', NGN: '₦' };

const state = {
  invoices: [],
  nettingSummary: null,
  activeCycle: null,
  cycles: [],
  filter: 'ALL',
  currency: 'USD',
  fx: { rates: { USD: 1, IDR: 15850, SGD: 1.34, MYR: 4.45, PHP: 58.2, NGN: 1550 }, source: 'loading' }
};

function fmtMoney(cents) {
  const rate = state.fx.rates[state.currency] || 1;
  const val = (cents / 100) * rate;
  const maxFrac = state.currency === 'IDR' || state.currency === 'NGN' ? 0 : 2;
  return `${SYMBOLS[state.currency] || '$'}${val.toLocaleString('en-US', { maximumFractionDigits: maxFrac })}`;
}

function hexShannonsToCkb(hex) {
  if (!hex) return '0.00 CKB';
  const ckb = Number(BigInt(hex)) / 1e8;
  return `${ckb.toLocaleString('en-US', { maximumFractionDigits: 2 })} CKB`;
}

function showFeedback(elId, msg, ok = true) {
  const el = document.getElementById(elId);
  if (!el) return;
  el.textContent = msg;
  el.className = `feedback-banner show ${ok ? 'feedback-ok' : 'feedback-err'}`;
}

function clearFeedback(elId) {
  const el = document.getElementById(elId);
  if (el) el.className = 'feedback-banner';
}

function switchTab(tabId) {
  document.querySelectorAll('.nav-item[data-tab]').forEach((btn) => {
    btn.setAttribute('aria-selected', String(btn.dataset.tab === tabId));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `panel-${tabId}`);
  });
  const meta = TAB_META[tabId];
  if (meta) {
    document.getElementById('topbarTitle').textContent = meta.title;
    document.getElementById('topbarSub').textContent = meta.sub;
  }
  document.getElementById('sidebar')?.classList.remove('open');
  if (tabId === 'history') refreshHistory();
  if (tabId === 'node') refreshNode();
}

async function refreshInvoices() {
  const res = await fetch('/api/invoices').then((r) => r.json());
  state.invoices = res.invoices || [];
  state.nettingSummary = res.nettingSummary;
  renderInvoices();
}

function renderInvoices() {
  const openOnly = state.invoices.filter((i) => i.status === 'OPEN');
  const m = state.nettingSummary?.metrics;
  const btnStart = document.getElementById('btnStartClearingTop');
  btnStart.disabled = openOnly.length === 0;

  if (m) {
    document.getElementById('invKpiGross').textContent = fmtMoney(m.grossVolumeCents);
    document.getElementById('invKpiCount').textContent = `${m.invoiceCount} open invoice${m.invoiceCount === 1 ? '' : 's'} across ${state.nettingSummary.participants.length} SMEs`;
    document.getElementById('invKpiNet').textContent = fmtMoney(m.netVolumeCents);
    document.getElementById('invKpiLegs').textContent = `${m.netTransferCount} net Fiber Hold Invoice${m.netTransferCount === 1 ? '' : 's'}`;
    document.getElementById('invKpiFreed').textContent = fmtMoney(m.cancelledVolumeCents);
    document.getElementById('invKpiSavings').textContent = m.compressionRatio
      ? `${m.savingsPct}% cancelled · ${m.compressionRatio}x compression`
      : '100% cancelled · Zero-cash loop';
  } else {
    document.getElementById('invKpiGross').textContent = fmtMoney(0);
    document.getElementById('invKpiCount').textContent = '0 open invoices';
    document.getElementById('invKpiNet').textContent = fmtMoney(0);
    document.getElementById('invKpiLegs').textContent = '0 Fiber legs';
    document.getElementById('invKpiFreed').textContent = fmtMoney(0);
    document.getElementById('invKpiSavings').textContent = 'Add invoices or upload CSV to detect cycles';
  }

  const tbody = document.getElementById('openInvoicesBody');
  if (state.invoices.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="color:var(--ink-muted);">No invoices in ledger. Add an invoice on the right or upload a CSV.</td></tr>';
    return;
  }

  tbody.innerHTML = state.invoices.map((inv) => `
    <tr>
      <td class="mono">${inv.id}</td>
      <td>${inv.from}</td>
      <td>${inv.to}</td>
      <td class="num-col tnum">${fmtMoney(inv.amountCents)}</td>
      <td><span class="status-text ${inv.status === 'CLEARED' ? 'st-settled' : 'st-open'}">${inv.status}</span></td>
      <td class="num-col">
        ${inv.status === 'OPEN' ? `<button class="btn btn-secondary" style="height:26px;padding:0 10px;font-size:12px;" data-del-inv="${inv.id}">Remove</button>` : '<span style="color:var(--ink-muted);">Cleared</span>'}
      </td>
    </tr>
  `).join('');

  tbody.querySelectorAll('[data-del-inv]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await fetch(`/api/invoices/${btn.dataset.delInv}`, { method: 'DELETE' });
      await refreshInvoices();
    });
  });
}

function renderDebtGraph(cycle) {
  const box = document.getElementById('graphCanvas');
  if (!box) return;
  if (!cycle) {
    box.innerHTML = '<div style="color:var(--ink-muted);font-size:13px;">Start a clearing run from Open invoices to visualize net Fiber legs.</div>';
    return;
  }
  const parties = cycle.participants.map((p) => p.party);
  const n = parties.length;
  const cx = 220;
  const cy = 115;
  const r = 74;

  const coords = new Map();
  parties.forEach((p, i) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    coords.set(p, { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) });
  });

  const grossEdges = cycle.invoices.map((inv) => {
    const a = coords.get(inv.from);
    const b = coords.get(inv.to);
    return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="rgba(255,255,255,0.16)" stroke-width="1.5" stroke-dasharray="4 4"/>`;
  }).join('');

  const netEdges = (cycle.legs || []).map((leg) => {
    const a = coords.get(leg.from);
    const b = coords.get(leg.to);
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const stroke = leg.status === 'Paid' ? '#4ECDC4' : leg.status === 'Cancelled' ? '#D94B5A' : leg.status === 'Received' ? '#D49B42' : '#4ECDC4';
    return `
      <line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${stroke}" stroke-width="2.2"/>
      <rect x="${mx - 28}" y="${my - 10}" width="56" height="20" rx="6" fill="#0A0D0E" stroke="${stroke}" stroke-width="1"/>
      <text x="${mx}" y="${my + 4}" text-anchor="middle" fill="#FFFFFF" font-size="10" font-family="Inter, sans-serif">${fmtMoney(leg.amountCents)}</text>
    `;
  }).join('');

  const nodes = parties.map((p) => {
    const pt = coords.get(p);
    const short = p.length > 14 ? p.slice(0, 13) + '…' : p;
    const isLeft = pt.x < cx - 20;
    const isRight = pt.x > cx + 20;
    const tx = isLeft ? pt.x - 14 : isRight ? pt.x + 14 : pt.x;
    const ty = isLeft || isRight ? pt.y + 4 : pt.y + (pt.y < cy ? -14 : 21);
    const anchor = isLeft ? 'end' : isRight ? 'start' : 'middle';
    return `
      <circle cx="${pt.x}" cy="${pt.y}" r="8" fill="#184744" stroke="#4ECDC4" stroke-width="1.5"/>
      <text x="${tx}" y="${ty}" text-anchor="${anchor}" fill="#D4DCDC" font-size="10.5" font-family="Inter, sans-serif">${short}</text>
    `;
  }).join('');

  box.innerHTML = `<svg viewBox="0 0 440 230" width="100%" height="230" role="img" aria-label="Active netting graph">${grossEdges}${netEdges}${nodes}</svg>`;
}

function renderActiveClearing() {
  const cycle = state.activeCycle;
  renderDebtGraph(cycle);
  const statusEl = document.getElementById('activeCycleStatus');
  const btnLock = document.getElementById('btnLockAll');
  const btnSettle = document.getElementById('btnSettle');
  const btnRollback = document.getElementById('btnRollback');
  const tbody = document.getElementById('legsTableBody');

  if (!cycle) {
    statusEl.textContent = 'No active run';
    statusEl.className = 'status-text st-open';
    document.getElementById('activeCycleId').textContent = '—';
    document.getElementById('activeGrossNet').textContent = '—';
    document.getElementById('activeHash').textContent = '—';
    document.getElementById('activePreimage').textContent = 'Locked until 100% of legs are Received';
    document.getElementById('legsSummary').textContent = '0 net legs';
    tbody.innerHTML = '<tr><td colspan="7" style="color:var(--ink-muted);">No active clearing run. Click "Start clearing run" from Open invoices.</td></tr>';
    btnLock.disabled = true;
    btnSettle.disabled = true;
    btnRollback.disabled = true;
    return;
  }

  statusEl.textContent = cycle.status;
  statusEl.className = `status-text st-${cycle.status.toLowerCase()}`;
  document.getElementById('activeRunTitle').textContent = cycle.title;
  document.getElementById('activeCycleId').textContent = `${cycle.cycleId} (${cycle.mode})`;
  document.getElementById('activeGrossNet').textContent = `${fmtMoney(cycle.metrics.grossVolumeCents)} gross -> ${fmtMoney(cycle.metrics.netVolumeCents)} net (${cycle.metrics.savingsPct}% cancelled)`;
  document.getElementById('activeHash').textContent = cycle.paymentHash;
  document.getElementById('activePreimage').textContent = cycle.revealedPreimage || 'Hidden until 100% of net legs reach Received';

  const hasOpen = cycle.legs.some((l) => l.status === 'Open');
  const allReceived = cycle.legs.length > 0 && cycle.legs.every((l) => l.status === 'Received');
  const terminal = cycle.status === 'SETTLED' || cycle.status === 'ROLLED_BACK';
  btnLock.disabled = terminal || !hasOpen;
  btnSettle.disabled = terminal || !allReceived;
  btnRollback.disabled = terminal || cycle.legs.length === 0;

  document.getElementById('activeAuditLog').innerHTML = cycle.auditLog.map((e) => `
    <li class="audit-item">
      <div class="audit-head"><span>${e.event}</span><span class="tnum">${new Date(e.at).toLocaleTimeString()}</span></div>
      <div>${e.detail}</div>
    </li>
  `).join('');

  document.getElementById('legsSummary').textContent = `${cycle.legs.length} net Fiber Hold Invoice${cycle.legs.length === 1 ? '' : 's'}`;
  if (cycle.legs.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="color:var(--accent-mint);">Zero-cash loop settled immediately — 100% of invoices offset with 0 transfers required.</td></tr>';
    return;
  }

  tbody.innerHTML = cycle.legs.map((leg) => {
    const canLock = leg.status === 'Open' && !terminal;
    const shortInv = leg.invoiceAddress ? `${leg.invoiceAddress.slice(0, 18)}…${leg.invoiceAddress.slice(-8)}` : '—';
    return `
      <tr>
        <td class="mono">${leg.legId}</td>
        <td>${leg.from}</td>
        <td>${leg.to}</td>
        <td class="num-col tnum">${fmtMoney(leg.amountCents)}</td>
        <td class="mono"><button class="btn btn-secondary" style="height:26px;padding:0 8px;font-size:11px;" data-copy-inv="${leg.invoiceAddress || ''}" title="Copy Fiber Hold Invoice">${shortInv}</button></td>
        <td><span class="status-text st-${leg.status.toLowerCase()}">${leg.status}</span></td>
        <td class="num-col">
          ${canLock ? `<button class="btn btn-secondary" style="height:28px;padding:0 10px;font-size:12px;" data-lock-leg="${leg.legId}">Pay / Lock</button>` : '<span style="color:var(--ink-muted);">—</span>'}
        </td>
      </tr>
    `;
  }).join('');

  tbody.querySelectorAll('[data-lock-leg]').forEach((btn) => {
    btn.addEventListener('click', () => lockLeg(btn.dataset.lockLeg));
  });
  tbody.querySelectorAll('[data-copy-inv]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.dataset.copyInv && navigator.clipboard) {
        await navigator.clipboard.writeText(btn.dataset.copyInv);
        showFeedback('clearingFeedback', 'Copied Fiber Hold Invoice address to clipboard.', true);
      }
    });
  });
}

async function startClearingFromOpenInvoices() {
  clearFeedback('invoiceFeedback');
  clearFeedback('clearingFeedback');
  const openOnly = state.invoices.filter((i) => i.status === 'OPEN');
  if (openOnly.length === 0) return showFeedback('invoiceFeedback', 'No open invoices to clear.', false);

  const res = await fetch('/api/cycles', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      title: `SME Clearing Run (${openOnly.length} invoices)`,
      invoices: openOnly
    })
  });
  const data = await res.json();
  if (!res.ok) return showFeedback('invoiceFeedback', data.error, false);
  state.activeCycle = data;
  renderActiveClearing();
  showFeedback('clearingFeedback', `Issued ${data.legs.length} Fiber Hold Invoice(s) under ${data.cycleId}.`, true);
  switchTab('clearing');
}

async function lockLeg(legId) {
  if (!state.activeCycle) return;
  const res = await fetch(`/api/cycles/${state.activeCycle.cycleId}/lock`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(legId ? { legId } : {})
  });
  const data = await res.json();
  if (!res.ok) return showFeedback('clearingFeedback', data.error, false);
  state.activeCycle = data;
  showFeedback('clearingFeedback', legId ? `Payment locked on ${legId} (TLC Accepted).` : 'All counterparty TLCs locked and Accepted in-flight.', true);
  renderActiveClearing();
}

async function settleActive() {
  if (!state.activeCycle) return;
  const res = await fetch(`/api/cycles/${state.activeCycle.cycleId}/settle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}'
  });
  const data = await res.json();
  if (!res.ok) return showFeedback('clearingFeedback', data.error, false);
  state.activeCycle = data;
  showFeedback('clearingFeedback', `Settled atomically in ${data.durationMs}ms — open invoices marked CLEARED.`, true);
  renderActiveClearing();
  await refreshInvoices();
  await refreshNode();
}

async function cancelActive() {
  if (!state.activeCycle) return;
  const res = await fetch(`/api/cycles/${state.activeCycle.cycleId}/rollback`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: 'Cancelled before full counterparty funding', defaultingParty: state.activeCycle.legs[0]?.from })
  });
  const data = await res.json();
  if (!res.ok) return showFeedback('clearingFeedback', data.error, false);
  state.activeCycle = data;
  showFeedback('clearingFeedback', `Cancelled all held Fiber invoices in ${data.durationMs}ms at $0 fee.`, false);
  renderActiveClearing();
}

async function refreshHistory() {
  const res = await fetch('/api/cycles').then((r) => r.json());
  state.cycles = res.cycles || [];
  renderHistoryTable();
}

function downloadReceipt(cycle) {
  const blob = new Blob([JSON.stringify(cycle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${cycle.cycleId}-netclear-receipt.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function renderHistoryTable() {
  const tbody = document.getElementById('ledgerTableBody');
  const rows = state.filter === 'ALL' ? state.cycles : state.cycles.filter((c) => c.status === state.filter);
  if (rows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="color:var(--ink-muted);">No clearing runs recorded yet.</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((c) => `
    <tr>
      <td class="mono">${c.cycleId}</td>
      <td>${c.title}</td>
      <td class="num-col tnum">${fmtMoney(c.metrics.grossVolumeCents)}</td>
      <td class="num-col tnum">${fmtMoney(c.metrics.netVolumeCents)}</td>
      <td><span class="status-text st-${c.status.toLowerCase()}">${c.status}</span></td>
      <td class="mono">${c.mode}</td>
      <td class="num-col" style="display:flex;gap:6px;justify-content:flex-end;">
        <button class="btn btn-secondary" style="height:28px;padding:0 10px;font-size:12px;" data-open-run="${c.cycleId}">Open</button>
        <button class="btn btn-secondary" style="height:28px;padding:0 10px;font-size:12px;" data-dl-run="${c.cycleId}">JSON</button>
      </td>
    </tr>
  `).join('');

  tbody.querySelectorAll('[data-open-run]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = state.cycles.find((x) => x.cycleId === btn.dataset.openRun);
      if (found) {
        state.activeCycle = found;
        renderActiveClearing();
        switchTab('clearing');
      }
    });
  });
  tbody.querySelectorAll('[data-dl-run]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = state.cycles.find((x) => x.cycleId === btn.dataset.dlRun);
      if (found) downloadReceipt(found);
    });
  });
}

async function refreshNode() {
  const [health, fx, ch] = await Promise.all([
    fetch('/api/health').then((r) => r.json()),
    fetch('/api/fx').then((r) => r.json()),
    fetch('/api/fiber/channels').then((r) => r.json())
  ]);
  state.fx = fx;

  const isLive = health.mode === 'live_testnet';
  document.getElementById('sidebarModeDot').className = `dot ${isLive ? 'dot-live' : 'dot-sim'}`;
  document.getElementById('sidebarModeText').textContent = `mode: ${health.mode}`;
  document.getElementById('nodeMode').textContent = health.mode;
  document.getElementById('nodeVersion').textContent = health.fiber?.nodeInfo?.version || 'fnn v0.10.1 (local sim)';
  document.getElementById('nodeFx').textContent = `${fx.source} (${fx.updatedAt})`;

  const listEl = document.getElementById('channelsList');
  const channels = ch.channels || [];
  if (channels.length === 0) {
    listEl.innerHTML = '<div style="color:var(--ink-secondary);">No live remote channels connected (running local_protocol_sim). Set FIBER_RPC_URL to bind a live fnn v0.10.1 node.</div>';
  } else {
    listEl.innerHTML = channels.map((c) => `
      <div class="proof-kv"><div class="proof-k">Channel ID</div><div class="proof-v mono">${c.channel_id}</div></div>
      <div class="proof-kv"><div class="proof-k">State</div><div class="proof-v"><span class="status-text st-settled">${c.state?.state_name || 'Ready'}</span></div></div>
      <div class="proof-kv"><div class="proof-k">Local balance (Payer)</div><div class="proof-v tnum">${hexShannonsToCkb(c.local_balance)}</div></div>
      <div class="proof-kv"><div class="proof-k">Remote balance (Receiver)</div><div class="proof-v tnum">${hexShannonsToCkb(c.remote_balance)}</div></div>
    `).join('');
  }
}

async function boot() {
  document.querySelectorAll('.nav-item[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
  document.getElementById('btnMobileMenu')?.addEventListener('click', () => {
    document.getElementById('sidebar')?.classList.toggle('open');
  });
  document.getElementById('currencySelect')?.addEventListener('change', (e) => {
    state.currency = e.target.value;
    renderInvoices();
    renderActiveClearing();
    renderHistoryTable();
  });
  document.getElementById('btnStartClearingTop')?.addEventListener('click', startClearingFromOpenInvoices);
  document.getElementById('btnLockAll')?.addEventListener('click', () => lockLeg(null));
  document.getElementById('btnSettle')?.addEventListener('click', settleActive);
  document.getElementById('btnRollback')?.addEventListener('click', cancelActive);
  document.getElementById('btnRefreshNode')?.addEventListener('click', refreshNode);

  document.getElementById('addInvoiceForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFeedback('invoiceFeedback');
    const body = {
      from: document.getElementById('invFrom').value,
      to: document.getElementById('invTo').value,
      amountUsd: Number(document.getElementById('invAmount').value),
      dueDate: document.getElementById('invDue').value,
      memo: document.getElementById('invMemo').value
    };
    const res = await fetch('/api/invoices', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok) return showFeedback('invoiceFeedback', data.error, false);
    e.target.reset();
    showFeedback('invoiceFeedback', `Added invoice ${data.id} to open ledger.`, true);
    await refreshInvoices();
  });

  document.getElementById('loadSampleSelect')?.addEventListener('change', async (e) => {
    const presetId = e.target.value;
    if (!presetId) return;
    await fetch('/api/invoices/load-ring', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ presetId })
    });
    e.target.value = '';
    showFeedback('invoiceFeedback', 'Loaded SME supply-chain invoices into open ledger.', true);
    await refreshInvoices();
  });

  document.getElementById('csvFileInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const csv = await file.text();
    const res = await fetch('/api/invoices/import-csv', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ csv, replace: false })
    });
    const data = await res.json();
    if (!res.ok) return showFeedback('invoiceFeedback', data.error, false);
    showFeedback('invoiceFeedback', `Imported ${data.added} invoice(s) from ${file.name}.`, true);
    e.target.value = '';
    await refreshInvoices();
  });

  document.querySelectorAll('.seg-btn[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter;
      document.querySelectorAll('.seg-btn[data-filter]').forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
      renderHistoryTable();
    });
  });

  await Promise.all([refreshNode(), refreshInvoices()]);
  renderActiveClearing();
}

boot();
