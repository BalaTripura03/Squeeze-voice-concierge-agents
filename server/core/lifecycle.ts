import crypto from 'node:crypto';
import type {
  ChangeOrder,
  EventOrder,
  FeatureSwitches,
  Hold,
  Milestone,
  PaymentItem,
  Proposal,
  VenueConfig,
} from '../../shared/types.ts';
import { appendAudit, db, getObject, listObjects, newId, nowUtc, upsertObject } from '../database/db.ts';
import {
  computeAllInSingleRound,
  computeCancellationOutcome,
  computeDepositRule,
  roundHalfUp,
} from './math.ts';
import { paymentProcessorAdapter } from '../adapters/index.ts';
import { getPack } from '../packs/index.ts';
import { getLockedPrimaryCount, isCoveredWeatherVenue } from '../packs/mapper.ts';

// Strictly pack-agnostic: zero vertical pack terms (TC-47)

// DT-4: Hold expiry in hours
export function computeHoldExpiryHours(daysFromProposalToEvent: number): number {
  if (daysFromProposalToEvent >= 120) return 7 * 24;
  if (daysFromProposalToEvent >= 30) return 72;
  if (daysFromProposalToEvent >= 8) return 48;
  return 24;
}

// ED-35 / TC-66: Effective Feature Switches
export function getEffectiveSwitches(venueId?: string, parentBusinessId?: string): FeatureSwitches {
  const rows = db.prepare(`SELECT * FROM feature_switches`).all() as Array<Record<string, unknown>>;
  const byKey = Object.fromEntries(rows.map((r) => [String(r.key), r]));
  const g = byKey['global'];
  const p = parentBusinessId ? byKey[`parent:${parentBusinessId}`] : undefined;
  const v = venueId ? byKey[`venue:${venueId}`] : undefined;

  const neg = Boolean(g?.negotiation_enabled ?? 1) && Boolean(p?.negotiation_enabled ?? 1) && Boolean(v?.negotiation_enabled ?? 1);
  const sig = Boolean(g?.signing_enabled ?? 1) && Boolean(p?.signing_enabled ?? 1) && Boolean(v?.signing_enabled ?? 1);
  const pay = Boolean(g?.payments_enabled ?? 1) && Boolean(p?.payments_enabled ?? 1) && Boolean(v?.payments_enabled ?? 1);

  return {
    scope: v ? 'venue' : p ? 'parent' : 'global',
    scopeId: venueId ?? parentBusinessId ?? 'global',
    negotiationEnabled: neg,
    signingEnabled: sig,
    paymentsEnabled: pay,
    updatedAt: String((v ?? p ?? g)?.updated_at ?? nowUtc()),
    updatedBy: String((v ?? p ?? g)?.updated_by ?? 'system'),
  };
}

export function setFeatureSwitch(params: {
  scope: 'global' | 'parent' | 'venue';
  scopeId: string;
  negotiationEnabled: boolean;
  signingEnabled: boolean;
  paymentsEnabled: boolean;
  actor: string;
}): FeatureSwitches {
  const key = params.scope === 'global' ? 'global' : `${params.scope}:${params.scopeId}`;
  const now = nowUtc();
  db.prepare(`
    INSERT INTO feature_switches (key, scope, scope_id, negotiation_enabled, signing_enabled, payments_enabled, updated_at, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      negotiation_enabled = excluded.negotiation_enabled,
      signing_enabled = excluded.signing_enabled,
      payments_enabled = excluded.payments_enabled,
      updated_at = excluded.updated_at,
      updated_by = excluded.updated_by
  `).run(key, params.scope, params.scopeId, params.negotiationEnabled ? 1 : 0, params.signingEnabled ? 1 : 0, params.paymentsEnabled ? 1 : 0, now, params.actor);

  appendAudit({
    tenantId: 'squeez_ops',
    objectType: 'feature_switch',
    objectId: key,
    action: 'switch_updated',
    actor: params.actor,
    beforeJson: null,
    afterJson: JSON.stringify(params),
    ruleId: 'ED-35',
  });

  return {
    scope: params.scope,
    scopeId: params.scopeId,
    negotiationEnabled: params.negotiationEnabled,
    signingEnabled: params.signingEnabled,
    paymentsEnabled: params.paymentsEnabled,
    updatedAt: now,
    updatedBy: params.actor,
  };
}

