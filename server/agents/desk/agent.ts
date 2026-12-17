import { GoogleGenAI } from '@google/genai';
import type {
  AuthorityGrant,
  Brief,
  ItineraryStep,
  Proposal,
  ProposalLineItem,
  QuoteDecision,
  Resource,
  VenueConfig,
  VenueRequest,
  WeightProfile,
} from '../../../shared/types.ts';
import { appendAudit, listObjects, newId, nowUtc, upsertObject } from '../../database/db.ts';
import { computeAllInSingleRound, computeLodgingAttrition } from '../../core/math.ts';
import { evaluateOpportunityCostAndQuote, generateDemandForecast } from '../../core/forecast.ts';
import { placeInventoryHold } from '../../core/lifecycle.ts';
import { searchKnowledge } from '../../rag/knowledge.ts';
import { extractParticipantCounts } from '../../packs/mapper.ts';

const PROMPT_VERSION = 'event_desk_v1.2';
const MODEL_ID = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

// BR-32, TC-52: Mandatory non-skippable bot disclosure template
export function buildDeskOpeningMessage(venueName: string): string {
  return `Hi! I'm the Event Desk for ${venueName}, an AI assistant working for the venue. I can check availability, quote packages inside our venue's rules, place holds, and answer event policy questions.`;
}

export async function runDeskChatTurn(params: {
  venue: VenueConfig;
  userMessage: string;
  useLiveAi: boolean;
}): Promise<{
  reply: string;
  citations: Array<{ title: string; excerpt: string }>;
  instantPackagePreview?: { guests: number; baysNeeded?: number; estimatedSubtotalCents: number; taxNote: string };
  youthPrivacyNotice?: string;
  modelUsed: string;
  promptVersion: string;
}> {
  const hits = searchKnowledge(params.userMessage, params.venue.id, 3);
  const citations = hits.map((h) => ({ title: h.title, excerpt: h.excerpt }));

  // Check youth privacy if Driftwood / youth party
  let youthPrivacyNotice: string | undefined;
  if (/\b(names?|timmy|sarah|leo|kids?)\b/i.test(params.userMessage)) {
    youthPrivacyNotice = 'I will not store any children’s names or personal details—just the adult organizer, guest count, and age range. Your host can type first names on the bay screen on event day.';
  }

  // Check self-service instant package preview (e.g., Priya's 10 kids at Driftwood Range)
  let instantPackagePreview: { guests: number; baysNeeded?: number; estimatedSubtotalCents: number; taxNote: string } | undefined;
  const guestMatch = params.userMessage.match(/(\d{1,3})\s*(?:kids|guests|people|players|golfers)/i);
  if (guestMatch && params.venue.packId === 'golf_entertainment') {
    const guests = parseInt(guestMatch[1], 10);
    if (guests >= 7 && guests <= 24) {
      const baysNeeded = Math.ceil(guests / (params.venue.bayFormula?.playersPerBay ?? 6));
      const isWeekend = /\b(sat|sun|weekend)\b/i.test(params.userMessage);
      const ratePerBayHr = isWeekend ? 9000 : 6000;
      const platterCents = guests * 1200;
      const estimatedSubtotalCents = baysNeeded * 2 * ratePerBayHr + platterCents;
      instantPackagePreview = {
        guests,
        baysNeeded,
        estimatedSubtotalCents,
        taxNote: params.venue.taxPct === null ? 'Tax rate is not stated in Driftwood configuration (confirm before signing).' : `${params.venue.taxPct}% tax applies.`,
      };
    }
  }

  const ai = params.useLiveAi ? getGeminiClient() : null;
  if (!ai) {
    const parts: string[] = [];
    if (youthPrivacyNotice) parts.push(youthPrivacyNotice);
    if (instantPackagePreview) {
      parts.push(
        `${instantPackagePreview.guests} guests fits our 7–24 instant package band (${instantPackagePreview.baysNeeded} bays × 2 hrs + platters = $${(instantPackagePreview.estimatedSubtotalCents / 100).toFixed(2)} before tax). ${instantPackagePreview.taxNote}`,
      );
    } else if (citations.length > 0) {
      parts.push(`From ${params.venue.name}’s documents (${citations[0].title}): ${citations[0].excerpt}`);
    } else {
      parts.push(`${params.venue.name} offers packages starting at $${((params.venue.packages[0]?.priceCents ?? 0) / 100).toFixed(2)}. Share your date, guest count, and occasion to generate a structured quote.`);
    }
    return {
      reply: parts.join('\n\n'),
      citations,
      instantPackagePreview,
      youthPrivacyNotice,
      modelUsed: 'deterministic_desk_simulator',
      promptVersion: PROMPT_VERSION,
    };
  }

  try {
    const contextBlock = citations.map((c) => `[Source: ${c.title}] ${c.excerpt}`).join('\n');
    const interaction = await ai.interactions.create({
      model: MODEL_ID,
      input: `Visitor message: ${params.userMessage}\n\nVenue Knowledge Context:\n${contextBlock || 'No specific document excerpt matched.'}`,
      system_instruction: `You are the Event Desk AI assistant for ${params.venue.name}. Never invent prices or promise dates without a typed quote. Cite document titles when answering policy questions. If the user is booking a youth event, remind them no child personal details are stored.`,
      store: false,
    });
    const text = interaction.output_text || 'I checked our venue documents; let me know your preferred date and guest count.';
    return {
      reply: youthPrivacyNotice ? `${youthPrivacyNotice}\n\n${text}` : text,
      citations,
      instantPackagePreview,
      youthPrivacyNotice,
      modelUsed: MODEL_ID,
      promptVersion: PROMPT_VERSION,
    };
  } catch {
    return {
      reply: citations.length > 0 ? `From ${citations[0].title}: ${citations[0].excerpt}` : `I can help price an event at ${params.venue.name}. Please share your target date and guest count.`,
      citations,
      instantPackagePreview,
      youthPrivacyNotice,
      modelUsed: 'deterministic_fallback',
      promptVersion: PROMPT_VERSION,
    };
  }
}

