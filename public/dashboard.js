// NetClear Dashboard — 100% Live API Wiring (Zero Mock Data)

const TAB_META = {
  clearing: {
    title: 'Clearing lab',
    sub: 'Collapse circular SME payables and execute atomic Fiber Hold Invoices'
  },
  import: {
    title: 'CSV & custom ring',
    sub: 'Upload or paste open SME payables to compute exact integer-cent netting'
  },
  ledger: {
    title: 'Cycle ledger',
    sub: 'Audit every issued, settled, and rolled-back clearing cycle'
  },
  proof: {
    title: 'Testnet proof',
    sub: 'Verifiable CKB Testnet channel receipts and live backend telemetry'
  }
};

const SYMBOLS = { USD: '$', IDR: 'Rp ', SGD: 'S$', MYR: 'RM ', PHP: '₱', NGN: '₦' };

const state = {
  presets: [],
  activePresetIdx: 0,
  preview: null,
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
  if (tabId === 'ledger') refreshLedger();
}

function renderDebtGraph(data) {
  const box = document.getElementById('graphCanvas');
  if (!box || !data) return;
  const parties = data.participants.map((p) => p.party);
  const n = parties.length;
  const cx = 220;
  const cy = 115;
  const r = 78;

  const coords = new Map();
  parties.forEach((p, i) => {
    const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
    coords.set(p, { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) });
  });

  const grossEdges = data.invoices.map((inv) => {
    const a = coords.get(inv.from);
    const b = coords.get(inv.to);
    return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="rgba(255,255,255,0.16)" stroke-width="1.5" stroke-dasharray="4 4"/>`;
  }).join('');

  const netEdges = (data.legs || data.netLegs || []).map((leg) => {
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

  box.innerHTML = `
    <svg viewBox="0 0 440 230" width="100%" height="230" role="img" aria-label="Multilateral netting graph">
      ${grossEdges}
      ${netEdges}
      ${nodes}
    </svg>
  `;
}

function renderActiveView() {
  const source = state.activeCycle || state.preview;
  if (!source) return;
  const m = source.metrics;

  document.getElementById('kpiGross').textContent = fmtMoney(m.grossVolumeCents);
  document.getElementById('kpiGrossSub').textContent = `${m.invoiceCount} invoices across ${source.participants.length} SMEs`;
  document.getElementById('kpiNet').textContent = fmtMoney(m.netVolumeCents);
  document.getElementById('kpiNetSub').textContent = `${m.netTransferCount} Hold-Invoice leg${m.netTransferCount === 1 ? '' : 's'}`;
  document.getElementById('kpiFreed').textContent = fmtMoney(m.cancelledVolumeCents);
  document.getElementById('kpiSavings').textContent = m.compressionRatio
    ? `${m.savingsPct}% cancelled · ${m.compressionRatio}x compression`
    : '100% cancelled · Zero-cash loop';

  document.getElementById('activeFeeSaved').textContent = `${fmtMoney(m.estimatedFeeSavingsCents)} saved vs 2.5% bank wire`;
  renderDebtGraph(source);

  const cycle = state.activeCycle;
  const statusEl = document.getElementById('activeCycleStatus');
  const btnLock = document.getElementById('btnLockAll');
  const btnSettle = document.getElementById('btnSettle');
  const btnRollback = document.getElementById('btnRollback');

  if (!cycle) {
    statusEl.textContent = 'Preview only';
    statusEl.className = 'status-text st-open';
    document.getElementById('activeCycleId').textContent = 'Not issued yet';
    document.getElementById('activeHash').textContent = '—';
    document.getElementById('activePreimage').textContent = 'Hidden until 100% TLCs Accepted';
    document.getElementById('activeAuditLog').innerHTML = '<li class="audit-item">Click "1. Issue Hold Invoices" to generate CSPRNG payment_hash and lock net legs.</li>';
    btnLock.disabled = true;
    btnSettle.disabled = true;
    btnRollback.disabled = true;
  } else {
    statusEl.textContent = cycle.status;
    statusEl.className = `status-text st-${cycle.status.toLowerCase()}`;
    document.getElementById('activeCycleId').textContent = `${cycle.cycleId} (${cycle.mode})`;
    document.getElementById('activeHash').textContent = cycle.paymentHash;
    document.getElementById('activePreimage').textContent = cycle.revealedPreimage || 'Hidden until 100% TLCs Accepted';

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
  }

  const legs = cycle ? cycle.legs : source.netLegs;
  document.getElementById('legsSummary').textContent = `${legs.length} net transfer${legs.length === 1 ? '' : 's'}`;
  const tbody = document.getElementById('legsTableBody');
  if (legs.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" style="color: var(--accent-mint);">Pure zero-cash loop — 100% of gross debt cancelled with 0 Fiber transfers needed.</td></tr>';
  } else {
    tbody.innerHTML = legs.map((leg) => {
      const st = leg.status || 'Preview';
      const canLockOne = cycle && leg.status === 'Open' && cycle.status !== 'ROLLED_BACK' && cycle.status !== 'SETTLED';
      return `
        <tr>
          <td class="mono">${leg.legId}</td>
          <td>${leg.from}</td>
          <td>${leg.to}</td>
          <td class="num-col tnum">${fmtMoney(leg.amountCents)}</td>
          <td><span class="status-text st-${st.toLowerCase()}">${st}</span></td>
          <td class="num-col">
            ${canLockOne ? `<button class="btn btn-secondary" style="height:28px;padding:0 10px;font-size:12px;" data-lock-leg="${leg.legId}">Lock TLC</button>` : '<span style="color:var(--ink-muted)">—</span>'}
          </td>
        </tr>
      `;
    }).join('');
    tbody.querySelectorAll('[data-lock-leg]').forEach((btn) => {
      btn.addEventListener('click', () => lockLeg(btn.dataset.lockLeg));
    });
  }
}

async function selectPreset(idx) {
  state.activePresetIdx = idx;
  state.activeCycle = null;
  clearFeedback('labFeedback');
  document.querySelectorAll('.seg-btn[data-preset]').forEach((b, i) => {
    b.setAttribute('aria-selected', String(i === idx));
  });
  const preset = state.presets[idx];
  if (!preset) return;
  const res = await fetch('/api/cycles/preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ invoices: preset.invoices })
  });
  state.preview = await res.json();
  renderActiveView();
}

async function issueCycle() {
  const preset = state.presets[state.activePresetIdx];
  if (!preset) return;
  const res = await fetch('/api/cycles', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: preset.title, invoices: preset.invoices })
  });
  const data = await res.json();
  if (!res.ok) return showFeedback('labFeedback', data.error, false);
  state.activeCycle = data;
  showFeedback('labFeedback', `Issued ${data.legs.length} Hold Invoice(s) under ${data.cycleId}.`, true);
  renderActiveView();
}

async function lockLeg(legId) {
  if (!state.activeCycle) return;
  const res = await fetch(`/api/cycles/${state.activeCycle.cycleId}/lock`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(legId ? { legId } : {})
  });
  const data = await res.json();
  if (!res.ok) return showFeedback('labFeedback', data.error, false);
  state.activeCycle = data;
  showFeedback('labFeedback', legId ? `Locked TLC on ${legId}.` : 'All net-payer TLCs are now Accepted in-flight.', true);
  renderActiveView();
}

async function settleCycle() {
  if (!state.activeCycle) return;
  const res = await fetch(`/api/cycles/${state.activeCycle.cycleId}/settle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}'
  });
  const data = await res.json();
  if (!res.ok) return showFeedback('labFeedback', data.error, false);
  state.activeCycle = data;
  showFeedback('labFeedback', `Atomic settle_invoice completed in ${data.durationMs}ms — preimage revealed.`, true);
  renderActiveView();
}