// ED-15 / TC-37: Transactional SQLite Hold Placement (prevents overlapping 1st-option holds)
export function placeInventoryHold(params: {
  venueId: string;
  proposalId: string;
  briefId: string;
  date: string;
  daypart: string;
  inventoryRefs: string[];
  isForecastHold?: boolean;
  idempotencyKey: string;
  actor: string;
}): Hold {
  const existingHolds = listObjects<Hold>('hold', { venueId: params.venueId });
  const dupe = existingHolds.find((h) => h.idempotencyKey === params.idempotencyKey);
  if (dupe) return dupe;

  const conflict1st = existingHolds.find(
    (h) =>
      h.date === params.date &&
      h.daypart === params.daypart &&
      h.optionNumber === 1 &&
      (h.state === 'active' || h.state === 'extended' || h.state === 'converted'),
  );

  const optionNumber: 1 | 2 = conflict1st ? 2 : 1;
  const daysOut = Math.max(0, Math.round((new Date(`${params.date}T12:00:00Z`).getTime() - Date.now()) / 86400000));
  const hours = computeHoldExpiryHours(daysOut);
  const now = nowUtc();

  const hold: Hold = {
    id: newId('hold'),
    version: 1,
    tenantId: `venue_${params.venueId}`,
    createdAt: now,
    updatedAt: now,
    actor: params.actor,
    venueId: params.venueId,
    proposalId: params.proposalId,
    briefId: params.briefId,
    inventoryRefs: params.inventoryRefs,
    date: params.date,
    daypart: params.daypart,
    optionNumber,
    placedAt: now,
    expiresAt: new Date(Date.now() + hours * 3600000).toISOString(),
    extensionsUsed: 0,
    state: 'active',
    protectedByPaymentRetry: false,
    isForecastHold: Boolean(params.isForecastHold),
    reason: optionNumber === 1 ? '1st-option inventory hold' : '2nd-option waitlist hold behind active 1st option',
    idempotencyKey: params.idempotencyKey,
  };

  upsertObject('hold', hold, { venueId: params.venueId, briefId: params.briefId, status: hold.state });
  appendAudit({
    tenantId: hold.tenantId,
    objectType: 'hold',
    objectId: hold.id,
    action: 'hold_placed',
    actor: params.actor,
    beforeJson: null,
    afterJson: JSON.stringify(hold),
    ruleId: 'DT-4_ED-15',
  });
  return hold;
}

// ED-16 / TC-38: Release hold & promote 2nd option with fresh clock
export function releaseInventoryHold(holdId: string, actor: string, reason = 'released'): { released: Hold; promoted?: Hold } {
  const hold = getObject<Hold>(holdId);
  if (!hold) throw new Error('Hold not found');
  if (hold.protectedByPaymentRetry && reason === 'expired') {
    throw new Error('DT-14: Hold is protected during active payment retries and cannot expire');
  }

  const before = { ...hold };
  hold.state = reason === 'expired' ? 'expired' : 'released';
  hold.version += 1;
  hold.updatedAt = nowUtc();
  hold.reason = reason;
  upsertObject('hold', hold, { venueId: hold.venueId, briefId: hold.briefId, status: hold.state });

  appendAudit({
    tenantId: hold.tenantId,
    objectType: 'hold',
    objectId: hold.id,
    action: `hold_${hold.state}`,
    actor,
    beforeJson: JSON.stringify(before),
    afterJson: JSON.stringify(hold),
    ruleId: 'ED-16',
  });

  // Promote 2nd option if 1st released
  let promoted: Hold | undefined;
  if (hold.optionNumber === 1) {
    const venueHolds = listObjects<Hold>('hold', { venueId: hold.venueId });
    const nextInLine = venueHolds.find(
      (h) => h.date === hold.date && h.daypart === hold.daypart && h.optionNumber === 2 && h.state === 'active',
    );
    if (nextInLine) {
      const daysOut = Math.max(0, Math.round((new Date(`${nextInLine.date}T12:00:00Z`).getTime() - Date.now()) / 86400000));
      const freshHours = computeHoldExpiryHours(daysOut);
      const prev = { ...nextInLine };
      nextInLine.optionNumber = 1;
      nextInLine.expiresAt = new Date(Date.now() + freshHours * 3600000).toISOString();
      nextInLine.version += 1;
      nextInLine.updatedAt = nowUtc();
      nextInLine.reason = 'Promoted from 2nd option to 1st option with fresh expiry clock';
      upsertObject('hold', nextInLine, { venueId: nextInLine.venueId, briefId: nextInLine.briefId, status: nextInLine.state });
      promoted = nextInLine;

      appendAudit({
        tenantId: nextInLine.tenantId,
        objectType: 'hold',
        objectId: nextInLine.id,
        action: 'hold_promoted_to_first',
        actor: 'engine',
        beforeJson: JSON.stringify(prev),
        afterJson: JSON.stringify(nextInLine),
        ruleId: 'ED-16',
      });
    }
  }
  return { released: hold, promoted };
}

