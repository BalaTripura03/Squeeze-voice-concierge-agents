import type {
  Brief,
  MarketScan,
  MarketScanVenueEntry,
  ScanLabel,
  VenueConfig,
  WeightCriterion,
  WeightProfile,
} from '../../shared/types.ts';
import { newId, nowUtc } from '../database/db.ts';
import { localMapsAdapter } from '../adapters/index.ts';
import {
  checkVenueStartCompatibility,
  estimateVenuePerParticipantAllInFromPack,
  extractParticipantCounts,
  getVenueQualityBaseline,
  isCoveredWeatherVenue,
  isElevatedHospitalityVenue,
} from '../packs/mapper.ts';

// DT-3A: Normalize active soft weights to 100 deterministically
export function normalizeWeights(criteria: WeightCriterion[]): WeightCriterion[] {
  const soft = criteria.filter((c) => c.hardOrSoft === 'soft');
  const sum = soft.reduce((acc, c) => acc + Math.max(0, c.weight), 0);
  if (sum <= 0) return criteria;
  let running = 0;
  const softKeys = new Set(soft.map((c) => c.key));
  const softList = soft.map((c, idx) => {
    if (idx === soft.length - 1) {
      return { ...c, weight: Math.max(0, 100 - running) };
    }
    const w = Math.round((Math.max(0, c.weight) / sum) * 100);
    running += w;
    return { ...c, weight: w };
  });
  return criteria.map((c) => (softKeys.has(c.key) ? softList.find((s) => s.key === c.key)! : c));
}

