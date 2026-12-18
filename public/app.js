// NetClear Landing Page — Motion Choreography + Live Backend API Wiring

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// 1. Word-by-word blur reveal splitter (preserves two-tone child spans and screen-reader label)
function prepareWordReveals() {
  document.querySelectorAll('[data-word-reveal]').forEach((el) => {
    const fullText = el.textContent.replace(/\s+/g, ' ').trim();
    el.setAttribute('aria-label', fullText);
    let wordIndex = 0;

    const wrapTextNodes = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const parts = node.textContent.split(/(\s+)/);
        const frag = document.createDocumentFragment();
        for (const part of parts) {
          if (!part) continue;
          if (/^\s+$/.test(part)) {
            frag.appendChild(document.createTextNode(part));
          } else {
            const span = document.createElement('span');
            span.className = 'reveal-word';
            span.style.setProperty('--i', String(wordIndex++));
            span.textContent = part;
            frag.appendChild(span);
          }
        }
        node.parentNode.replaceChild(frag, node);
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        [...node.childNodes].forEach(wrapTextNodes);
      }
    };

    [...el.childNodes].forEach(wrapTextNodes);
  });
}

// 2. IntersectionObserver reveal (runs once, never flickers; reduced-motion snaps immediately)
function initScrollReveals() {
  const sections = document.querySelectorAll('[data-reveal]');
  if (prefersReducedMotion || !('IntersectionObserver' in window)) {
    sections.forEach((s) => s.classList.add('is-visible'));
    return;
  }

  // Trigger hero immediately on load
  const hero = document.querySelector('.hero-inner[data-reveal]');
  if (hero) requestAnimationFrame(() => hero.classList.add('is-visible'));

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.14, rootMargin: '0px 0px -6% 0px' }
  );

  sections.forEach((s) => {
    if (s !== hero) observer.observe(s);
  });
}

// 3. Spring-damped cursor spotlight in Section 5 (lerp 0.075, stops rAF when settled)
function initSpotlight() {
  if (prefersReducedMotion) return;
  const band = document.getElementById('spotlight');
  const orb = document.getElementById('spotlightOrb');
  if (!band || !orb) return;

  let tx = band.clientWidth * 0.3;
  let ty = band.clientHeight * 0.45;
  let cx = tx;
  let cy = ty;
  let rafId = null;

  const tick = () => {
    cx += (tx - cx) * 0.075;
    cy += (ty - cy) * 0.075;
    orb.style.transform = `translate3d(${cx - 320}px, ${cy - 320}px, 0)`;
    if (Math.hypot(tx - cx, ty - cy) > 0.6) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  };

  band.addEventListener('pointermove', (e) => {
    const rect = band.getBoundingClientRect();
    tx = e.clientX - rect.left;
    ty = e.clientY - rect.top;
    if (!rafId) rafId = requestAnimationFrame(tick);
  });
}

// 4. Live Interactive Netting & Rollback Widget wired to real NetClear REST API
function formatUsd(cents) {
  return '$' + (cents / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

async function initLiveWidgets() {
  const tabs = document.querySelectorAll('.preset-tab');
  const nameEl = document.getElementById('widgetPresetName');
  const netEl = document.getElementById('widgetNetVal');
  const grossEl = document.getElementById('widgetGrossVal');
  const savedEl = document.getElementById('widgetSavedPct');
  const dockStatus = document.getElementById('dockStatusLabel');
  const dockCancelled = document.getElementById('dockCancelledVal');
  const dockRatio = document.getElementById('dockRatioVal');
  const dockBar = document.getElementById('dockBarFill');
  const rollbackNote = document.getElementById('rollbackLiveNote');
  const healthEl = document.getElementById('liveHealthMode');
  const btnSettle = document.getElementById('btnRunSettle');
  const btnRollback = document.getElementById('btnRunRollback');

  let presets = [];
  let activeIdx = 0;

  try {
    const [healthRes, presetsRes] = await Promise.all([
      fetch('/api/health').then((r) => r.json()),
      fetch('/api/judge/presets').then((r) => r.json())
    ]);
    if (healthEl) {
      healthEl.textContent = `Backend live · mode: ${healthRes.mode}`;
    }
    presets = presetsRes.presets || [];
  } catch {
    if (healthEl) healthEl.textContent = 'Start backend with npm start';
    return;
  }

  async function renderPreset(idx) {
    activeIdx = idx;
    const preset = presets[idx];
    if (!preset) return;

    tabs.forEach((t, i) => t.setAttribute('aria-selected', String(i === idx)));
    const preview = await fetch('/api/cycles/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ invoices: preset.invoices })
    }).then((r) => r.json());

    const m = preview.metrics;
    const cleanLabels = {
      'jakarta-fnb-loop': 'Jakarta F&B supply ring',
      'bandung-textile-zero-cash': 'Bandung textile zero-cash loop',
      'sea-cross-border-freight': 'SEA cross-border freight ring'
    };
    nameEl.textContent = cleanLabels[preset.presetId] || preset.title;
    netEl.textContent = formatUsd(m.netVolumeCents);
    grossEl.textContent = `Gross ${formatUsd(m.grossVolumeCents)}`;
    savedEl.textContent = `${m.savingsPct}% cancelled`;
    dockStatus.textContent = `${m.netTransferCount} Fiber net leg${m.netTransferCount === 1 ? '' : 's'}`;
    dockCancelled.textContent = `${formatUsd(m.cancelledVolumeCents)} freed`;
    dockRatio.textContent = m.compressionRatio ? `${m.compressionRatio}x` : 'Zero-cash';
    dockBar.style.width = `${Math.min(100, Math.max(8, m.savingsPct))}%`;
  }

  tabs.forEach((btn) => {
    btn.addEventListener('click', () => renderPreset(Number(btn.dataset.preset)));
  });

  btnSettle?.addEventListener('click', async () => {
    const preset = presets[activeIdx];
    if (!preset) return;
    dockStatus.textContent = 'Locking TLCs...';
    const created = await fetch('/api/cycles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: preset.title, invoices: preset.invoices })
    }).then((r) => r.json());

    if (created.legs.length > 0) {
      await fetch(`/api/cycles/${created.cycleId}/lock`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      const settled = await fetch(`/api/cycles/${created.cycleId}/settle`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.json());
      dockStatus.textContent = `Settled in ${settled.durationMs}ms · ${settled.mode}`;
    } else {
      dockStatus.textContent = `Zero-cash cleared in 0ms · ${created.mode}`;
    }
  });

  btnRollback?.addEventListener('click', async () => {
    const preset = presets[activeIdx];
    if (!preset) return;
    const created = await fetch('/api/cycles', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: `${preset.title} (Default Sim)`, invoices: preset.invoices })
    }).then((r) => r.json());

    if (created.legs.length > 0) {
      await fetch(`/api/cycles/${created.cycleId}/lock`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ legId: created.legs[0].legId })
      });
      const rolled = await fetch(`/api/cycles/${created.cycleId}/rollback`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ reason: 'Counterparty stalled on leg 2', defaultingParty: created.legs[0].from })
      }).then((r) => r.json());
      dockStatus.textContent = `Rolled back in ${rolled.durationMs}ms · $0 fee`;
      if (rollbackNote) {
        rollbackNote.textContent = `Live API rollback (${rolled.cycleId}): all held legs Cancelled in ${rolled.durationMs}ms at $0 fee.`;
      }
    } else {
      dockStatus.textContent = 'Zero-cash loop has no legs to default';
    }
  });

  if (presets.length > 0) await renderPreset(0);
}

prepareWordReveals();
initScrollReveals();
initSpotlight();
initLiveWidgets();