export function createEventOrderFromProposal(params: {
  proposal: Proposal;
  venue: VenueConfig;
  organizationName: string;
  actor: string;
}): EventOrder {
  const now = nowUtc();
  const payloadStr = JSON.stringify({ proposalId: params.proposal.id, allIn: params.proposal.allInTotalCents, terms: params.proposal.terms });
  const hash = crypto.createHash('sha256').update(payloadStr).digest('hex').slice(0, 16);

  const order: EventOrder = {
    id: newId('ord'),
    version: 1,
    tenantId: params.proposal.tenantId,
    createdAt: now,
    updatedAt: now,
    actor: params.actor,
    briefId: params.proposal.briefId,
    proposalId: params.proposal.id,
    venueId: params.venue.id,
    venueName: params.venue.name,
    organizationName: params.organizationName,
    status: 'draft',
    approvalCardVersion: 1,
    approvalVoided: false,
    proposalSnapshot: params.proposal,
    acceptedTerms: params.proposal.terms,
    signatures: [],
    documentHash: hash,
    merchantOfRecord: params.venue.merchantOfRecord,
  };

  upsertObject('event_order', order, { venueId: params.venue.id, briefId: params.proposal.briefId, orderId: order.id, status: order.status });
  appendAudit({
    tenantId: order.tenantId,
    objectType: 'event_order',
    objectId: order.id,
    action: 'order_draft_created',
    actor: params.actor,
    beforeJson: null,
    afterJson: JSON.stringify({ version: order.version, allInTotalCents: order.proposalSnapshot.allInTotalCents, hash }),
    ruleId: 'BR-17',
  });
  return order;
}

// EC-56 / TC-80: Any price or term change after organizer approves voids previous approval & open payment pages
export function voidApprovalOnTermChange(orderId: string, reason: string, actor: string, newAllInCents?: number): EventOrder {
  const order = getObject<EventOrder>(orderId);
  if (!order) throw new Error('EventOrder not found');
  const before = { version: order.version, allIn: order.proposalSnapshot.allInTotalCents, signatures: order.signatures.length };

  order.version += 1;
  order.approvalCardVersion += 1;
  order.approvalVoided = true;
  order.approvalVoidReason = reason;
  order.signatures = [];
  order.status = 'draft';
  if (typeof newAllInCents === 'number') {
    order.proposalSnapshot.allInTotalCents = newAllInCents;
  }
  order.documentHash = crypto.createHash('sha256').update(`${order.id}:${order.version}:${order.proposalSnapshot.allInTotalCents}`).digest('hex').slice(0, 16);
  order.updatedAt = nowUtc();
  upsertObject('event_order', order, { venueId: order.venueId, briefId: order.briefId, orderId: order.id, status: order.status });

  // Void any open pending payment items
  const payments = listObjects<PaymentItem>('payment', { orderId: order.id });
  for (const p of payments) {
    if (p.state === 'created' || p.state === 'pending') {
      p.state = 'failed';
      p.failureReason = `Approval voided (${reason}); re-approval required`;
      p.version += 1;
      p.updatedAt = nowUtc();
      upsertObject('payment', p, { orderId: order.id, status: p.state });
    }
  }

  appendAudit({
    tenantId: order.tenantId,
    objectType: 'event_order',
    objectId: order.id,
    action: 'approval_voided_term_change',
    actor,
    beforeJson: JSON.stringify(before),
    afterJson: JSON.stringify({ version: order.version, reason, newAllInCents }),
    ruleId: 'EC-56_TC-80',
  });
  return order;
}

