import type { AttendeeGroups, Brief, EventOrder, Proposal, VenueConfig } from '../../shared/types.ts';
import { computeAllInSingleRound } from '../core/math.ts';

export interface GenericParticipantCounts {
  primaryMin: number;
  primaryMax: number;
  secondaryMealCount: number;
  receptionCount: number;
  lodgingRoomsCount: number;
  spectatorCount: number;
}

export function extractParticipantCounts(attendees: AttendeeGroups): GenericParticipantCounts {
  const lodgingValues = Object.values(attendees.hotelGuestsByNight ?? {});
  return {
    primaryMin: attendees.golfersMin,
    primaryMax: attendees.golfersMax,
    secondaryMealCount: attendees.mealOnlyGuests,
    receptionCount: attendees.receptionGuests,
    lodgingRoomsCount: lodgingValues.length > 0 ? Math.max(...lodgingValues) : 0,
    spectatorCount: attendees.spectators,
  };
}

export function buildShareableAttendees(attendees: AttendeeGroups): AttendeeGroups {
  const counts = extractParticipantCounts(attendees);
  return {
    ...attendees,
    golfersMin: counts.primaryMin,
    golfersMax: counts.primaryMax,
  };
}

export function getLockedPrimaryCount(lockedHeadcount: EventOrder['lockedHeadcount']): number | undefined {
  return lockedHeadcount?.golfers;
}

export function computeVenuePrimaryUnitsNeeded(venue: VenueConfig, headcount: number): { units: number; unitType: string } {
  if (venue.bayFormula) {
    const units = Math.ceil(headcount / Math.max(venue.bayFormula.playersPerBay, 1));
    return { units, unitType: 'unit_block' };
  }
  return { units: headcount, unitType: 'participant' };
}

export function estimateVenuePerParticipantAllInFromPack(venue: VenueConfig, brief: Brief): { cents: number | null; status: 'published' | 'not_stated' } {
  if (venue.packages.length === 0) {
    return { cents: null, status: 'not_stated' };
  }
  const counts = extractParticipantCounts(brief.attendees.value);
  const headcount = Math.max(counts.primaryMax || counts.primaryMin || 10, 1);
  const pkg = venue.packages.find((p) => headcount >= p.minHeadcount && headcount <= p.maxHeadcount) ?? venue.packages[0];

  if (pkg.priceUnit === 'per_bay_hour') {
    const capacityPerUnit = venue.bayFormula?.playersPerBay ?? 6;
    const units = Math.ceil(headcount / capacityPerUnit);
    const totalSubtotal = units * 2 * pkg.priceCents + headcount * pkg.foodPortionCents;
    const res = computeAllInSingleRound([{ subtotalCents: totalSubtotal, serviceChargeBasisCents: 0, serviceChargePct: venue.serviceChargePct, taxPct: venue.taxPct }]);
    return { cents: Math.round(res.allInCents / headcount), status: 'published' };
  }

  const res = computeAllInSingleRound([
    {
      subtotalCents: pkg.priceCents,
      serviceChargeBasisCents: pkg.foodPortionCents,
      serviceChargePct: venue.serviceChargePct,
      taxPct: venue.taxPct,
    },
  ]);
  return { cents: res.allInCents, status: 'published' };
}

export function checkVenueStartCompatibility(venue: VenueConfig, requestedStart: string): string | null {
  if (requestedStart === 'shotgun' && venue.packId !== 'golf_course') {
    return `Venue uses bays/spaces rather than course ${requestedStart} format`;
  }
  return null;
}

export function isCoveredWeatherVenue(venue: VenueConfig): boolean {
  return venue.packId !== 'golf_course';
}

export function isElevatedHospitalityVenue(venueType: string): boolean {
  const lower = venueType.toLowerCase();
  return lower.includes('resort') || lower.includes('private');
}

export function getVenueQualityBaseline(venueType: string): number {
  const lower = venueType.toLowerCase();
  if (lower.includes('resort') || lower.includes('private')) return 95;
  if (lower.includes('semi')) return 85;
  return 70;
}

export function getVenueMaxCapacity(venue: VenueConfig): number {
  return venue.capacityMax;
}

export function getPrimaryFieldLabel(brief: Brief): string {
  return brief.eventType.value;
}

export function getPrimaryPackageKeyFromProposal(proposal: Proposal): string {
  return proposal.lineItems[0]?.itemKey ?? 'primary_package';
}