async function rollbackCycle() {
  if (!state.activeCycle) return;
  const res = await fetch(`/api/cycles/${state.activeCycle.cycleId}/rollback`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reason: 'Counterparty stalled before settlement', defaultingParty: state.activeCycle.legs[0]?.from })
  });
  const data = await res.json();
  if (!res.ok) return showFeedback('labFeedback', data.error, false);
  state.activeCycle = data;
  showFeedback('labFeedback', `Atomic cancel_invoice rolled back all held legs in ${data.durationMs}ms at $0 fee.`, false);
  renderActiveView();
}

async function refreshLedger() {
  const res = await fetch('/api/cycles');
  const data = await res.json();
  state.cycles = data.cycles || [];
  renderLedgerTable();
}

function renderLedgerTable() {
  const tbody = document.getElementById('ledgerTableBody');
  const filtered = state.filter === 'ALL' ? state.cycles : state.cycles.filter((c) => c.status === state.filter);
  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="color: var(--ink-muted);">No clearing cycles yet. Issue a cycle in Clearing lab or import a CSV.</td></tr>';
    return;
  }
  tbody.innerHTML = filtered.map((c) => `
    <tr>
      <td class="mono">${c.cycleId}</td>
      <td>${c.title}</td>
      <td class="num-col tnum">${fmtMoney(c.metrics.grossVolumeCents)}</td>
      <td class="num-col tnum">${fmtMoney(c.metrics.netVolumeCents)}</td>
      <td><span class="status-text st-${c.status.toLowerCase()}">${c.status}</span></td>
      <td class="mono">${c.mode}</td>
      <td class="num-col"><button class="btn btn-secondary" style="height:28px;padding:0 10px;font-size:12px;" data-inspect="${c.cycleId}">Open</button></td>
    </tr>
  `).join('');
  tbody.querySelectorAll('[data-inspect]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = state.cycles.find((x) => x.cycleId === btn.dataset.inspect);
      if (found) {
        state.activeCycle = found;
        renderActiveView();
        switchTab('clearing');
      }
    });
  });
}