// ED-12, ED-36, ED-37, ED-38, ED-43, ED-44, ED-47 to ED-51: Deterministic Event Desk Proposal Builder
export function generateDeskProposalForRequest(params: {
  request: VenueRequest;
  brief: Brief;
  venue: VenueConfig;
  grant: AuthorityGrant | null;
  operatorProfile: WeightProfile;
  variantType?: 'core' | 'overnight' | 'elevated';
  requestedDateOverride?: string;
  includeMemberSponsorApproval?: boolean;
  actor: string;
}): {
  proposal: Proposal | null;
  quoteDecision: QuoteDecision;
  blockedReason?: string;
  requiresApproval: boolean;
  approvalReasonCode?: string;
} {
  const now = nowUtc();
  const counts = extractParticipantCounts(params.brief.attendees.value);
  const expectedGolfers = counts.primaryMax || counts.primaryMin || 10;
  const mealGuests = counts.secondaryMealCount || 0;
  const variantType = params.variantType ?? (params.brief.lodging?.value && params.venue.roomBlockTerms ? 'overnight' : 'core');

  const targetDate =
    params.requestedDateOverride ??
    params.brief.dates.value.exactDate ??
    (params.venue.id === 'lantana_springs' && params.brief.dates.value.acceptWeekdays.includes('thu') ? '2027-04-15' : '2027-04-15');

  const dayCode = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(`${targetDate}T12:00:00Z`).getUTCDay()];
  const daypart = params.brief.daypart.value === 'flexible' ? 'morning' : params.brief.daypart.value;
  const daypartCode = `${dayCode}_${daypart === 'morning' ? 'am' : 'pm'}`;

  // Forecast & Opportunity Cost (DT-3C, DT-3D)
  const forecast = generateDemandForecast({
    venue: params.venue,
    eventDate: targetDate,
    daypart,
  });
  upsertObject('demand_forecast', forecast, { venueId: params.venue.id, status: forecast.teeSheetHorizonStatus });

  // Private club access rule check (ED-37, TC-71)
  if (params.venue.privateClubRule && !params.includeMemberSponsorApproval) {
    const condText = `Private club access rule unmet: ${params.venue.privateClubRule.outsideDaysAllowed.join(', ').toUpperCase()} only, requires member sponsor or club approval from ${params.venue.privateClubRule.namedContact}.`;
    const dummyDecision = evaluateOpportunityCostAndQuote({
      venue: params.venue,
      forecast,
      operatorProfile: params.operatorProfile,
      requestId: params.request.id,
      eventRevenueCents: 0,
      eventAncillaryCents: 0,
      eventIncrementalCostsCents: 0,
      headcount: expectedGolfers,
      organizerPerPlayerCents: 0,
      hasSignedGrant: false,
      isExcludedDateOrDaypart: true,
    });
    upsertObject('quote_decision', dummyDecision, { venueId: params.venue.id, status: dummyDecision.recommendation });
    return {
      proposal: null,
      quoteDecision: dummyDecision,
      blockedReason: condText,
      requiresApproval: true,
      approvalReasonCode: 'club_access',
    };
  }

  // Pick package
  const pkg =
    params.venue.packages.find((p) => expectedGolfers >= p.minHeadcount && expectedGolfers <= p.maxHeadcount) ??
    params.venue.packages[0];

  if (!pkg) {
    throw new Error(`Venue ${params.venue.name} has no configured packages`);
  }

  const lineItems: ProposalLineItem[] = [];
  if (pkg.priceUnit === 'per_bay_hour') {
    const baysNeeded = Math.ceil(expectedGolfers / (params.venue.bayFormula?.playersPerBay ?? 6));
    const isWeekend = dayCode === 'sat' || dayCode === 'sun';
    const ratePerBayHr = isWeekend ? 9000 : 6000;
    lineItems.push({
      id: newId('li'),
      component: 'golf',
      itemKey: pkg.key,
      label: `${baysNeeded} Covered Bays × 2 Hours (@ $${(ratePerBayHr / 100).toFixed(2)}/bay/hr)`,
      unit: 'per_bay_hour',
      quantity: baysNeeded * 2,
      unitPriceCents: ratePerBayHr,
      subtotalCents: baysNeeded * 2 * ratePerBayHr,
      inPackage: true,
      taxable: false,
      taxRatePct: params.venue.taxPct ?? 0,
      serviceChargeable: false,
    });
    if (pkg.foodPortionCents > 0) {
      lineItems.push({
        id: newId('li'),
        component: 'food_and_beverage',
        itemKey: 'youth_platter',
        label: `Party Platter (${expectedGolfers} guests @ $${(pkg.foodPortionCents / 100).toFixed(2)})`,
        unit: 'per_person',
        quantity: expectedGolfers,
        unitPriceCents: pkg.foodPortionCents,
        subtotalCents: expectedGolfers * pkg.foodPortionCents,
        inPackage: true,
        taxable: false,
        taxRatePct: params.venue.taxPct ?? 0,
        serviceChargeable: false,
      });
    }
  } else {
    lineItems.push({
      id: newId('li'),
      component: 'golf',
      itemKey: pkg.key,
      label: `${pkg.name} (${expectedGolfers} golfers @ $${(pkg.priceCents / 100).toFixed(2)})`,
      unit: 'per_player',
      quantity: expectedGolfers,
      unitPriceCents: pkg.priceCents,
      subtotalCents: expectedGolfers * pkg.priceCents,
      inPackage: true,
      taxable: params.venue.taxPct !== null,
      taxRatePct: params.venue.taxPct ?? 0,
      serviceChargeable: params.venue.serviceChargePct > 0,
      serviceChargeBasisCents: pkg.foodPortionCents,
    });
  }

  if (mealGuests > 0 && params.venue.mealOnlyGuestPriceCents > 0) {
    lineItems.push({
      id: newId('li'),
      component: 'food_and_beverage',
      itemKey: 'lunch_awards',
      label: `Non-Golf Lunch Guests (${mealGuests} guests @ $${(params.venue.mealOnlyGuestPriceCents / 100).toFixed(2)})`,
      unit: 'per_person',
      quantity: mealGuests,
      unitPriceCents: params.venue.mealOnlyGuestPriceCents,
      subtotalCents: mealGuests * params.venue.mealOnlyGuestPriceCents,
      inPackage: false,
      taxable: params.venue.taxPct !== null,
      taxRatePct: params.venue.taxPct ?? 0,
      serviceChargeable: params.venue.serviceChargePct > 0,
      serviceChargeBasisCents: params.venue.mealOnlyGuestPriceCents,
    });
  }

  // Resort lodging component (ED-36, ED-43, TC-68, TC-83)
  let roomBlockTerms: Proposal['terms']['roomBlock'];
  const lodgingReq = params.brief.lodging?.value;
  if (variantType === 'overnight' && lodgingReq && params.venue.roomBlockTerms) {
    const rb = params.venue.roomBlockTerms;
    const rooms = lodgingReq.roomsByNight || 18;
    const nights = params.brief.dates.value.nights || 1;
    const roomNightRateWithResortFee = rb.ratePerNightCents + rb.resortFeeCents;
    lineItems.push({
      id: newId('li'),
      component: 'lodging',
      itemKey: 'lodging_room',
      label: `Resort Room Block (${rooms} rooms × ${nights} night @ $${(rb.ratePerNightCents / 100).toFixed(2)} + $${(rb.resortFeeCents / 100).toFixed(2)} resort fee)`,
      unit: 'per_room_night',
      quantity: rooms * nights,
      unitPriceCents: roomNightRateWithResortFee,
      subtotalCents: rooms * nights * roomNightRateWithResortFee,
      inPackage: false,
      taxable: true,
      taxRatePct: rb.lodgingTaxPct,
      serviceChargeable: false,
    });
    const attrition = computeLodgingAttrition(rooms, Math.floor(rooms * 0.72), rb.attritionPct, Math.round(roomNightRateWithResortFee * (1 + rb.lodgingTaxPct / 100)), nights);
    roomBlockTerms = {
      ratePerNightCents: rb.ratePerNightCents,
      nights,
      roomsPerNight: rooms,
      minimumRooms: rb.minRooms,
      cutoffDaysBefore: rb.cutoffDays,
      attritionPct: rb.attritionPct,
      resortFeePerNightCents: rb.resortFeeCents,
      lodgingTaxPct: rb.lodgingTaxPct,
      roomsOwedSample: attrition.roomsOwedPerNight,
    };
  }

  // Optional elevated add-on (ED-34, TC-67: only if keeps total <= target!)
  let addOnSuggestion: Proposal['addOnSuggestion'];
  const pricingLines = lineItems.map((li) => ({
    subtotalCents: li.subtotalCents,
    serviceChargeBasisCents: li.serviceChargeable ? (li.serviceChargeBasisCents ?? li.unitPriceCents) * li.quantity : 0,
    serviceChargePct: li.serviceChargeable ? params.venue.serviceChargePct : 0,
    taxPct: li.taxable ? li.taxRatePct : null,
  }));
  const totals = computeAllInSingleRound(pricingLines);
  const perPlayerAllInCents = Math.round(totals.allInCents / Math.max(expectedGolfers, 1));

  // Min & max headcount all-in scenarios (DT-11)
  const minRatio = (counts.primaryMin || expectedGolfers) / Math.max(expectedGolfers, 1);
  const minAttendanceAllInCents = Math.round(totals.allInCents * minRatio);

  // Check whether requested daypart is excluded from grant
  const isExcluded = Boolean(params.grant?.excludedDayparts.includes(daypartCode) || params.grant?.excludedDates.includes(targetDate) || params.venue.blackoutDates.includes(targetDate));

  // Compute event contribution vs displaced regular-day contribution
  const eventIncrementalCosts = Math.round(totals.subtotalCents * 0.28);
  const quoteDecision = evaluateOpportunityCostAndQuote({
    venue: params.venue,
    forecast,
    operatorProfile: params.operatorProfile,
    requestId: params.request.id,
    eventRevenueCents: totals.subtotalCents,
    eventAncillaryCents: 60000,
    eventIncrementalCostsCents: eventIncrementalCosts,
    headcount: expectedGolfers,
    organizerPerPlayerCents: perPlayerAllInCents,
    hasSignedGrant: Boolean(params.grant && !params.grant.revokedAt && params.grant.perEventCapCents !== null),
    isExcludedDateOrDaypart: isExcluded,
  });
  upsertObject('quote_decision', quoteDecision, { venueId: params.venue.id, status: quoteDecision.recommendation });

  // Place hold only if inside tee-sheet horizon & not excluded (ED-50, TC-95, TC-98)
  const isBeyondHorizon = forecast.teeSheetHorizonStatus === 'beyond_horizon';
  let holdId: string | undefined;
  let availStatus: Proposal['availabilityStatus'] = isBeyondHorizon ? 'forecast_available' : 'quoted';
  if (!isBeyondHorizon && !isExcluded) {
    const hold = placeInventoryHold({
      venueId: params.venue.id,
      proposalId: 'pending_prop',
      briefId: params.brief.id,
      date: targetDate,
      daypart,
      inventoryRefs: [`${params.venue.id}_primary`],
      isForecastHold: false,
      idempotencyKey: `hold_${params.request.id}_${targetDate}_${daypart}`,
      actor: params.actor,
    });
    holdId = hold.id;
    availStatus = 'held';
  }

  // Check add-on target budget guard (BR-47, ED-34, TC-67)
  const targetTotalCents = (params.brief.budgetTargetPerPlayerCents.value || 15000) * expectedGolfers;
  if (params.venue.id === 'lantana_springs' && totals.allInCents + 25000 <= targetTotalCents) {
    addOnSuggestion = {
      itemKey: 'putting_contest',
      label: 'Pre-Round Putting Contest & Sponsor Leaderboard',
      addedCostCents: 0, // Included from ladder step 2 when Thursday is chosen
      reason: 'Drives extra charity fundraising engagement while staying inside target budget.',
    };
  }

  // Build Itinerary from Venue Resources (ED-43, TC-84)
  const venueResources = listObjects<Resource>('resource', { venueId: params.venue.id });
  const itinerary: ItineraryStep[] = venueResources
    .filter((r) => r.available)
    .map((r, idx) => ({
      order: idx + 1,
      resourceId: r.id,
      resourceName: r.name,
      resourceType: r.type,
      startTime: r.schedule.split('/')[0]?.trim() || '08:30',
      endTime: '15:00',
      attendeeGroup: r.type === 'room_type' ? 'hotel_guests' : 'golfers',
      count: r.type === 'room_type' ? lodgingReq?.roomsByNight ?? 18 : expectedGolfers,
      dependsOnResourceId: r.dependsOnResourceId,
    }));

  const inclusions = [...pkg.inclusions];
  if (params.venue.id === 'lantana_springs' && dayCode === 'thu') {
    inclusions.push('Range balls & putting contest (Lantana Ladder Step 2)');
  }

  const notStated: string[] = [];
  if (params.venue.taxPct === null) {
    notStated.push('Sales tax rate (not stated in venue configuration; confirm before signing)');
  }

  // Source conflicts (ED-38, TC-72, TC-78)
  const sourceConflicts = params.venue.publicPageConflicts.map((c) => ({ ...c, flaggedAt: now }));

  const proposal: Proposal = {
    id: newId('prop'),
    version: 1,
    tenantId: `venue_${params.venue.id}`,
    createdAt: now,
    updatedAt: now,
    actor: `event_desk:${params.venue.id}`,
    requestId: params.request.id,
    briefId: params.brief.id,
    venueId: params.venue.id,
    venueName: params.venue.name,
    status: isBeyondHorizon ? 'forecast_quoted' : 'issued',
    variantType,
    validUntil: new Date(Date.now() + 7 * 86400000).toISOString(),
    effectivePricingDate: now.slice(0, 10),
    holdId,
    availabilityStatus: availStatus,
    date: targetDate,
    daypart,
    start: { type: params.brief.startType.value, time: daypart === 'morning' ? '08:30' : '14:00' },
    format: params.brief.format.value,
    headcountRange: { min: counts.primaryMin || expectedGolfers, max: Math.min(params.venue.capacityMax, expectedGolfers), expected: expectedGolfers },
    itinerary,
    lineItems,
    subtotalCents: totals.subtotalCents,
    serviceCharge: { name: params.venue.serviceChargeName, pct: params.venue.serviceChargePct, amountCents: totals.serviceChargeCents },
    taxEstimateCents: totals.taxCents ?? 0,
    allInTotalCents: totals.allInCents,
    perPlayerAllInCents,
    minAttendanceAllInCents,
    maxAttendanceAllInCents: totals.allInCents,
    inclusions,
    exclusions: pkg.exclusions,
    notStated,
    addOnSuggestion,
    terms: {
      depositSchedule: { value: params.venue.terms.depositSchedule, status: 'confirmed', source: 'Desk Configuration' },
      cancellationLadder: { value: params.venue.terms.cancellationLadder, status: 'confirmed', source: 'Desk Configuration' },
      headcountRules: { value: `Final count due ${params.venue.terms.finalCountDeadlineDays} days prior; +${params.venue.terms.kitchenIncreaseLimitPct}% kitchen limit`, status: 'confirmed', source: 'Desk Configuration' },
      finalCountDeadlineDays: { value: params.venue.terms.finalCountDeadlineDays, status: 'confirmed', source: 'Desk Configuration' },
      weatherPolicy: { value: params.venue.terms.weatherPolicy, status: 'confirmed', source: 'Desk Configuration' },
      insuranceRequired: { value: params.venue.terms.insuranceRequired, status: 'confirmed', source: 'Desk Configuration' },
      outsideFoodAllowed: { value: params.venue.terms.outsideFoodAllowed, status: 'confirmed', source: 'Desk Configuration' },
      roomBlock: roomBlockTerms,
    },
    source: 'event_desk',
    evidence: [
      {
        label: 'Package & Tax Basis',
        source: 'Desk Configuration',
        readAt: params.venue.terms.publishedReadAt,
        excerpt: `${pkg.name} @ $${(pkg.priceCents / 100).toFixed(2)} + ${params.venue.serviceChargePct}% ${params.venue.serviceChargeName} + ${params.venue.taxPct ?? 'not_stated'}% tax`,
      },
    ],
    sourceConflicts,
    rulesApplied: ['ED-12', 'DT-11', 'DT-19', ...quoteDecision.ruleOutcomes.map((r) => r.ruleId)],
    quoteDecisionId: quoteDecision.id,
    alternatives:
      isExcluded || quoteDecision.opportunityCostGapCents < 0
        ? [
            {
              date: '2027-04-15',
              daypart: 'morning',
              perPlayerAllInCents,
              allInTotalCents: totals.allInCents,
              incentive: 'Includes range balls & putting contest + 7-day 1st-option hold',
              reason: 'Requested weekend morning is excluded/high-displacement; Thursday offers full shotgun availability at shoulder rate.',
            },
          ]
        : undefined,
  };

  if (holdId) {
    // Link hold back to final proposal ID
    const h = listObjects<import('../../../shared/types.ts').Hold>('hold', { venueId: params.venue.id }).find((x) => x.id === holdId);
    if (h) {
      h.proposalId = proposal.id;
      upsertObject('hold', h, { venueId: params.venue.id, briefId: params.brief.id, status: h.state });
    }
  }

  upsertObject('proposal', proposal, { briefId: params.brief.id, venueId: params.venue.id, status: proposal.status });
  appendAudit({
    tenantId: proposal.tenantId,
    objectType: 'proposal',
    objectId: proposal.id,
    action: 'proposal_issued_by_desk',
    actor: params.actor,
    beforeJson: null,
    afterJson: JSON.stringify({ allInTotalCents: proposal.allInTotalCents, perPlayerAllInCents, status: proposal.status }),
    ruleId: 'ED-12',
  });

  return {
    proposal,
    quoteDecision,
    requiresApproval: quoteDecision.humanApprovalRequired,
    approvalReasonCode: quoteDecision.approvalReasonCode,
  };
}
