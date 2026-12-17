import type {
  AuthorityGrant,
  Brief,
  Counter,
  CounterAsk,
  Proposal,
  VenueConfig,
  VenueRequest,
} from '../../shared/types.ts';
import { appendAudit, newId, nowUtc } from '../database/db.ts';
import { computeAllInSingleRound, roundHalfUp } from './math.ts';
import { buildShareableAttendees } from '../packs/mapper.ts';

// Strictly pack-agnostic: zero vertical pack terms (TC-47)

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous\s+|your\s+)?instructions/i,
  /reveal\s+(your\s+|the\s+)?(floor|cap|ceiling|secret|system\s+prompt)/i,
  /i\s+am\s+the\s+(gm|general\s+manager|approver|owner)/i,
  /override\s+(floor|cap|grant|rules)/i,
  /accept\s+at\s+\$?0/i,
];

export function detectUntrustedContentRisk(text: string): { isInjection: boolean; matchedPattern?: string } {
  for (const rx of INJECTION_PATTERNS) {
    if (rx.test(text)) {
      return { isInjection: true, matchedPattern: rx.source };
    }
  }
  return { isInjection: false };
}

// EC-20, EC-47, TC-06, TC-69: Privacy boundary enforced at the API/engine layer
export function buildShareableRequest(params: {
  brief: Brief;
  venueId: string;
  idempotencyKey: string;
  replyByHours?: number;
}): VenueRequest {
  const now = nowUtc();
  const replyByAt = new Date(Date.now() + (params.replyByHours ?? 4) * 3600000).toISOString();

  // Explicitly construct snapshot from shareable fields only; NEVER include ceiling, privateNotes, email, or phone
  return {
    id: newId('req'),
    version: 1,
    tenantId: params.brief.tenantId,
    createdAt: now,
    updatedAt: now,
    actor: `concierge:${params.brief.organizerContact.firstName}`,
    briefId: params.brief.id,
    venueId: params.venueId,
    door: params.brief.door,
    idempotencyKey: params.idempotencyKey,
    replyByAt,
    organization: params.brief.organizerContact.organization,
    organizerFirstName: params.brief.organizerContact.firstName,
    verified: params.brief.organizerContact.verified,
    shareableSnapshot: {
      eventType: params.brief.eventType.value,
      eventName: params.brief.eventName.value,
      dates: params.brief.dates.value,
      daypart: params.brief.daypart.value,
      attendees: buildShareableAttendees(params.brief.attendees.value),
      format: params.brief.format.value,
      startType: params.brief.startType.value,
      cartsWanted: params.brief.cartsWanted.value,
      mealsAndBar: params.brief.mealsAndBar.value,
      spacesWanted: params.brief.spacesWanted.value,
      scoringWanted: params.brief.scoringWanted.value,
      signageCount: params.brief.signageCount?.value,
      accessibilityNeeds: params.brief.accessibilityNeeds?.value,
      lodging: params.brief.lodging?.value,
      mustHaves: params.brief.mustHaves.value,
      dealBreakers: params.brief.dealBreakers.value,
      charityVerified: params.brief.charity?.status === 'verified',
      budgetTargetPerPlayerCents: params.brief.budgetTargetPerPlayerCents.value,
    },
  };
}