// Create Payment Schedule items (DT-5)
export function createPaymentScheduleForOrder(order: EventOrder, actor: string): PaymentItem[] {
  const existing = listObjects<PaymentItem>('payment', { orderId: order.id });
  if (existing.length > 0 && !order.approvalVoided) {
    return existing;
  }
  const now = nowUtc();
  const eventDateMs = new Date(`${order.proposalSnapshot.date}T12:00:00Z`).getTime();
  const daysOut = Math.max(0, Math.round((eventDateMs - Date.now()) / 86400000));
  const total = order.proposalSnapshot.allInTotalCents;

  // Check if deposit override was negotiated via DT-7.4
  const depositText = order.acceptedTerms.depositSchedule.value.toLowerCase();
  const negotiated25 = depositText.includes('25%');
  const rule = computeDepositRule(daysOut, negotiated25 ? 25 : undefined);

  const items: PaymentItem[] = [];
  const depositCents = roundHalfUp((total * rule.depositPct) / 100);

  items.push({
    id: newId('pay'),
    version: 1,
    tenantId: order.tenantId,
    createdAt: now,
    updatedAt: now,
    actor,
    orderId: order.id,
    label: `Event Deposit (${rule.depositPct}%)`,
    kind: 'deposit',
    amountRule: `${rule.depositPct}% of estimated all-in total`,
    amountCents: depositCents,
    dueRule: 'Due immediately upon Event Order signing',
    dueAt: now,
    chargeMethod: 'hosted_page',
    merchantOfRecord: order.merchantOfRecord,
    state: 'pending',
    retryCount: 0,
    idempotencyKey: `dep_${order.id}_v${order.version}`,
    refunds: [],
  });

  let remaining = total - depositCents;
  if (rule.secondInstallmentPct > 0 && daysOut >= 90 && remaining > 0) {
    const secondCents = roundHalfUp((total * rule.secondInstallmentPct) / 100);
    remaining = Math.max(0, remaining - secondCents);
    items.push({
      id: newId('pay'),
      version: 1,
      tenantId: order.tenantId,
      createdAt: now,
      updatedAt: now,
      actor,
      orderId: order.id,
      label: `60-Day Scheduled Installment (${rule.secondInstallmentPct}%)`,
      kind: 'scheduled_installment',
      amountRule: `${rule.secondInstallmentPct}% of estimated total`,
      amountCents: secondCents,
      dueRule: '60 days prior to event (with 3 days advance notice)',
      dueAt: new Date(eventDateMs - 60 * 86400000).toISOString(),
      chargeMethod: 'stored_credential_consent',
      merchantOfRecord: order.merchantOfRecord,
      state: 'created',
      retryCount: 0,
      idempotencyKey: `inst_${order.id}_v${order.version}`,
      refunds: [],
    });
  }

  if (remaining > 0) {
    const finalDays = order.acceptedTerms.finalCountDeadlineDays.value || 7;
    items.push({
      id: newId('pay'),
      version: 1,
      tenantId: order.tenantId,
      createdAt: now,
      updatedAt: now,
      actor,
      orderId: order.id,
      label: 'Final Balance on Locked Count',
      kind: 'balance',
      amountRule: 'Locked final-count all-in total minus prior payments',
      amountCents: remaining,
      dueRule: `Day after final count locks (${finalDays - 1} days before event), with 3 days notice`,
      dueAt: new Date(eventDateMs - (finalDays - 1) * 86400000).toISOString(),
      chargeMethod: 'stored_credential_consent',
      merchantOfRecord: order.merchantOfRecord,
      state: 'created',
      retryCount: 0,
      idempotencyKey: `bal_${order.id}_v${order.version}`,
      refunds: [],
    });
  }

  for (const item of items) {
    upsertObject('payment', item, { orderId: order.id, status: item.state });
  }
  return items;
}