async function previewCsv() {
  clearFeedback('csvFeedback');
  const csv = document.getElementById('csvInput').value;
  try {
    const lines = csv.trim().split(/\r?\n/).filter(Boolean);
    const invoices = lines.slice(1).map((line) => {
      const [from, to, amountUsd, memo = ''] = line.split(',').map((s) => s.trim());
      return { from, to, amountCents: Math.round(Number(amountUsd) * 100), memo };
    });
    const res = await fetch('/api/cycles/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ invoices })
    });
    const data = await res.json();
    if (!res.ok) return showFeedback('csvFeedback', data.error, false);
    const m = data.metrics;
    document.getElementById('csvPreviewOutput').innerHTML = `
      <div class="proof-kv"><div class="proof-k">Gross payables</div><div class="proof-v tnum">${fmtMoney(m.grossVolumeCents)}</div></div>
      <div class="proof-kv"><div class="proof-k">Net Fiber residual</div><div class="proof-v tnum">${fmtMoney(m.netVolumeCents)} (${m.netTransferCount} legs)</div></div>
      <div class="proof-kv"><div class="proof-k">Debt cancelled</div><div class="proof-v tnum" style="color:var(--accent-mint);">${fmtMoney(m.cancelledVolumeCents)} (${m.savingsPct}%)</div></div>
    `;
  } catch (e) {
    showFeedback('csvFeedback', e.message, false);
  }
}

async function importCsv() {
  clearFeedback('csvFeedback');
  const title = document.getElementById('csvTitle').value.trim() || 'CSV Imported Cycle';
  const csv = document.getElementById('csvInput').value;
  const res = await fetch('/api/cycles/import-csv', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title, csv })
  });
  const data = await res.json();
  if (!res.ok) return showFeedback('csvFeedback', data.error, false);
  state.activeCycle = data;
  renderActiveView();
  showFeedback('labFeedback', `Imported CSV ring as ${data.cycleId} (${data.legs.length} Hold Invoices).`, true);
  switchTab('clearing');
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
    renderActiveView();
    renderLedgerTable();
  });
  document.querySelectorAll('.seg-btn[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => selectPreset(Number(btn.dataset.preset)));
  });
  document.querySelectorAll('.seg-btn[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.filter = btn.dataset.filter;
      document.querySelectorAll('.seg-btn[data-filter]').forEach((b) => b.setAttribute('aria-selected', String(b === btn)));
      renderLedgerTable();
    });
  });

  document.getElementById('btnCreateCycle')?.addEventListener('click', issueCycle);
  document.getElementById('btnLockAll')?.addEventListener('click', () => lockLeg(null));
  document.getElementById('btnSettle')?.addEventListener('click', settleCycle);
  document.getElementById('btnRollback')?.addEventListener('click', rollbackCycle);
  document.getElementById('btnPreviewCsv')?.addEventListener('click', previewCsv);
  document.getElementById('btnImportCsv')?.addEventListener('click', importCsv);

  const [health, fx, presetsData] = await Promise.all([
    fetch('/api/health').then((r) => r.json()),
    fetch('/api/fx').then((r) => r.json()),
    fetch('/api/judge/presets').then((r) => r.json())
  ]);

  state.fx = fx;
  state.presets = presetsData.presets || [];

  const isLive = health.mode === 'live_testnet';
  document.getElementById('sidebarModeDot').className = `dot ${isLive ? 'dot-live' : 'dot-sim'}`;
  document.getElementById('sidebarModeText').textContent = `mode: ${health.mode}`;
  document.getElementById('proofMode').textContent = health.mode;
  document.getElementById('proofFxSource').textContent = `${fx.source} (${fx.updatedAt})`;

  if (state.presets.length > 0) await selectPreset(0);
}

boot();
