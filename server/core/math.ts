// Deterministic financial & pricing engine (EC-10 to EC-12, DT-11, DT-19, DT-5, DT-6, DT-9, ED-36)
// Strictly pack-agnostic: never references any vertical pack term (TC-47).

export function roundHalfUp(val: number): number {
  return Math.floor(val + 0.5);
}

export interface OrganizerMathInput {
  directCostPerParticipantCents: number;
  contributionPerParticipantCents: number;
  fixedCostsCents: number;
  confirmedSponsorshipCents: number;
  attendanceLevels: [number, number, number];
  costPerParticipantOverrideCents?: number;
}

export interface OrganizerMathOutput {
  participantPriceCents: number;
  groupOfFourPriceCents: number;
  breakEvenCount: number | null;
  breakEvenMessage: string;
  scenarios: Array<{
    attendance: number;
    grossRevenueCents: number;
    totalExpensesCents: number;
    netRaisedCents: number;
  }>;
}

export function computeOrganizerMath(input: OrganizerMathInput): OrganizerMathOutput {
  const participantPriceCents = input.directCostPerParticipantCents + input.contributionPerParticipantCents;
  const groupOfFourPriceCents = participantPriceCents * 4;
  const varCostPerParticipant = input.costPerParticipantOverrideCents ?? input.directCostPerParticipantCents;
  const marginPerParticipant = participantPriceCents - varCostPerParticipant;
  const netFixed = input.fixedCostsCents - input.confirmedSponsorshipCents;

  let breakEvenCount: number | null = null;
  let breakEvenMessage = '';
  if (marginPerParticipant <= 0) {
    breakEvenMessage = 'No break-even: participant price does not exceed variable cost per participant.';
  } else if (netFixed <= 0) {
    breakEvenCount = 0;
    breakEvenMessage = 'Break-even already met by confirmed sponsorships.';
  } else {
    breakEvenCount = Math.ceil(netFixed / marginPerParticipant);
    breakEvenMessage = `${breakEvenCount} participants needed to break even.`;
  }

  const scenarios = input.attendanceLevels.map((attendance) => {
    const grossRevenueCents = attendance * participantPriceCents + input.confirmedSponsorshipCents;
    const totalExpensesCents = input.fixedCostsCents + attendance * varCostPerParticipant;
    const netRaisedCents = attendance * marginPerParticipant + input.confirmedSponsorshipCents - input.fixedCostsCents;
    return { attendance, grossRevenueCents, totalExpensesCents, netRaisedCents };
  });

  return {
    participantPriceCents,
    groupOfFourPriceCents,
    breakEvenCount,
    breakEvenMessage,
    scenarios,
  };
}

export interface LinePricingInput {
  subtotalCents: number;
  serviceChargeBasisCents: number;
  serviceChargePct: number;
  taxPct: number | null;
}

// DT-19: Line items + service charge + tax, in cents, rounded half up ONCE at the end
export function computeAllInSingleRound(lines: LinePricingInput[]): {
  subtotalCents: number;
  serviceChargeCents: number;
  taxCents: number | null;
  allInCents: number;
} {
  let subtotalCents = 0;
  let exactServiceCharge = 0;
  let exactTax = 0;
  let hasAnyNullTax = false;

  for (const line of lines) {
    subtotalCents += line.subtotalCents;
    const lineSc = (line.serviceChargeBasisCents * line.serviceChargePct) / 100;
    exactServiceCharge += lineSc;
    if (line.taxPct === null) {
      hasAnyNullTax = true;
    } else {
      exactTax += ((line.subtotalCents + lineSc) * line.taxPct) / 100;
    }
  }

  const serviceChargeCents = roundHalfUp(exactServiceCharge);
  const taxCents = hasAnyNullTax ? null : roundHalfUp(exactTax);
  const allInCents = roundHalfUp(subtotalCents + exactServiceCharge + (hasAnyNullTax ? 0 : exactTax));

  return {
    subtotalCents,
    serviceChargeCents,
    taxCents,
    allInCents,
  };
}

// ED-36 / TC-70: Room-block attrition calculation
export function computeLodgingAttrition(
  roomsInBlock: number,
  roomsPickedUp: number,
  attritionPct: number,
  allInPerRoomNightCents: number,
  nights = 1,
): { roomsOwedPerNight: number; chargeCents: number } {
  const minRequired = Math.ceil((roomsInBlock * attritionPct) / 100);
  const roomsOwedPerNight = Math.max(roomsPickedUp, minRequired);
  const chargeCents = roomsOwedPerNight * nights * allInPerRoomNightCents;
  return { roomsOwedPerNight, chargeCents };
}

// DT-6 / ED-24 / TC-43: Deterministic cancellation refund & fee calculation
export function computeCancellationOutcome(params: {
  canceledBy: 'organizer' | 'venue';
  hoursSinceSigning: number;
  daysBeforeEvent: number;
  estimatedTotalCents: number;
  depositPaidCents: number;
  totalPaidCents: number;
}): { venueKeepsCents: number; refundCents: number; ruleApplied: string } {
  if (params.canceledBy === 'venue') {
    return {
      venueKeepsCents: 0,
      refundCents: params.totalPaidCents,
      ruleApplied: 'DT-6: Venue cancellation triggers full refund of everything paid',
    };
  }

  if (params.hoursSinceSigning <= 72 && params.daysBeforeEvent >= 30) {
    return {
      venueKeepsCents: 0,
      refundCents: params.totalPaidCents,
      ruleApplied: 'DT-6: Within 72h grace window and 30+ days before event (full refund)',
    };
  }

  let venueKeepsCents = 0;
  let ruleApplied = '';
  if (params.daysBeforeEvent >= 90) {
    venueKeepsCents = params.depositPaidCents;
    ruleApplied = 'DT-6: 90+ days before event (venue keeps deposit)';
  } else if (params.daysBeforeEvent >= 30) {
    venueKeepsCents = roundHalfUp(params.estimatedTotalCents * 0.5);
    ruleApplied = 'DT-6: 30 to 89 days before event (venue keeps 50% of estimated total)';
  } else {
    venueKeepsCents = params.estimatedTotalCents;
    ruleApplied = 'DT-6: Under 30 days before event (venue keeps 100% of estimated total)';
  }

  const clampedKept = Math.min(venueKeepsCents, params.totalPaidCents);
  const refundCents = Math.max(0, params.totalPaidCents - clampedKept);
  return { venueKeepsCents: clampedKept, refundCents, ruleApplied };
}

// DT-5: Deposit schedule rule
export function computeDepositRule(daysBeforeEvent: number, minDepositPctOverride?: number): {
  depositPct: number;
  secondInstallmentPct: number;
  dueScheduleLabel: string;
} {
  if (daysBeforeEvent < 30) {
    return { depositPct: 100, secondInstallmentPct: 0, dueScheduleLabel: '100% due at signing (under 30 days out), adjusted at final count' };
  }
  if (daysBeforeEvent < 90) {
    const pct = minDepositPctOverride && minDepositPctOverride <= 50 ? minDepositPctOverride : 50;
    return { depositPct: pct, secondInstallmentPct: 0, dueScheduleLabel: `${pct}% due at signing; balance after locked final count` };
  }
  const pct = minDepositPctOverride && minDepositPctOverride <= 25 ? minDepositPctOverride : 25;
  return {
    depositPct: pct,
    secondInstallmentPct: 25,
    dueScheduleLabel: `${pct}% due at signing; 25% at 60 days before; balance after locked final count`,
  };
}