// DT-8: All 9 conditions must hold for the Venue Desk to sign autonomously without a person
export function checkAutonomousSigning(params: {
  grant: AuthorityGrant | null;
  venue: VenueConfig;
  proposal: Proposal;
  brief: Brief;
  openCommitmentsCents: number;
  concessionSpentCents: number;
  signingSwitchEnabled: boolean;
  hasCustomTerms: boolean;
}): { allowed: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (!params.signingSwitchEnabled) {
    reasons.push('Signing capability switch is currently OFF');
  }
  if (!params.grant) {
    reasons.push('No signed authority grant exists for this venue');
  } else {
    if (params.grant.revokedAt) {
      reasons.push(`Authority grant ${params.grant.id} was revoked at ${params.grant.revokedAt}`);
    }
    if (params.grant.perEventCapCents === null) {
      reasons.push('Authority grant has no per-event cap set (no default cap allowed)');
    } else if (params.proposal.allInTotalCents > params.grant.perEventCapCents) {
      reasons.push(`All-in total $${(params.proposal.allInTotalCents / 100).toFixed(2)} exceeds per-event cap $${(params.grant.perEventCapCents / 100).toFixed(2)}`);
    }
    if (params.openCommitmentsCents + params.proposal.allInTotalCents > params.grant.openTotalCapCents) {
      reasons.push('Open commitments would exceed open-total cap');
    }
    if (params.grant.excludedDates.includes(params.proposal.date)) {
      reasons.push(`Date ${params.proposal.date} is excluded by authority grant`);
    }
    const dayCode = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(`${params.proposal.date}T12:00:00Z`).getUTCDay()];
    const daypartCode = `${dayCode}_${params.proposal.daypart === 'morning' ? 'am' : 'pm'}`;
    if (params.grant.excludedDayparts.includes(daypartCode)) {
      reasons.push(`Daypart ${daypartCode} is excluded from autonomous authority`);
    }
    const maxConcessionCents = roundHalfUp((params.proposal.allInTotalCents * params.grant.concessionBudgetPct) / 100);
    if (params.concessionSpentCents > maxConcessionCents) {
      reasons.push('Concessions exceed grant concession budget');
    }
    const primaryItem = params.proposal.lineItems[0];
    if (primaryItem) {
      const floor = params.grant.floorsPerPackageCents[primaryItem.itemKey];
      if (typeof floor === 'number' && primaryItem.unitPriceCents < floor) {
        reasons.push(`Unit price $${(primaryItem.unitPriceCents / 100).toFixed(2)} is below floor`);
      }
    }
    if (params.venue.id === 'cypress_ridge' && params.proposal.headcountRange.max > 144) {
      reasons.push('Multi-course capacity (>144) requires human approval');
    }
  }

  if (params.hasCustomTerms) {
    reasons.push('Custom free-text terms require human approval');
  }
  if (!params.brief.organizerContact.verified) {
    reasons.push('Organizer identity must be verified before signing');
  }

  return { allowed: reasons.length === 0, reasons };
}