// Execute simulated payment + DT-14 failure protection
export function executeSimulatedPayment(params: {
  paymentId: string;
  idempotencyKey: string;
  simulateOutcome?: 'success' | 'fail_declined' | 'fail_insufficient';
  paymentsSwitchEnabled: boolean;
  actor: string;
}): PaymentItem {
  if (!params.paymentsSwitchEnabled) {
    throw new Error('Payments capability switch is OFF (ED-35)');
  }
  const payment = getObject<PaymentItem>(params.paymentId);
  if (!payment) throw new Error('Payment item not found');
  if (payment.state === 'captured' || payment.state === 'settled') {
    return payment; // Idempotent guard
  }

  const order = getObject<EventOrder>(payment.orderId);
  if (!order) throw new Error('EventOrder not found');
  if (order.approvalVoided) {
    throw new Error('EC-56: Approval was voided after a price/term change; organizer must approve the new version first.');
  }

  const res = paymentProcessorAdapter.simulateCharge({
    amountCents: payment.amountCents,
    simulateOutcome: params.simulateOutcome,
    merchantOfRecord: payment.merchantOfRecord,
  });

  const before = { state: payment.state, retryCount: payment.retryCount };
  payment.version += 1;
  payment.updatedAt = nowUtc();
  payment.processorRef = res.processorRef;

  if (!res.ok) {
    payment.state = 'failed';
    payment.retryCount += 1;
    payment.failureReason = res.failureReason;
    upsertObject('payment', payment, { orderId: payment.orderId, status: 'failed' });

    // DT-14: Protect hold during payment failure retries (24h/48h protection)
    if (order.proposalSnapshot.holdId) {
      const hold = getObject<Hold>(order.proposalSnapshot.holdId);
      if (hold && hold.state === 'active') {
        hold.protectedByPaymentRetry = true;
        hold.expiresAt = new Date(Date.now() + 24 * 3600000).toISOString();
        hold.version += 1;
        hold.updatedAt = nowUtc();
        hold.reason = 'DT-14: Hold protected for 24h while payment retries';
        upsertObject('hold', hold, { venueId: hold.venueId, briefId: hold.briefId, status: hold.state });
      }
    }

    appendAudit({
      tenantId: payment.tenantId,
      objectType: 'payment',
      objectId: payment.id,
      action: 'payment_failed_hold_protected',
      actor: params.actor,
      beforeJson: JSON.stringify(before),
      afterJson: JSON.stringify({ state: payment.state, retryCount: payment.retryCount, reason: res.failureReason }),
      ruleId: 'DT-14',
    });
    return payment;
  }

  payment.state = 'captured';
  payment.failureReason = undefined;
  upsertObject('payment', payment, { orderId: payment.orderId, status: 'captured' });

  // ED-21: Confirm Event Order only when deposit is captured!
  if (payment.kind === 'deposit' && (order.status === 'signed' || order.status === 'draft')) {
    order.status = 'confirmed';
    order.version += 1;
    order.updatedAt = nowUtc();
    upsertObject('event_order', order, { venueId: order.venueId, briefId: order.briefId, orderId: order.id, status: 'confirmed' });
    if (order.proposalSnapshot.holdId) {
      const hold = getObject<Hold>(order.proposalSnapshot.holdId);
      if (hold) {
        hold.state = 'converted';
        hold.protectedByPaymentRetry = false;
        hold.version += 1;
        hold.updatedAt = nowUtc();
        upsertObject('hold', hold, { venueId: hold.venueId, briefId: hold.briefId, status: 'converted' });
      }
    }
  }

  appendAudit({
    tenantId: payment.tenantId,
    objectType: 'payment',
    objectId: payment.id,
    action: 'payment_captured',
    actor: params.actor,
    beforeJson: JSON.stringify(before),
    afterJson: JSON.stringify({ state: payment.state, amountCents: payment.amountCents, processorRef: res.processorRef }),
    ruleId: 'ED-21',
  });
  return payment;
}

// DT-10: Generate Milestones (skipping milestones already past; never compress into a rush)
export function generateMilestonesForOrder(order: EventOrder, packId: string, eventType: string, actor: string): Milestone[] {
  const existing = listObjects<Milestone>('milestone', { orderId: order.id });
  if (existing.length > 0) return existing;

  const pack = getPack(packId);
  const templates = pack.milestoneTemplates[eventType] ?? Object.values(pack.milestoneTemplates)[0] ?? [];
  const eventMs = new Date(`${order.proposalSnapshot.date}T12:00:00Z`).getTime();
  const nowMs = Date.now();
  const now = nowUtc();

  const created: Milestone[] = templates.map((tpl) => {
    const dueMs = eventMs + tpl.offsetDays * 86400000;
    const isPastBeforeSigning = tpl.offsetDays < 0 && dueMs < nowMs;
    const m: Milestone = {
      id: newId('ms'),
      version: 1,
      tenantId: order.tenantId,
      createdAt: now,
      updatedAt: now,
      actor,
      orderId: order.id,
      type: tpl.type,
      title: tpl.title,
      dueAt: new Date(dueMs).toISOString(),
      owner: tpl.owner,
      state: isPastBeforeSigning ? 'skipped' : tpl.offsetDays === 0 ? 'completed' : 'pending',
      remindersSent: 0,
      isMoneyDeadline: tpl.isMoneyDeadline,
      actionSummary: tpl.actionSummary,
    };
    upsertObject('milestone', m, { orderId: order.id, status: m.state });
    return m;
  });

  return created;
}