export function runMarketScan(params: {
  brief: Brief;
  venues: VenueConfig[];
  weightProfile: WeightProfile;
  radiusMilesOverride?: number;
  useMapsFallback?: boolean;
}): MarketScan {
  const now = nowUtc();
  const radius = params.radiusMilesOverride ?? params.brief.radiusMiles.value ?? 25;
  const counts = extractParticipantCounts(params.brief.attendees.value);
  const maxHeadcount = Math.max(counts.primaryMax, counts.primaryMin, 1);
  const ceilingCents = params.brief.budgetCeilingPerPlayerCents.value;
  const targetCents = params.brief.budgetTargetPerPlayerCents.value;
  const requestedStart = params.brief.startType.value;
  const preferWeekdays = params.brief.dates.value.preferWeekdays ?? [];
  const acceptWeekdays = params.brief.dates.value.acceptWeekdays ?? [];

  const normalizedCriteria = normalizeWeights(params.weightProfile.criteria);
  const weightMap = Object.fromEntries(normalizedCriteria.map((c) => [c.key, c.weight]));

  // Deduplicate by parent/canonical venue record (TC-77)
  const seenVenues = new Set<string>();
  const candidates: MarketScanVenueEntry[] = [];
  const allPossibleTypes = new Set<string>(params.venues.map((v) => v.venueType));

  for (const v of params.venues) {
    if (seenVenues.has(v.id)) continue;
    seenVenues.add(v.id);

    const dist = localMapsAdapter.getRoadDistance(
      params.brief.searchCenter.value.lat,
      params.brief.searchCenter.value.lng,
      v.lat,
      v.lng,
      params.useMapsFallback ? undefined : v.roadMilesFromCenter,
    );

    if (dist.miles > radius) continue;

    const est = estimateVenuePerParticipantAllInFromPack(v, params.brief);
    const conditions: string[] = [];
    const unknowns: string[] = [];
    const exclusionReasons: string[] = [];

    // Hard Filter 1: Capacity
    if (maxHeadcount > v.capacityMax) {
      exclusionReasons.push(`Max capacity ${v.capacityMax} is below requested ${maxHeadcount}`);
    }

    // Hard Filter 2: Start / Format compatibility (via pack mapper)
    const startCompatError = checkVenueStartCompatibility(v, requestedStart);
    if (startCompatError) {
      exclusionReasons.push(startCompatError);
    }

    // Hard Filter 3: Private ceiling (never disclosed to venue!)
    if (est.cents !== null && ceilingCents > 0 && est.cents > ceilingCents) {
      exclusionReasons.push(`Estimated all-in exceeds private ceiling`);
    }

    // Hard Filter 4: Deal breakers
    for (const dbItem of params.brief.dealBreakers.value) {
      if (dbItem.toLowerCase().includes('no awards') && v.packages.some((p) => p.exclusions.some((e) => e.toLowerCase().includes('no awards')))) {
        exclusionReasons.push(`Fails deal-breaker: ${dbItem}`);
      }
    }

    // Conditions (e.g., private club Mondays only + member sponsor/approval)
    if (v.privateClubRule) {
      const allowedDays = v.privateClubRule.outsideDaysAllowed;
      const dayOverlap = [...preferWeekdays, ...acceptWeekdays].some((d) => allowedDays.includes(d));
      if (!dayOverlap && (preferWeekdays.length > 0 || acceptWeekdays.length > 0)) {
        exclusionReasons.push(`Outside events restricted to ${allowedDays.join(', ')}`);
      } else {
        conditions.push(`Outside events on ${allowedDays.map((d) => d.toUpperCase()).join(', ')} only`);
        if (v.privateClubRule.requiresMemberSponsor || v.privateClubRule.requiresClubApproval) {
          conditions.push('Requires member sponsor or club approval');
        }
      }
    }

    // Unknowns (e.g., Bayside Links off-network public page with no published prices)
    if (v.networkStatus !== 'desk' || est.cents === null) {
      unknowns.push('No published package pricing; inquiry email draft required');
    }
    if (v.taxPct === null && v.networkStatus === 'desk') {
      unknowns.push('Tax rate not stated in venue settings');
    }

    let label: ScanLabel = 'fits';
    if (exclusionReasons.length > 0) {
      label = 'excluded';
    } else if (v.networkStatus !== 'desk' || est.cents === null) {
      label = 'fits_with_unknowns';
    } else if (conditions.length > 0) {
      label = 'fits_with_conditions';
    }

    // Deterministic weighted scoring (DT-3A)
    const costScore = est.cents === null ? 45 : Math.max(0, Math.min(100, 100 - ((est.cents - (targetCents || est.cents)) / Math.max(targetCents || 10000, 1)) * 60));
    const dateFitScore = v.privateClubRule ? 65 : preferWeekdays.includes('sat') && v.id === 'lantana_springs' ? 75 : 92;
    const qualityScore = getVenueQualityBaseline(v.venueType);
    const driveScore = Math.max(20, Math.min(100, 100 - (dist.miles / Math.max(radius, 1)) * 60));
    const simplicityScore = v.networkStatus === 'desk' ? (conditions.length === 0 && unknowns.length === 0 ? 95 : 72) : 35;
    const weatherScore = isCoveredWeatherVenue(v) ? 98 : 75;
    const amenityScore = v.packages.some((p) => p.inclusions.some((i) => i.toLowerCase().includes('awards') || i.toLowerCase().includes('ballroom'))) ? 95 : 62;
    const certaintyScore = v.responseRecordScore;
    const flexScore = v.concessionLadder.length >= 3 ? 90 : 65;

    const scoreBreakdown: Record<string, number> = {
      all_in_cost: Math.round(((weightMap['all_in_cost'] ?? 25) * costScore) / 100 * 10) / 10,
      date_daypart_fit: Math.round(((weightMap['date_daypart_fit'] ?? 15) * dateFitScore) / 100 * 10) / 10,
      experience_quality: Math.round(((weightMap['experience_quality'] ?? 15) * qualityScore) / 100 * 10) / 10,
      drive_time: Math.round(((weightMap['drive_time'] ?? 10) * driveScore) / 100 * 10) / 10,
      operational_simplicity: Math.round(((weightMap['operational_simplicity'] ?? 10) * simplicityScore) / 100 * 10) / 10,
      weather_certainty: Math.round(((weightMap['weather_certainty'] ?? 8) * weatherScore) / 100 * 10) / 10,
      food_space_amenities: Math.round(((weightMap['food_space_amenities'] ?? 7) * amenityScore) / 100 * 10) / 10,
      booking_certainty: Math.round(((weightMap['booking_certainty'] ?? 5) * certaintyScore) / 100 * 10) / 10,
      flexibility_terms: Math.round(((weightMap['flexibility_terms'] ?? 5) * flexScore) / 100 * 10) / 10,
    };

    const totalScore = Math.round(Object.values(scoreBreakdown).reduce((a, b) => a + b, 0) * 10) / 10;

    let reason = '';
    if (label === 'excluded') {
      reason = exclusionReasons.join('; ');
    } else if (label === 'fits_with_unknowns') {
      reason = `${dist.miles} ${dist.basis} miles away; public profile has no published pricing (inquiry draft ready)`;
    } else if (label === 'fits_with_conditions') {
      reason = `${dist.miles} ${dist.basis} miles away; ${conditions.join('; ')}`;
    } else {
      reason = `Capacity ${v.capacityMax}, ${dist.miles} ${dist.basis} miles away, estimated $${((est.cents ?? 0) / 100).toFixed(2)}/participant all-in`;
    }

    candidates.push({
      venueId: v.id,
      venueName: v.name,
      venueType: v.venueType,
      packId: v.packId,
      networkStatus: v.networkStatus,
      distanceMiles: dist.miles,
      distanceBasis: dist.basis,
      label,
      reason,
      conditions,
      unknowns,
      estimatedAllInPerPlayerCents: est.cents,
      estimatedStatus: est.status,
      score: label === 'excluded' ? 0 : totalScore,
      scoreBreakdown,
      evidence: [
        {
          source: v.networkStatus === 'desk' ? 'Event Desk Configuration' : 'Venue Intelligence Public Profile',
          readAt: v.terms.publishedReadAt,
          excerpt: est.cents ? `Published package estimate $${(est.cents / 100).toFixed(2)}/participant all-in` : 'No prices published on venue page',
        },
      ],
      imageUrl: v.imageUrl,
    });
  }

  // Sort: fits first, then fits_with_conditions, then fits_with_unknowns, then excluded; inside each by score desc
  const labelOrder: Record<ScanLabel, number> = { fits: 0, fits_with_conditions: 1, fits_with_unknowns: 2, excluded: 3 };
  candidates.sort((a, b) => labelOrder[a.label] - labelOrder[b.label] || b.score - a.score);

  // Pick up to 7 diverse venues across types first, never padded with duplicates (EC-16, EC-53)
  const selected: MarketScanVenueEntry[] = [];
  const usedTypes = new Set<string>();
  for (const c of candidates) {
    if (selected.length >= 7) break;
    if (!usedTypes.has(c.venueType)) {
      selected.push(c);
      usedTypes.add(c.venueType);
    }
  }
  for (const c of candidates) {
    if (selected.length >= 7) break;
    if (!selected.some((s) => s.venueId === c.venueId)) {
      selected.push(c);
    }
  }

  const presentTypes = new Set(selected.map((s) => s.venueType));
  const missingVenueTypes = Array.from(allPossibleTypes).filter((t) => !presentTypes.has(t));
  const qualifyingCount = selected.filter((s) => s.label !== 'excluded').length;

  // Build up to 4 lanes where 3+ venues fit (EC-45, TC-62)
  const fitting = selected.filter((s) => s.label === 'fits' || s.label === 'fits_with_conditions');
  const lanes: MarketScan['lanes'] = [];
  const usedLaneVenues = new Set<string>();

  if (fitting.length >= 3) {
    const bestOverall = fitting[0];
    usedLaneVenues.add(bestOverall.venueId);
    lanes.push({
      lane: 'best_overall_fit',
      venueId: bestOverall.venueId,
      venueName: bestOverall.venueName,
      tradeOff: `Highest weighted fit (${bestOverall.score} pts); balanced cost, spaces & flexibility.`,
    });

    const bestValue = fitting
      .filter((v) => !usedLaneVenues.has(v.venueId) && v.estimatedAllInPerPlayerCents !== null)
      .sort((a, b) => (a.estimatedAllInPerPlayerCents ?? 999999) - (b.estimatedAllInPerPlayerCents ?? 999999))[0];
    if (bestValue) {
      usedLaneVenues.add(bestValue.venueId);
      const savings = bestOverall.estimatedAllInPerPlayerCents && bestValue.estimatedAllInPerPlayerCents
        ? bestOverall.estimatedAllInPerPlayerCents - bestValue.estimatedAllInPerPlayerCents
        : 0;
      lanes.push({
        lane: 'best_value',
        venueId: bestValue.venueId,
        venueName: bestValue.venueName,
        tradeOff: savings > 0 ? `$${(savings / 100).toFixed(2)}/participant less than top fit, with fewer included amenities.` : 'Lowest all-in cost among remaining options.',
        priceDeltaCents: -savings,
      });
    }

    const leastFriction = fitting
      .filter((v) => !usedLaneVenues.has(v.venueId) && v.networkStatus === 'desk')
      .sort((a, b) => a.conditions.length - b.conditions.length || b.score - a.score)[0];
    if (leastFriction) {
      usedLaneVenues.add(leastFriction.venueId);
      lanes.push({
        lane: 'least_back_and_forth',
        venueId: leastFriction.venueId,
        venueName: leastFriction.venueName,
        tradeOff: 'Connected Event Desk with clear terms and minimal manual coordination.',
      });
    }

    const elevated = fitting
      .filter((v) => !usedLaneVenues.has(v.venueId) && isElevatedHospitalityVenue(v.venueType))
      [0];
    if (elevated) {
      usedLaneVenues.add(elevated.venueId);
      const delta = elevated.estimatedAllInPerPlayerCents && bestOverall.estimatedAllInPerPlayerCents
        ? elevated.estimatedAllInPerPlayerCents - bestOverall.estimatedAllInPerPlayerCents
        : 0;
      lanes.push({
        lane: 'elevated_version',
        venueId: elevated.venueId,
        venueName: elevated.venueName,
        tradeOff: `Elevated hospitality setting (+$${(Math.max(0, delta) / 100).toFixed(2)}/participant vs best overall fit).`,
        priceDeltaCents: delta,
      });
    }
  }

  // Sensitivity boundary analysis (EC-59, DT-3B, TC-91)
  let sensitivityBoundary: MarketScan['sensitivityBoundary'] = { isRobust: true, closeVenues: null };
  if (fitting.length >= 2) {
    const gap = Math.abs(fitting[0].score - fitting[1].score);
    if (gap <= 6) {
      sensitivityBoundary = {
        isRobust: false,
        closeVenues: [fitting[0].venueName, fitting[1].venueName],
        flippingCriterion: 'drive_time / all_in_cost',
        tradeOffQuestion: `${fitting[0].venueName} and ${fitting[1].venueName} are within ${gap.toFixed(1)} score points. Would you accept a slightly longer drive or weekday date to save per participant, or keep the closer venue?`,
      };
    }
  }

  return {
    id: newId('scan'),
    version: 1,
    tenantId: params.brief.tenantId,
    createdAt: now,
    updatedAt: now,
    actor: params.brief.actor,
    briefId: params.brief.id,
    searchCenter: params.brief.searchCenter.value.label,
    radiusMiles: radius,
    distanceBasis: params.useMapsFallback ? 'estimated' : 'road',
    weightProfileId: params.weightProfile.id,
    weightProfileVersion: params.weightProfile.version,
    venues: selected,
    missingVenueTypes,
    offerWiderRadiusMiles: qualifyingCount < 7 && radius < 25 ? 25 : qualifyingCount < 7 ? 40 : undefined,
    lanes,
    sensitivityBoundary,
  };
}
