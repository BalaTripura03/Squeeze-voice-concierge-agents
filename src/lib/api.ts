import type {
  ApprovalItem,
  AuditEvent,
  AuthorityGrant,
  Brief,
  ChangeOrder,
  Counter,
  CounterAsk,
  DemandForecast,
  DemoUser,
  DoorType,
  EventOrder,
  FeatureSwitches,
  Hold,
  KnowledgeDocument,
  MarketScan,
  Milestone,
  Opportunity,
  OutboxMessage,
  PaymentItem,
  Proposal,
  QuoteDecision,
  Resource,
  VenueConfig,
  VenueRequest,
  WeightProfile,
} from '../../shared/types.ts';

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(url: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, data.error ?? 'error', data.message ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getDemoUsers: () => requestJson<{ users: DemoUser[] }>('/api/demo/users'),
  login: (email: string, password = 'demo-password') =>
    requestJson<{ user: DemoUser; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  resetDemo: (token: string) => requestJson<{ ok: boolean; message: string }>('/api/demo/reset', { method: 'POST' }, token),

  // Concierge & Briefs
  getScenarios: (token: string) =>
    requestJson<{
      scenarios: Array<{
        id: string;
        label: string;
        subtitle: string;
        briefId?: string;
        messages: string[];
      }>;
    }>('/api/concierge/scenarios', {}, token),

  conciergeChat: (
    token: string,
    payload: { briefId?: string; message: string; useLiveAi?: boolean; door?: DoorType; lockedVenueId?: string },
  ) =>
    requestJson<{
      blockedUnder18?: boolean;
      brief?: Brief;
      conversationId?: string;
      messages?: Array<{ role: 'user' | 'assistant'; text: string; at: string }>;
      reply: string;
      legalFlag?: string;
      youthSafetyNotice?: string;
      inferredWeightHint?: string;
      modelUsed: string;
      promptVersion: string;
    }>('/api/concierge/chat', { method: 'POST', body: JSON.stringify(payload) }, token),

  listBriefs: (token: string) => requestJson<{ briefs: Brief[] }>('/api/briefs', {}, token),
  createBrief: (token: string, payload: { door?: DoorType; lockedVenueId?: string; eventType?: string; eventName?: string }) =>
    requestJson<{ brief: Brief }>('/api/briefs', { method: 'POST', body: JSON.stringify(payload) }, token),
  getBrief: (token: string, id: string) =>
    requestJson<{ brief: Brief; messages: Array<{ role: 'user' | 'assistant'; text: string; at: string }> }>(`/api/briefs/${id}`, {}, token),
  updateBrief: (token: string, id: string, patch: Partial<Brief>) =>
    requestJson<{ brief: Brief }>(`/api/briefs/${id}`, { method: 'PUT', body: JSON.stringify(patch) }, token),
  confirmBrief: (token: string, id: string) =>
    requestJson<{ brief: Brief }>(`/api/briefs/${id}/confirm`, { method: 'POST' }, token),
  verifyContact: (token: string, id: string, payload: { email?: string; phone?: string; smsOptIn?: boolean; code?: string }) =>
    requestJson<{ brief: Brief; message: string }>(`/api/briefs/${id}/verify-contact`, { method: 'POST', body: JSON.stringify(payload) }, token),
  verifyCharity: (token: string, id: string, payload: { legalName?: string; ein?: string; determinationLetterUploaded?: boolean }) =>
    requestJson<{
      brief: Brief;
      verification: {
        status: string;
        ein: string;
        claimedLegalName: string;
        matchedLegalName?: string;
        charityTermsUnlocked: boolean;
        requiresHumanReview: boolean;
        message: string;
      };
    }>(`/api/briefs/${id}/verify-charity`, { method: 'POST', body: JSON.stringify(payload) }, token),

  computeMath: (
    token: string,
    id: string,
    payload: {
      directCostPerParticipantCents?: number;
      contributionPerParticipantCents?: number;
      fixedCostsCents?: number;
      confirmedSponsorshipCents?: number;
      costPerParticipantOverrideCents?: number;
      attendanceLevels?: [number, number, number];
      contingencyPct?: number;
      proposalId?: string;
    },
  ) =>
    requestJson<{
      math: {
        playerPriceCents: number;
        foursomePriceCents: number;
        nonGolfGuestPriceCents: number;
        breakEvenParticipants: number | null;
        breakEvenMessage: string;
        scenarios: Array<{ attendance: number; revenueCents: number; expensesCents: number; netRaisedCents: number }>;
      };
      worksheet: Array<{ key: string; label: string; amountCents: number; sourceLabel: string }>;
    }>(`/api/briefs/${id}/math`, { method: 'POST', body: JSON.stringify(payload) }, token),

  getCopyTemplates: (token: string, id: string, payload: { proposalId?: string; playerPriceCents?: number; netRaisedCents?: number }) =>
    requestJson<{ registrationCopy: string; thankYouDrafts: { participants: string; sponsors: string; volunteers: string } }>(
      `/api/briefs/${id}/copy-templates`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  draftOffNetworkEmail: (token: string, briefId: string, venueId: string) =>
    requestJson<{ draft: { subject: string; body: string }; sentBySqueez: boolean; notice: string }>(
      `/api/briefs/${briefId}/draft-email`,
      { method: 'POST', body: JSON.stringify({ venueId }) },
      token,
    ),

  parseOffNetworkReply: (token: string, briefId: string, venueId: string, rawEmailText: string) =>
    requestJson<{
      parsed: {
        perPlayerPriceCents?: number;
        cancellationTerm: string;
        weatherTerm: string;
        depositTerm: string;
        proposal: Proposal;
      };
    }>(`/api/briefs/${briefId}/parse-reply`, { method: 'POST', body: JSON.stringify({ venueId, rawEmailText }) }, token),

  dispatchBrief: (
    token: string,
    briefId: string,
    payload: { venueIds?: string[]; requestedDateOverride?: string; variantType?: 'core' | 'overnight' | 'elevated'; includeMemberSponsorApproval?: boolean },
  ) =>
    requestJson<{
      brief: Brief;
      dispatched: Array<{
        venueId: string;
        request: VenueRequest;
        proposal: Proposal | null;
        requiresApproval: boolean;
        approvalReasonCode?: string;
        blockedReason?: string;
      }>;
    }>(`/api/briefs/${briefId}/dispatch`, { method: 'POST', body: JSON.stringify(payload) }, token),

  // Market Scans & Weight Profiles
  runMarketScan: (
    token: string,
    payload: { briefId: string; radiusMilesOverride?: number; useMapsFallback?: boolean; weightProfileId?: string },
  ) => requestJson<{ scan: MarketScan; weightProfile: WeightProfile }>('/api/market-scans', { method: 'POST', body: JSON.stringify(payload) }, token),
  listMarketScans: (token: string, briefId?: string) =>
    requestJson<{ scans: MarketScan[] }>(`/api/market-scans${briefId ? `?briefId=${encodeURIComponent(briefId)}` : ''}`, {}, token),
  listWeightProfiles: (token: string, party?: 'organizer' | 'operator') =>
    requestJson<{ profiles: WeightProfile[] }>(`/api/weight-profiles${party ? `?party=${party}` : ''}`, {}, token),
  updateWeightProfile: (token: string, id: string, payload: { criteria: WeightProfile['criteria']; name?: string; confirm?: boolean }) =>
    requestJson<{ profile: WeightProfile }>(`/api/weight-profiles/${id}`, { method: 'PUT', body: JSON.stringify(payload) }, token),

  // Venues & Resources
  listVenues: (token: string) => requestJson<{ venues: Partial<VenueConfig>[] }>('/api/venues', {}, token),
  listVenueResources: (token: string, venueId: string) => requestJson<{ resources: Resource[] }>(`/api/venues/${venueId}/resources`, {}, token),
  updateVenueResource: (token: string, venueId: string, resId: string, available: boolean) =>
    requestJson<{
      resource: Resource;
      dependentResourcesAffected: Array<{ id: string; name: string; type: string }>;
      recomputedProposalIds: string[];
    }>(`/api/venues/${venueId}/resources/${resId}`, { method: 'PUT', body: JSON.stringify({ available }) }, token),

  // Event Desk, Proposals, Forecasts & Actuals
  deskChat: (token: string, payload: { venueId: string; message: string; useLiveAi?: boolean }) =>
    requestJson<{
      openingDisclosure: string;
      reply: string;
      instantQuote?: { totalCents: number; bayCount: number; summary: string; taxStatus: string; holdId?: string };
      citations: Array<{ title: string; snippet: string }>;
      modelUsed: string;
      promptVersion: string;
    }>('/api/event-desk/chat', { method: 'POST', body: JSON.stringify(payload) }, token),
  listOpportunities: (token: string, venueId?: string) =>
    requestJson<{ opportunities: Opportunity[] }>(`/api/event-desk/opportunities${venueId ? `?venueId=${encodeURIComponent(venueId)}` : ''}`, {}, token),
  updateOpportunity: (token: string, id: string, patch: Partial<Opportunity>) =>
    requestJson<{ opportunity: Opportunity }>(`/api/event-desk/opportunities/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }, token),
  listProposals: (token: string, params?: { briefId?: string; venueId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.briefId) qs.set('briefId', params.briefId);
    if (params?.venueId) qs.set('venueId', params.venueId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<{ proposals: Proposal[] }>(`/api/event-desk/proposals${suffix}`, {}, token);
  },
  runForecast: (token: string, payload: { venueId: string; eventDate: string; daypart?: string; headcount?: number; packagePriceCents?: number }) =>
    requestJson<{ forecast: DemandForecast; quoteDecision: QuoteDecision }>('/api/forecasts', { method: 'POST', body: JSON.stringify(payload) }, token),
  getActuals: (token: string, venueId: string) => requestJson<{ actuals: Array<Record<string, unknown>> }>(`/api/venues/${venueId}/actuals`, {}, token),
  recordActuals: (token: string, venueId: string, payload: Record<string, number | string>) =>
    requestJson<{ recordedId: string; calibrationVersion: string; varianceCents: number; actualsHistory: Array<Record<string, unknown>> }>(
      `/api/venues/${venueId}/actuals`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),

  // Negotiation, Squeez Request, Holds, Acceptance
  sendCounter: (token: string, proposalId: string, payload: { asks: CounterAsk[]; note?: string; expectedVersion?: number }) =>
    requestJson<{ counter: Counter; proposal: Proposal; message: string }>(`/api/proposals/${proposalId}/counter`, { method: 'POST', body: JSON.stringify(payload) }, token),
  listNegotiations: (token: string, proposalId: string) =>
    requestJson<{ counters: Counter[] }>(`/api/proposals/${proposalId}/negotiations`, {}, token),
  acceptProposal: (token: string, proposalId: string) =>
    requestJson<{ order: EventOrder; dt8: { allowed: boolean; reasons: string[] }; paymentSchedule: PaymentItem[]; milestones: Milestone[]; contactReleased: boolean }>(
      `/api/proposals/${proposalId}/accept`,
      { method: 'POST' },
      token,
    ),
  squeezRequest: (
    token: string,
    payload: { briefId: string; venueId: string; holdDate: string; preferredDate: string; action?: 'place' | 'simulate_accept' | 'simulate_decline' },
  ) =>
    requestJson<{ status: string; message: string; availableHold?: Hold; preferredOfferHold?: Hold }>(
      '/api/squeez-request',
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),
  listHolds: (token: string, params?: { venueId?: string; briefId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.venueId) qs.set('venueId', params.venueId);
    if (params?.briefId) qs.set('briefId', params.briefId);
    return requestJson<{ holds: Hold[] }>(`/api/holds${qs.toString() ? `?${qs.toString()}` : ''}`, {}, token);
  },
  releaseHold: (token: string, id: string, reason?: string) =>
    requestJson<{ released: Hold; promoted?: Hold }>(`/api/holds/${id}/release`, { method: 'POST', body: JSON.stringify({ reason }) }, token),

  // Authority Grants, Approvals, Event Orders, Payments, Changes, Lifecycle
  listAuthorityGrants: (token: string, venueId?: string) =>
    requestJson<{ grants: AuthorityGrant[] }>(`/api/authority-grants${venueId ? `?venueId=${encodeURIComponent(venueId)}` : ''}`, {}, token),
  saveAuthorityGrant: (token: string, payload: Partial<AuthorityGrant> & { venueId: string }) =>
    requestJson<{ grant: AuthorityGrant }>('/api/authority-grants', { method: 'POST', body: JSON.stringify(payload) }, token),
  revokeAuthorityGrant: (token: string, id: string) =>
    requestJson<{ grant: AuthorityGrant; message: string }>(`/api/authority-grants/${id}/revoke`, { method: 'POST' }, token),

  listApprovals: (token: string) => requestJson<{ approvals: ApprovalItem[] }>('/api/approvals', {}, token),
  decideApproval: (token: string, id: string, decision: 'approve' | 'decline', note?: string) =>
    requestJson<{ approval: ApprovalItem; order?: EventOrder }>(`/api/approvals/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision, note }) }, token),

  listOrders: (token: string, params?: { briefId?: string; venueId?: string }) => {
    const qs = new URLSearchParams();
    if (params?.briefId) qs.set('briefId', params.briefId);
    if (params?.venueId) qs.set('venueId', params.venueId);
    return requestJson<{ orders: EventOrder[] }>(`/api/event-orders${qs.toString() ? `?${qs.toString()}` : ''}`, {}, token);
  },
  getOrderDetail: (token: string, id: string) =>
    requestJson<{ order: EventOrder; payments: PaymentItem[]; milestones: Milestone[]; changeOrders: ChangeOrder[] }>(`/api/event-orders/${id}`, {}, token),
  signOrder: (token: string, id: string, payload: { consentAccepted: boolean; cardVersionSeen: number }) =>
    requestJson<{ order: EventOrder; payments: PaymentItem[] }>(`/api/event-orders/${id}/sign`, { method: 'POST', body: JSON.stringify(payload) }, token),
  voidTestOrder: (token: string, id: string, payload?: { reason?: string; deltaCents?: number }) =>
    requestJson<{ order: EventOrder; payments: PaymentItem[] }>(`/api/event-orders/${id}/void-test`, { method: 'POST', body: JSON.stringify(payload ?? {}) }, token),
  checkoutPayment: (token: string, paymentId: string, payload: { simulateOutcome?: 'success' | 'fail_declined' | 'fail_insufficient'; idempotencyKey?: string }) =>
    requestJson<{ payment: PaymentItem; order: EventOrder; hold: Hold | null; simulatedNotice: string }>(
      `/api/payments/${paymentId}/checkout`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),
  getLoyalty: (token: string, org: string) =>
    requestJson<{ programName: string; pointsBalance: number; eligibleForDeposit: boolean; eligibleForBalance: boolean }>(
      `/api/loyalty/${encodeURIComponent(org)}`,
      {},
      token,
    ),
  redeemLoyalty: (token: string, paymentId: string, pointsRequested: number) =>
    requestJson<{ payment: PaymentItem; pointsRedeemed: number; remainingCashDueCents: number }>(
      '/api/loyalty/redeem',
      { method: 'POST', body: JSON.stringify({ paymentId, pointsRequested }) },
      token,
    ),
  createChangeOrder: (
    token: string,
    payload: { orderId: string; changeType: ChangeOrder['changeType']; newPrimaryCount?: number; newSecondaryCount?: number; description: string },
  ) => requestJson<{ changeOrder: ChangeOrder }>('/api/change-orders', { method: 'POST', body: JSON.stringify(payload) }, token),
  applyChangeOrder: (token: string, id: string) =>
    requestJson<{ changeOrder: ChangeOrder; order: EventOrder; eventSheetReissued: boolean }>(`/api/change-orders/${id}/apply`, { method: 'POST' }, token),
  lockFinalCount: (token: string, orderId: string, payload: { golfers: number; mealOnlyGuests?: number; roomsPickedUp?: number }) =>
    requestJson<{ order: EventOrder; attritionResult?: { roomsOwedPerNight: number; chargeCents: number }; updatedBalancePayment?: PaymentItem; eventSheetIssued: boolean }>(
      `/api/event-orders/${orderId}/final-count`,
      { method: 'POST', body: JSON.stringify(payload) },
      token,
    ),
  declareWeather: (token: string, orderId: string, payload: { timing: 'before_start' | 'after_start'; selectedOption: 'reschedule' | 'refund_golf' | 'none' }) =>
    requestJson<{ order: EventOrder; message: string; refundCents: number }>(`/api/event-orders/${orderId}/weather`, { method: 'POST', body: JSON.stringify(payload) }, token),
  cancelOrder: (token: string, orderId: string, canceledBy: 'organizer' | 'venue') =>
    requestJson<{ order: EventOrder; refundCents: number; keptCents: number; ruleApplied: string }>(
      `/api/event-orders/${orderId}/cancel`,
      { method: 'POST', body: JSON.stringify({ canceledBy }) },
      token,
    ),
  completeOrder: (token: string, orderId: string, incidentalsCents: number) =>
    requestJson<{ order: EventOrder; payments: PaymentItem[] }>(`/api/event-orders/${orderId}/complete`, { method: 'POST', body: JSON.stringify({ incidentalsCents }) }, token),
  getEventSheet: (token: string, orderId: string) =>
    requestJson<{
      eventSheet: {
        orderId: string;
        venueName: string;
        organization: string;
        eventDate: string;
        start: { type: string; time: string };
        format: string;
        counts: { golfers: number; mealOnlyGuests: number; lockedAt: string };
        foodAndBar: string[];
        itinerary: Proposal['itinerary'];
        weatherProcedure: string;
        checklistItems: string[];
        generatedAt: string;
      };
    }>(`/api/event-orders/${orderId}/event-sheet`, {}, token),
  remindMilestone: (token: string, id: string) =>
    requestJson<{ milestone: Milestone }>(`/api/milestones/${id}/remind`, { method: 'POST' }, token),

  // Knowledge, Dashboard, Switches, Outbox, Audit, QA, GDPR
  listKnowledgeDocs: (token: string, venueId?: string) =>
    requestJson<{ documents: KnowledgeDocument[] }>(`/api/knowledge/documents${venueId ? `?venueId=${encodeURIComponent(venueId)}` : ''}`, {}, token),
  uploadKnowledgeDoc: (
    token: string,
    payload: { venueId: string; title: string; docType?: 'policy' | 'package' | 'faq' | 'guide' | 'weather' | 'cancellation'; filename?: string; content: string },
  ) => requestJson<{ document: KnowledgeDocument }>('/api/knowledge/upload', { method: 'POST', body: JSON.stringify(payload) }, token),
  deleteKnowledgeDoc: (token: string, id: string) =>
    requestJson<{ ok: boolean }>(`/api/knowledge/documents/${id}`, { method: 'DELETE' }, token),
  searchKnowledge: (token: string, query: string, venueId?: string, topK = 4) =>
    requestJson<{ hits: Array<{ docId: string; title: string; venueId: string; snippet: string; score: number }> }>(
      '/api/knowledge/search',
      { method: 'POST', body: JSON.stringify({ query, venueId, topK }) },
      token,
    ),

  getVenueDashboard: (token: string, venueId?: string) =>
    requestJson<{
      kpis: { pipelineValueCents: number; confirmedRevenueCents: number; opportunityCount: number; activeHolds: number };
      opportunities: Opportunity[];
      conversionInsights: Array<{ id: string; title: string; evidenceCount: number; suggestedNextStep: string }>;
    }>(`/api/dashboard/venue${venueId ? `?venueId=${encodeURIComponent(venueId)}` : ''}`, {}, token),

  getSwitches: (token: string, venueId?: string) =>
    requestJson<{ effective: FeatureSwitches; rows: Array<Record<string, unknown>> }>(
      `/api/switches${venueId ? `?venueId=${encodeURIComponent(venueId)}` : ''}`,
      {},
      token,
    ),
  updateSwitches: (
    token: string,
    payload: { scope?: 'global' | 'parent' | 'venue'; scopeId?: string; negotiationEnabled?: boolean; signingEnabled?: boolean; paymentsEnabled?: boolean },
  ) => requestJson<{ switch: FeatureSwitches }>('/api/switches', { method: 'PUT', body: JSON.stringify(payload) }, token),

  getOutbox: (token: string) => requestJson<{ messages: OutboxMessage[] }>('/api/outbox', {}, token),
  getAudit: (token: string, objectId?: string) =>
    requestJson<{ events: AuditEvent[] }>(`/api/audit${objectId ? `?objectId=${encodeURIComponent(objectId)}` : ''}`, {}, token),
  runQaSuites: (token: string) =>
    requestJson<{
      report: {
        generatedAt: string;
        totalChecks: number;
        passedChecks: number;
        failedChecks: number;
        simulation500: {
          runs: number;
          overlapAgreements: number;
          agreementRatePct: number;
          cleanStopsPct: number;
          floorViolations: number;
          capViolations: number;
          privacyLeaks: number;
          injectionChanges: number;
        };
        checks: Array<{ id: string; suite: string; name: string; passed: boolean; detail: string }>;
      };
    }>('/api/qa/run-suites', { method: 'POST' }, token),
  gdprDeleteOrganizer: (token: string, tenantId: string) =>
    requestJson<{ ok: boolean; removedObjects: number; removedConversations: number; retainedLegalRecords: string[] }>(
      `/api/organizers/${encodeURIComponent(tenantId)}/gdpr`,
      { method: 'DELETE' },
      token,
    ),
};