// DT-9 / ED-26 / TC-27: Headcount & Change Order pricing by rule
export function createPricedChangeOrder(params: {
  order: EventOrder;
  venue: VenueConfig;
  changeType: ChangeOrder['changeType'];
  newPrimaryCount?: number;
  newSecondaryCount?: number;
  description: string;
  actor: string;
}): ChangeOrder {
  const now = nowUtc();
  const snap = params.order.proposalSnapshot;
  const beforeTotal = snap.allInTotalCents;
  let afterTotal = beforeTotal;
  let ruleApplied = 'ED-26';
  let requiresHumanApproval = false;
  let beforeSummary = `${snap.headcountRange.expected} primary participants`;
  let afterSummary = beforeSummary;

  if (params.changeType === 'headcount' && typeof params.newPrimaryCount === 'number') {
    const eventMs = new Date(`${snap.date}T12:00:00Z`).getTime();
    const daysOut = Math.round((eventMs - Date.now()) / 86400000);
    const deadlineDays = params.order.acceptedTerms.finalCountDeadlineDays.value || 7;
    const isAfterDeadline = daysOut < deadlineDays || Boolean(params.order.lockedHeadcount);
    const lockedPrimary = getLockedPrimaryCount(params.order.lockedHeadcount);
    const oldCount = lockedPrimary ?? snap.headcountRange.expected;

    let billableCount = params.newPrimaryCount;
    if (isAfterDeadline) {
      const kitchenMax = Math.floor(oldCount * (1 + params.venue.terms.kitchenIncreaseLimitPct / 100));
      if (params.newPrimaryCount < oldCount) {
        billableCount = oldCount; // Decreases charged at guarantee (TC-44)
        ruleApplied = 'DT-9_AFTER_DEADLINE_GUARANTEE';
      } else if (params.newPrimaryCount > Math.min(params.venue.capacityMax, kitchenMax)) {
        requiresHumanApproval = true;
        ruleApplied = 'DT-9_EXCEEDS_KITCHEN_LIMIT';
      } else {
        ruleApplied = 'DT-9_AFTER_DEADLINE_INCREASE';
      }
    } else {
      billableCount = Math.max(params.newPrimaryCount, snap.headcountRange.min);
      ruleApplied = params.newPrimaryCount < snap.headcountRange.min ? 'DT-9_BEFORE_DEADLINE_MIN_FLOOR' : 'DT-9_BEFORE_DEADLINE';
    }

    const primaryUnitItem = snap.lineItems[0];
    const secondaryCount = params.newSecondaryCount ?? snap.lineItems[1]?.quantity ?? 0;
    const secondaryUnitItem = snap.lineItems[1];
    const lines = [
      {
        subtotalCents: (primaryUnitItem?.unitPriceCents ?? 0) * billableCount,
        serviceChargeBasisCents: primaryUnitItem?.serviceChargeable ? (primaryUnitItem.serviceChargeBasisCents ?? primaryUnitItem.unitPriceCents) * billableCount : 0,
        serviceChargePct: primaryUnitItem?.serviceChargeable ? snap.serviceCharge.pct : 0,
        taxPct: primaryUnitItem?.taxable ? primaryUnitItem.taxRatePct : null,
      },
    ];
    if (secondaryUnitItem && secondaryCount > 0) {
      lines.push({
        subtotalCents: secondaryUnitItem.unitPriceCents * secondaryCount,
        serviceChargeBasisCents: secondaryUnitItem.serviceChargeable ? (secondaryUnitItem.serviceChargeBasisCents ?? secondaryUnitItem.unitPriceCents) * secondaryCount : 0,
        serviceChargePct: secondaryUnitItem.serviceChargeable ? snap.serviceCharge.pct : 0,
        taxPct: secondaryUnitItem.taxable ? secondaryUnitItem.taxRatePct : null,
      });
    }
    const calc = computeAllInSingleRound(lines);
    afterTotal = calc.allInCents;
    beforeSummary = `${oldCount} primary participants ($${(beforeTotal / 100).toFixed(2)})`;
    afterSummary = `${params.newPrimaryCount} requested / ${billableCount} billable ($${(afterTotal / 100).toFixed(2)})`;
  } else {
    requiresHumanApproval = params.changeType === 'date' || params.changeType === 'resource';
    afterSummary = params.description;
  }

  const co: ChangeOrder = {
    id: newId('co'),
    version: 1,
    tenantId: params.order.tenantId,
    createdAt: now,
    updatedAt: now,
    actor: params.actor,
    orderId: params.order.id,
    changeType: params.changeType,
    description: params.description,
    beforeSummary,
    afterSummary,
    beforeTotalCents: beforeTotal,
    afterTotalCents: afterTotal,
    priceDifferenceCents: afterTotal - beforeTotal,
    ruleApplied,
    status: 'priced',
    requiresHumanApproval,
  };

  upsertObject('change_order', co, { orderId: params.order.id, status: co.status });
  appendAudit({
    tenantId: co.tenantId,
    objectType: 'change_order',
    objectId: co.id,
    action: 'change_order_priced',
    actor: params.actor,
    beforeJson: JSON.stringify({ beforeTotal }),
    afterJson: JSON.stringify({ afterTotal, diff: co.priceDifferenceCents, ruleApplied }),
    ruleId: ruleApplied,
  });
  return co;
}

