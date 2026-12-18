import crypto from 'node:crypto';
import { computeNetting } from './netting.mjs';
import { sha256Hex } from './fiber.mjs';

const MIN_TLC_EXPIRY_SECONDS = 120;
const fmtUsd = (c) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export class ClearingCoordinator {
  constructor(fiberAdapter) {
    this.fiber = fiberAdapter;
    this.cycles = new Map();
    this._secrets = new Map(); // cycleId -> 0x-prefixed 32-byte CSPRNG preimage (never leaked before SETTLED)
  }

  async createCycle({ title = 'SME Clearing Cycle', invoices, expirySeconds = 600 }) {
    if (!Number.isSafeInteger(expirySeconds) || expirySeconds < MIN_TLC_EXPIRY_SECONDS) {
      throw new Error(`expirySeconds must be >= ${MIN_TLC_EXPIRY_SECONDS} to protect multi-leg TLC settlement`);
    }
    const netting = computeNetting(invoices);
    const cycleId = `CYC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const preimage = '0x' + crypto.randomBytes(32).toString('hex');
    const paymentHash = sha256Hex(preimage);

    const legs = [];
    const legSecrets = new Map();
    const uniquePerLeg = this.fiber.mode === 'live_testnet' && netting.netLegs.length > 1;
    for (const leg of netting.netLegs) {
      const legPreimage = uniquePerLeg ? '0x' + crypto.randomBytes(32).toString('hex') : preimage;
      const legHash = uniquePerLeg ? sha256Hex(legPreimage) : paymentHash;
      const inv = await this.fiber.newHoldInvoice({
        legId: leg.legId,
        receiver: leg.to,
        amountCents: leg.amountCents,
        paymentHash: legHash,
        expirySeconds,
        description: `${cycleId}:${leg.from}->${leg.to}`
      });
      legSecrets.set(leg.legId, legPreimage);
      legs.push({
        ...leg,
        invoiceAddress: inv.invoiceAddress,
        amountShannonsHex: inv.amountShannonsHex,
        paymentHash: legHash,
        status: inv.status
      });
    }

    const cycle = {
      cycleId,
      title,
      mode: this.fiber.mode,
      status: legs.length === 0 ? 'SETTLED' : 'OPEN',
      paymentHash,
      revealedPreimage: legs.length === 0 ? preimage : null,
      expirySeconds,
      createdAt: new Date().toISOString(),
      settledAt: legs.length === 0 ? new Date().toISOString() : null,
      rolledBackAt: null,
      rollbackReason: null,
      defaultingParty: null,
      durationMs: legs.length === 0 ? 0 : null,
      ...netting,
      legs,
      auditLog: [
        {
          at: new Date().toISOString(),
          event: 'CYCLE_CREATED',
          detail: `Gross ${fmtUsd(netting.metrics.grossVolumeCents)} collapsed to ${fmtUsd(netting.metrics.netVolumeCents)} (${legs.length} Hold Invoices, hash ${paymentHash.slice(0, 14)}...)`
        }
      ]
    };

    this.cycles.set(cycleId, cycle);
    if (legs.length > 0) this._secrets.set(cycleId, { master: preimage, legSecrets });
    return this.getCycle(cycleId);
  }

  getCycle(cycleId) {
    const cycle = this.cycles.get(cycleId);
    if (!cycle) throw new Error(`cycle ${cycleId} not found`);
    return structuredClone(cycle);
  }

  listCycles() {
    return [...this.cycles.values()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((c) => structuredClone(c));
  }

  async lockLeg(cycleId, legId) {
    const cycle = this.cycles.get(cycleId);
    if (!cycle) throw new Error(`cycle ${cycleId} not found`);
    if (cycle.status === 'SETTLED' || cycle.status === 'ROLLED_BACK') {
      throw new Error(`cannot lock leg on ${cycle.status} cycle`);
    }
    const leg = cycle.legs.find((l) => l.legId === legId);
    if (!leg) throw new Error(`leg ${legId} not found in ${cycleId}`);

    await this.fiber.lockPayment({
      receiver: leg.to,
      invoiceAddress: leg.invoiceAddress,
      paymentHash: leg.paymentHash
    });
    leg.status = 'Received';
    leg.lockedAt = new Date().toISOString();

    const allReceived = cycle.legs.every((l) => l.status === 'Received');
    cycle.status = allReceived ? 'ACCEPTED' : 'LOCKING';
    cycle.auditLog.push({
      at: leg.lockedAt,
      event: 'TLC_ACCEPTED',
      detail: `${leg.from} locked ${fmtUsd(leg.amountCents)} for ${leg.to} (${leg.legId})`
    });
    return this.getCycle(cycleId);
  }

  async lockAllLegs(cycleId) {
    const cycle = this.cycles.get(cycleId);
    if (!cycle) throw new Error(`cycle ${cycleId} not found`);
    for (const leg of cycle.legs) {
      if (leg.status === 'Open') await this.lockLeg(cycleId, leg.legId);
    }
    return this.getCycle(cycleId);
  }

  async settleCycle(cycleId) {
    const cycle = this.cycles.get(cycleId);
    if (!cycle) throw new Error(`cycle ${cycleId} not found`);
    if (cycle.status === 'SETTLED') return this.getCycle(cycleId);
    if (cycle.status === 'ROLLED_BACK') throw new Error('cannot settle a rolled-back cycle');

    const unlocked = cycle.legs.filter((l) => l.status !== 'Received');
    if (unlocked.length > 0) {
      throw new Error(`atomic guard: ${unlocked.length} net leg(s) not yet Received (${unlocked.map((l) => l.legId).join(', ')})`);
    }

    const secretBundle = this._secrets.get(cycleId);
    if (!secretBundle) throw new Error('clearing secret unavailable');

    const t0 = performance.now();
    for (const leg of cycle.legs) {
      const res = await this.fiber.settleInvoice({
        receiver: leg.to,
        paymentHash: leg.paymentHash,
        paymentPreimage: secretBundle.legSecrets.get(leg.legId) || secretBundle.master
      });
      leg.status = res.status;
      leg.settledAt = res.settledAt;
    }

    const preimage = secretBundle.master;

    cycle.status = 'SETTLED';
    cycle.revealedPreimage = preimage;
    cycle.settledAt = new Date().toISOString();
    cycle.durationMs = Math.max(1, Math.round(performance.now() - t0));
    cycle.auditLog.push({
      at: cycle.settledAt,
      event: 'ATOMIC_SETTLED',
      detail: `Revealed preimage ${preimage.slice(0, 14)}... — cleared ${fmtUsd(cycle.metrics.grossVolumeCents)} gross moving ${fmtUsd(cycle.metrics.netVolumeCents)} net in ${cycle.durationMs}ms`
    });
    return this.getCycle(cycleId);
  }

  async rollbackCycle(cycleId, { reason = 'Counterparty failed to lock TLC', defaultingParty = null } = {}) {
    const cycle = this.cycles.get(cycleId);
    if (!cycle) throw new Error(`cycle ${cycleId} not found`);
    if (cycle.status === 'SETTLED') throw new Error('cannot rollback an already settled cycle');
    if (cycle.status === 'ROLLED_BACK') return this.getCycle(cycleId);

    const t0 = performance.now();
    // Destroy preimage immediately so no partial leg can ever be settled.
    this._secrets.delete(cycleId);

    for (const leg of cycle.legs) {
      if (leg.status !== 'Cancelled') {
        const res = await this.fiber.cancelInvoice({
          receiver: leg.to,
          paymentHash: leg.paymentHash
        });
        leg.status = res.status;
        leg.cancelledAt = res.cancelledAt;
      }
    }

    cycle.status = 'ROLLED_BACK';
    cycle.rolledBackAt = new Date().toISOString();
    cycle.rollbackReason = reason;
    cycle.defaultingParty = defaultingParty;
    cycle.durationMs = Math.max(1, Math.round(performance.now() - t0));
    cycle.auditLog.push({
      at: cycle.rolledBackAt,
      event: 'ATOMIC_ROLLBACK',
      detail: `cancel_invoice released all held TLCs in ${cycle.durationMs}ms at $0 on-chain fee (${reason})`
    });
    return this.getCycle(cycleId);
  }
}