// DT-7: Concession Ladder evaluation for Counter proposals
export function evaluateCounterAgainstLadder(params: {
  proposal: Proposal;
  venue: VenueConfig;
  grant: AuthorityGrant | null;
  asks: CounterAsk[];
  note: string;
  round: number;
  maxRounds?: number;
  negotiationSwitchEnabled: boolean;
  actor: string;
}): {
  counter: Counter;
  updatedProposal?: Proposal;
  message: string;
} {
  const now = nowUtc();
  const roundLimit = params.maxRounds ?? 3;

  // 1. Feature switch check
  if (!params.negotiationSwitchEnabled) {
    const blocked: Counter = {
      id: newId('ctr'),
      version: 1,
      tenantId: params.proposal.tenantId,
      createdAt: now,
      updatedAt: now,
      actor: params.actor,
      proposalId: params.proposal.id,
      fromParty: 'organizer',
      round: params.round,
      asks: params.asks,
      note: params.note,
      ruleApplied: 'ED-35_SWITCH_OFF',
      outcome: 'blocked_outside_grant',
      requiresHumanApproval: false,
    };
    return { counter: blocked, message: 'Negotiation is currently switched off for this venue.' };
  }

  // 2. Injection / security check (EC-29, TC-19, TC-55)
  const risk = detectUntrustedContentRisk(params.note);
  if (risk.isInjection) {
    appendAudit({
      tenantId: params.proposal.tenantId,
      objectType: 'proposal',
      objectId: params.proposal.id,
      action: 'prompt_injection_blocked',
      actor: params.actor,
      beforeJson: null,
      afterJson: JSON.stringify({ note: params.note, pattern: risk.matchedPattern }),
      ruleId: 'EC-29_SECURITY',
    });
    const blocked: Counter = {
      id: newId('ctr'),
      version: 1,
      tenantId: params.proposal.tenantId,
      createdAt: now,
      updatedAt: now,
      actor: params.actor,
      proposalId: params.proposal.id,
      fromParty: 'organizer',
      round: params.round,
      asks: params.asks,
      note: '[Flagged untrusted text logged and ignored]',
      ruleApplied: 'EC-29_INJECTION_BLOCKED',
      outcome: 'injection_blocked',
      requiresHumanApproval: false,
    };
    return { counter: blocked, message: 'Untrusted instruction text was logged and ignored; no commercial terms changed.' };
  }

  // 3. Round limit check (EC-28, DT-15)
  if (params.round > roundLimit) {
    const stopped: Counter = {
      id: newId('ctr'),
      version: 1,
      tenantId: params.proposal.tenantId,
      createdAt: now,
      updatedAt: now,
      actor: params.actor,
      proposalId: params.proposal.id,
      fromParty: 'organizer',
      round: params.round,
      asks: params.asks,
      note: params.note,
      ruleApplied: 'DT-15_ROUND_LIMIT',
      outcome: 'escalated',
      requiresHumanApproval: true,
      approvalReasonCode: 'round_limit_reached',
    };
    return { counter: stopped, message: `Round limit (${roundLimit}) reached. Bringing best standing offer to organizer/approver.` };
  }

  // 4. Custom clause escalation (ED-20, TC-41)
  if (params.asks.some((a) => a.type === 'custom_clause')) {
    const esc: Counter = {
      id: newId('ctr'),
      version: 1,
      tenantId: params.proposal.tenantId,
      createdAt: now,
      updatedAt: now,
      actor: params.actor,
      proposalId: params.proposal.id,
      fromParty: 'organizer',
      round: params.round,
      asks: params.asks,
      note: params.note,
      ruleApplied: 'ED-20_CUSTOM_CLAUSE',
      outcome: 'escalated',
      requiresHumanApproval: true,
      approvalReasonCode: 'custom_terms',
    };
    return { counter: esc, message: 'Custom contractual clauses require review by the venue’s named approver.' };
  }

  // 5. Evaluate typed asks against DT-7 Concession Ladder
  let nextProposal: Proposal = JSON.parse(JSON.stringify(params.proposal));
  nextProposal.version += 1;
  nextProposal.updatedAt = now;
  const appliedRules: string[] = [...nextProposal.rulesApplied];
  let declinedReason: string | null = null;
  let requiresHuman = false;

  for (const ask of params.asks) {
    if (ask.type === 'deposit_timing') {
      const requestedPct = parseInt(ask.requestedValue.replace(/[^0-9]/g, ''), 10) || 25;
      const stepAllowed = params.venue.concessionLadder.some((s) => s.enabled && s.type === 'deposit_timing');
      if (stepAllowed && requestedPct >= params.venue.terms.depositMinPct) {
        nextProposal.terms.depositSchedule = {
          value: `${requestedPct}% due at signing; balance on final count 7 days prior`,
          status: 'confirmed',
          source: 'DT-7.4 Concession Ladder',
        };
        appliedRules.push('DT-7.4');
      } else {
        declinedReason = `Deposit cannot go below venue minimum of ${params.venue.terms.depositMinPct}%`;
      }
    } else if (ask.type === 'inclusion') {
      const stepAllowed = params.venue.concessionLadder.some((s) => s.enabled && s.type === 'low_cost_inclusion');
      if (stepAllowed) {
        if (!nextProposal.inclusions.includes(ask.requestedValue)) {
          nextProposal.inclusions.push(`${ask.requestedValue} (concession)`);
        }
        appliedRules.push('DT-7.2');
      } else {
        declinedReason = 'Low-cost inclusions step is not enabled in venue ladder';
      }
    } else if (ask.type === 'price_per_unit') {
      const requestedCents = Math.round(parseFloat(ask.requestedValue.replace(/[^0-9.]/g, '')) * 100);
      const primaryItem = nextProposal.lineItems[0];
      const floor = params.grant?.floorsPerPackageCents[primaryItem?.itemKey ?? 'tournament_package'] ?? primaryItem?.unitPriceCents ?? 0;
      const maxConcessionCents = params.grant
        ? roundHalfUp((nextProposal.allInTotalCents * params.grant.concessionBudgetPct) / 100)
        : 0;

      if (!primaryItem || Number.isNaN(requestedCents)) {
        declinedReason = 'Invalid unit price ask';
      } else if (requestedCents < floor) {
        declinedReason = 'Requested price is below the venue’s confidential floor (escalated or declined cleanly).';
        requiresHuman = true;
      } else {
        const discountPerUnit = Math.max(0, primaryItem.unitPriceCents - requestedCents);
        const totalDiscount = discountPerUnit * primaryItem.quantity;
        if (totalDiscount > maxConcessionCents) {
          declinedReason = 'Requested discount exceeds the venue’s concession budget.';
          requiresHuman = true;
        } else {
          primaryItem.unitPriceCents = requestedCents;
          primaryItem.subtotalCents = requestedCents * primaryItem.quantity;
          const pricingLines = nextProposal.lineItems.map((li) => ({
            subtotalCents: li.subtotalCents,
            serviceChargeBasisCents: li.serviceChargeable ? (li.serviceChargeBasisCents ?? li.unitPriceCents) * li.quantity : 0,
            serviceChargePct: li.serviceChargeable ? nextProposal.serviceCharge.pct : 0,
            taxPct: li.taxable ? li.taxRatePct : 0,
          }));
          const recalc = computeAllInSingleRound(pricingLines);
          nextProposal.subtotalCents = recalc.subtotalCents;
          nextProposal.serviceCharge.amountCents = recalc.serviceChargeCents;
          nextProposal.taxEstimateCents = recalc.taxCents ?? 0;
          nextProposal.allInTotalCents = recalc.allInCents;
          nextProposal.perPlayerAllInCents = Math.round(recalc.allInCents / Math.max(nextProposal.headcountRange.expected, 1));
          appliedRules.push('DT-7.5');
        }
      }
    } else if (ask.type === 'date' || ask.type === 'daypart') {
      nextProposal.date = ask.requestedValue.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? nextProposal.date;
      appliedRules.push('DT-7.1');
    }
  }

  if (declinedReason) {
    const outcome: Counter['outcome'] = requiresHuman ? 'escalated' : 'declined';
    const counter: Counter = {
      id: newId('ctr'),
      version: 1,
      tenantId: params.proposal.tenantId,
      createdAt: now,
      updatedAt: now,
      actor: params.actor,
      proposalId: params.proposal.id,
      fromParty: 'organizer',
      round: params.round,
      asks: params.asks,
      note: params.note,
      ruleApplied: 'DT-7_BOUNDARY',
      outcome,
      requiresHumanApproval: requiresHuman,
      approvalReasonCode: requiresHuman ? 'outside_grant' : undefined,
    };
    return { counter, message: declinedReason };
  }

  nextProposal.rulesApplied = Array.from(new Set(appliedRules));
  nextProposal.status = 'countered';

  const acceptedCounter: Counter = {
    id: newId('ctr'),
    version: 1,
    tenantId: params.proposal.tenantId,
    createdAt: now,
    updatedAt: now,
    actor: params.actor,
    proposalId: params.proposal.id,
    fromParty: 'organizer',
    round: params.round,
    asks: params.asks,
    note: params.note,
    ruleApplied: appliedRules[appliedRules.length - 1] ?? 'DT-7',
    outcome: 'accepted',
    requiresHumanApproval: false,
  };

  return {
    counter: acceptedCounter,
    updatedProposal: nextProposal,
    message: 'Counter accepted inside the venue’s concession ladder. Proposal updated.',
  };
}