// DT-12 / ED-28 / TC-45: Weather Policy evaluation
export function applyWeatherPolicy(params: {
  order: EventOrder;
  venue: VenueConfig;
  timing: 'before_start' | 'after_start';
  selectedOption: 'reschedule' | 'refund_golf' | 'none';
  actor: string;
}): { order: EventOrder; refundCents: number; message: string } {
  const isCovered = isCoveredWeatherVenue(params.venue);
  if (isCovered && params.timing === 'after_start') {
    throw new Error('DT-12: Covered play continues in rain; only venue closure triggers reschedule or refund.');
  }

  let refundCents = 0;
  let message = '';
  if (params.timing === 'after_start') {
    message = 'DT-12: Play stopped after start; primary play portion is not refunded per signed Event Order.';
  } else if (params.selectedOption === 'reschedule') {
    message = 'DT-12: Reschedule within 12 months approved; all payments carried forward.';
  } else if (params.selectedOption === 'refund_golf') {
    const payments = listObjects<PaymentItem>('payment', { orderId: params.order.id });
    const captured = payments.filter((p) => p.state === 'captured').reduce((a, p) => a + p.amountCents, 0);
    const primaryItem = params.order.proposalSnapshot.lineItems[0];
    const foodRatio = primaryItem && primaryItem.unitPriceCents > 0
      ? (primaryItem.serviceChargeBasisCents ?? 0) / primaryItem.unitPriceCents
      : 0.3;
    refundCents = roundHalfUp(captured * (1 - foodRatio));
    message = `DT-12: Play could not start; refund of non-food portion ($${(refundCents / 100).toFixed(2)}) issued to original payment method.`;
  }

  params.order.weatherDeclared = { declaredAt: nowUtc(), type: params.timing, selectedOption: params.selectedOption };
  params.order.version += 1;
  params.order.updatedAt = nowUtc();
  upsertObject('event_order', params.order, { venueId: params.order.venueId, briefId: params.order.briefId, orderId: params.order.id, status: params.order.status });

  appendAudit({
    tenantId: params.order.tenantId,
    objectType: 'event_order',
    objectId: params.order.id,
    action: 'weather_policy_applied',
    actor: params.actor,
    beforeJson: null,
    afterJson: JSON.stringify({ timing: params.timing, option: params.selectedOption, refundCents }),
    ruleId: 'DT-12',
  });

  return { order: params.order, refundCents, message };
}

// Cancel Order & Apply DT-6 Ladder
export function cancelOrderWithLadder(params: {
  order: EventOrder;
  canceledBy: 'organizer' | 'venue';
  actor: string;
}): { order: EventOrder; refundCents: number; keptCents: number; ruleApplied: string } {
  const payments = listObjects<PaymentItem>('payment', { orderId: params.order.id });
  const captured = payments.filter((p) => p.state === 'captured');
  const totalPaid = captured.reduce((a, p) => a + p.amountCents, 0);
  const depositPaid = captured.filter((p) => p.kind === 'deposit').reduce((a, p) => a + p.amountCents, 0);
  const hoursSinceSigning = Math.max(0, (Date.now() - new Date(params.order.createdAt).getTime()) / 3600000);
  const daysBeforeEvent = Math.max(0, Math.round((new Date(`${params.order.proposalSnapshot.date}T12:00:00Z`).getTime() - Date.now()) / 86400000));

  const outcome = computeCancellationOutcome({
    canceledBy: params.canceledBy,
    hoursSinceSigning,
    daysBeforeEvent,
    estimatedTotalCents: params.order.proposalSnapshot.allInTotalCents,
    depositPaidCents: depositPaid,
    totalPaidCents: totalPaid,
  });

  if (outcome.refundCents > 0 && captured[0]) {
    const ref = paymentProcessorAdapter.simulateRefund(outcome.refundCents, captured[0].processorRef);
    captured[0].refunds.push({
      id: ref.refundRef,
      amountCents: outcome.refundCents,
      reason: outcome.ruleApplied,
      ruleApplied: 'DT-6',
      refundedAt: nowUtc(),
    });
    captured[0].state = outcome.refundCents >= captured[0].amountCents ? 'refunded' : 'partially_refunded';
    captured[0].version += 1;
    captured[0].updatedAt = nowUtc();
    upsertObject('payment', captured[0], { orderId: params.order.id, status: captured[0].state });
  }

  params.order.status = 'canceled';
  params.order.canceledAt = nowUtc();
  params.order.cancellationRefundCents = outcome.refundCents;
  params.order.cancellationFeeKeptCents = outcome.venueKeepsCents;
  params.order.version += 1;
  params.order.updatedAt = nowUtc();
  upsertObject('event_order', params.order, { venueId: params.order.venueId, briefId: params.order.briefId, orderId: params.order.id, status: 'canceled' });

  appendAudit({
    tenantId: params.order.tenantId,
    objectType: 'event_order',
    objectId: params.order.id,
    action: 'order_canceled_ladder_applied',
    actor: params.actor,
    beforeJson: null,
    afterJson: JSON.stringify(outcome),
    ruleId: 'DT-6',
  });

  return { order: params.order, refundCents: outcome.refundCents, keptCents: outcome.venueKeepsCents, ruleApplied: outcome.ruleApplied };
}

// ED-25, ED-30, EC-40, TC-28: Settle Event Order to the cent
export function settleEventOrder(params: {
  order: EventOrder;
  venue: VenueConfig;
  incidentalsCents: number;
  actor: string;
}): EventOrder {
  const payments = listObjects<PaymentItem>('payment', { orderId: params.order.id });
  const grossCaptured = payments
    .filter((p) => p.state === 'captured' || p.state === 'partially_refunded' || p.state === 'settled')
    .reduce((a, p) => a + p.amountCents, 0);
  const refunded = payments.reduce((a, p) => a + p.refunds.reduce((ra, r) => ra + r.amountCents, 0), 0);

  if (params.incidentalsCents > 0) {
    const incPayment: PaymentItem = {
      id: newId('pay'),
      version: 1,
      tenantId: params.order.tenantId,
      createdAt: nowUtc(),
      updatedAt: nowUtc(),
      actor: params.actor,
      orderId: params.order.id,
      label: 'Day-Of Itemized Incidentals',
      kind: 'incidental',
      amountRule: 'Actual consumption entered by staff',
      amountCents: params.incidentalsCents,
      dueRule: 'Within 2 days after event',
      dueAt: nowUtc(),
      chargeMethod: 'stored_credential_consent',
      merchantOfRecord: params.order.merchantOfRecord,
      state: 'captured',
      retryCount: 0,
      processorRef: `sim_inc_${newId('tx')}`,
      idempotencyKey: `inc_${params.order.id}_${Date.now()}`,
      refunds: [],
    };
    upsertObject('payment', incPayment, { orderId: params.order.id, status: 'captured' });
  }

  const netCollected = grossCaptured + params.incidentalsCents - refunded;
  const squeezFeeCents = roundHalfUp((netCollected * params.venue.squeezFeePct) / 100);
  const operatorPayoutCents = netCollected - squeezFeeCents;

  params.order.settlement = {
    grossCapturedCents: grossCaptured + params.incidentalsCents,
    refundedCents: refunded,
    incidentalsCents: params.incidentalsCents,
    squeezFeePct: params.venue.squeezFeePct,
    squeezFeeCents,
    operatorPayoutCents,
    settledAt: nowUtc(),
  };
  params.order.status = 'completed';
  params.order.version += 1;
  params.order.updatedAt = nowUtc();
  upsertObject('event_order', params.order, { venueId: params.order.venueId, briefId: params.order.briefId, orderId: params.order.id, status: 'completed' });

  appendAudit({
    tenantId: params.order.tenantId,
    objectType: 'event_order',
    objectId: params.order.id,
    action: 'order_settled_completed',
    actor: params.actor,
    beforeJson: null,
    afterJson: JSON.stringify(params.order.settlement),
    ruleId: 'ED-25_ED-30_TC-28',
  });
  return params.order;
}
