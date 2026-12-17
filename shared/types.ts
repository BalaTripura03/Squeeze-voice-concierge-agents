// Shared Typed Contract (SC-01 through SC-17)
// All monetary values stored in integer cents where exact precision is required.
// Timestamps are UTC ISO 8601 strings.

export type ActorRole =
  | 'organizer'
  | 'organizer_approver'
  | 'venue_sales'
  | 'venue_gm'
  | 'venue_coordinator'
  | 'venue_finance'
  | 'squeez_ops'
  | 'squeez_risk'
  | 'parent_operator'
  | 'admin';

export type DoorType =
  | 'squeez_concierge'
  | 'white_label'
  | 'perfect_access'
  | 'local_luxury'
  | 'venue_site'
  | 'staff_qr';

export type EventState =
  | 'draft'
  | 'ready'
  | 'requested'
  | 'proposed'
  | 'negotiating'
  | 'with_team'
  | 'accepted'
  | 'signed'
  | 'confirmed'
  | 'final'
  | 'completed'
  | 'lost'
  | 'canceled';

export type FieldSource = 'organizer_said' | 'profile' | 'earlier_event' | 'suggested';
export type FieldStatus = 'confirmed' | 'unconfirmed';
export type TermStatus = 'confirmed' | 'published' | 'estimated' | 'not_stated';
export type AvailabilityStatus =
  | 'unknown'
  | 'published'
  | 'quoted'
  | 'held'
  | 'confirmed'
  | 'booked'
  | 'expired'
  | 'released'
  | 'forecast_available'
  | 'forecast_constrained';

export type ScanLabel = 'fits' | 'fits_with_conditions' | 'fits_with_unknowns' | 'excluded';
export type NetworkStatus = 'desk' | 'profile_only' | 'none';
export type ComponentType = 'golf' | 'food_and_beverage' | 'space' | 'lodging' | 'other';
export type CharityStatus = 'not_claimed' | 'claimed' | 'verified' | 'mismatch' | 'not_found';

export interface TrackedField<T> {
  value: T;
  source: FieldSource;
  status: FieldStatus;
  shareable: boolean;
  supportingSpan?: string;
  updatedAt: string;
}

export interface AttendeeGroups {
  golfersMin: number;
  golfersMax: number;
  mealOnlyGuests: number;
  receptionGuests: number;
  hotelGuestsByNight: Record<string, number>;
  spectators: number;
  guestAgeRange?: string; // Youth events only: age range only, never child PII
}

// SC-01 Brief
export interface Brief {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  door: DoorType;
  lockedVenueId?: string;
  state: EventState;
  nextStep: string;
  nextStepOwner: 'organizer' | 'concierge' | 'desk' | 'approver' | 'ops';
  eventType: TrackedField<string>;
  eventName: TrackedField<string>;
  purpose: TrackedField<string>;
  beneficiary?: TrackedField<string>;
  dates: TrackedField<{
    exactDate?: string;
    windowStart?: string;
    windowEnd?: string;
    preferWeekdays: string[];
    acceptWeekdays: string[];
    isOvernight?: boolean;
    nights?: number;
  }>;
  daypart: TrackedField<'morning' | 'afternoon' | 'evening' | 'all_day' | 'flexible'>;
  searchCenter: TrackedField<{ label: string; lat: number; lng: number }>;
  radiusMiles: TrackedField<number>;
  attendees: TrackedField<AttendeeGroups>;
  format: TrackedField<string>;
  startType: TrackedField<'shotgun' | 'tee_times' | 'bays' | 'either'>;
  skillMix?: TrackedField<string>;
  cartsWanted: TrackedField<boolean>;
  mealsAndBar: TrackedField<string[]>;
  dietaryCounts?: TrackedField<Record<string, number>>;
  spacesWanted: TrackedField<string[]>;
  avWanted?: TrackedField<string[]>;
  scoringWanted: TrackedField<boolean>;
  contestsWanted?: TrackedField<string[]>;
  signageCount?: TrackedField<number>;
  accessibilityNeeds?: TrackedField<string[]>;
  alcoholAllowed?: TrackedField<boolean>;
  weatherTolerance?: TrackedField<'indoor_required' | 'covered_preferred' | 'reschedule_ok' | 'flexible'>;
  lodging?: TrackedField<{
    arrivalDate: string;
    departureDate: string;
    roomsByNight: number;
    occupancy: number;
    budgetPerNightCents?: number;
  }>;
  mustHaves: TrackedField<string[]>;
  niceToHaves: TrackedField<string[]>;
  dealBreakers: TrackedField<string[]>;
  // Private fields (shareable: false) - NEVER sent in SC-02 Request
  budgetTargetPerPlayerCents: TrackedField<number>;
  budgetCeilingPerPlayerCents: TrackedField<number>;
  privateNotes: TrackedField<string>;
  paymentMethodPreference: TrackedField<'card' | 'points' | 'hybrid' | 'invoice'>;
  approver?: TrackedField<{ name: string; email: string; thresholdCents: number }>;
  charity?: {
    legalName?: string;
    ein?: string;
    status: CharityStatus;
    determinationLetterUploaded?: boolean;
    reviewedBy?: string;
  };
  organizerAge18Plus?: TrackedField<boolean>;
  organizerContact: {
    organization: string;
    firstName: string;
    email?: string;
    phone?: string;
    verified: boolean;
    smsOptIn: boolean;
  };
  weightProfileId?: string;
  conversationId?: string;
}

// SC-02 Request (Privacy-filtered: NEVER contains ceiling, private notes, or email/phone before acceptance)
export interface VenueRequest {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  briefId: string;
  venueId: string;
  door: DoorType;
  idempotencyKey: string;
  replyByAt: string;
  organization: string;
  organizerFirstName: string;
  verified: boolean;
  // Released ONLY after proposal acceptance (EC-47)
  releasedContact?: {
    email: string;
    phone?: string;
    releasedAt: string;
  };
  shareableSnapshot: {
    eventType: string;
    eventName: string;
    dates: Brief['dates']['value'];
    daypart: string;
    attendees: AttendeeGroups;
    format: string;
    startType: string;
    cartsWanted: boolean;
    mealsAndBar: string[];
    spacesWanted: string[];
    scoringWanted: boolean;
    signageCount?: number;
    accessibilityNeeds?: string[];
    lodging?: NonNullable<Brief['lodging']>['value'];
    mustHaves: string[];
    dealBreakers: string[];
    charityVerified: boolean;
    budgetTargetPerPlayerCents: number; // Target can guide options; ceiling NEVER included
  };
}

export interface ProposalLineItem {
  id: string;
  component: ComponentType;
  itemKey: string;
  label: string;
  unit: 'per_player' | 'per_person' | 'per_bay_hour' | 'per_room_night' | 'flat' | 'minimum_spend';
  quantity: number;
  unitPriceCents: number;
  subtotalCents: number;
  inPackage: boolean;
  taxable: boolean;
  taxRatePct: number;
  serviceChargeable: boolean;
  serviceChargeBasisCents?: number; // e.g., $30 food portion of $92 package
}

export interface TermValue<T> {
  value: T;
  status: TermStatus;
  source: string;
  readAt?: string;
  stale?: boolean;
}

export interface ItineraryStep {
  order: number;
  resourceId: string;
  resourceName: string;
  resourceType: Resource['type'];
  startTime: string;
  endTime: string;
  attendeeGroup: 'golfers' | 'meal_only' | 'reception' | 'hotel_guests' | 'spectators';
  count: number;
  dependsOnResourceId?: string;
}

// SC-03 Proposal
export interface Proposal {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  requestId: string;
  briefId: string;
  venueId: string;
  venueName: string;
  status: 'issued' | 'countered' | 'accepted' | 'expired' | 'declined' | 'superseded' | 'forecast_quoted';
  variantType: 'core' | 'overnight' | 'elevated';
  validUntil: string;
  effectivePricingDate: string;
  holdId?: string;
  availabilityStatus: AvailabilityStatus;
  date: string;
  daypart: string;
  start: { type: string; time: string };
  format: string;
  headcountRange: { min: number; max: number; expected: number };
  itinerary: ItineraryStep[];
  lineItems: ProposalLineItem[];
  subtotalCents: number;
  serviceCharge: { name: string; pct: number; amountCents: number };
  taxEstimateCents: number;
  allInTotalCents: number;
  perPlayerAllInCents: number;
  minAttendanceAllInCents: number;
  maxAttendanceAllInCents: number;
  inclusions: string[];
  exclusions: string[];
  notStated: string[];
  addOnSuggestion?: {
    itemKey: string;
    label: string;
    addedCostCents: number;
    reason: string;
  };
  terms: {
    depositSchedule: TermValue<string>;
    cancellationLadder: TermValue<string>;
    headcountRules: TermValue<string>;
    finalCountDeadlineDays: TermValue<number>;
    weatherPolicy: TermValue<string>;
    insuranceRequired: TermValue<boolean>;
    outsideFoodAllowed: TermValue<boolean>;
    roomBlock?: {
      ratePerNightCents: number;
      nights: number;
      roomsPerNight: number;
      minimumRooms: number;
      cutoffDaysBefore: number;
      attritionPct: number;
      resortFeePerNightCents: number;
      lodgingTaxPct: number;
      roomsOwedSample?: number;
    };
  };
  source: 'event_desk' | 'parsed_reply' | 'published_package';
  evidence: Array<{ label: string; source: string; readAt: string; excerpt: string }>;
  sourceConflicts: Array<{ field: string; publicValue: string; publicSource: string; deskValue: string; deskSource: string; flaggedAt: string }>;
  rulesApplied: string[];
  quoteDecisionId?: string;
  alternatives?: Array<{
    date: string;
    daypart: string;
    perPlayerAllInCents: number;
    allInTotalCents: number;
    incentive?: string;
    reason: string;
  }>;
  flaggedTermChanges?: string[];
}

// SC-04 Counter
export interface CounterAsk {
  type: 'date' | 'daypart' | 'start' | 'format' | 'inclusion' | 'tier' | 'deposit_timing' | 'price_per_unit' | 'custom_clause';
  requestedValue: string;
  gapCited?: string;
}

export interface Counter {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  proposalId: string;
  fromParty: 'organizer' | 'operator';
  round: number;
  asks: CounterAsk[];
  note: string; // Treated as untrusted data; never changes terms directly
  ruleApplied?: string;
  outcome: 'pending' | 'accepted' | 'countered' | 'declined' | 'escalated' | 'blocked_outside_grant' | 'injection_blocked';
  requiresHumanApproval: boolean;
  approvalReasonCode?: string;
}

// SC-05 Hold
export interface Hold {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  venueId: string;
  proposalId: string;
  briefId: string;
  inventoryRefs: string[];
  date: string;
  daypart: string;
  optionNumber: 1 | 2;
  placedAt: string;
  expiresAt: string;
  extensionsUsed: number;
  state: 'active' | 'extended' | 'released' | 'converted' | 'expired';
  protectedByPaymentRetry: boolean;
  isForecastHold: boolean;
  reason: string;
  idempotencyKey: string;
}

// SC-06 Event Order
export interface OrderSignature {
  party: 'operator' | 'organizer';
  signerType: 'person' | 'agent';
  signerName: string;
  authorityGrantId?: string;
  signedAt: string;
  device: string;
  method: 'click_to_sign' | 'electronic_agent';
  orderVersion: number;
  cardVersionSeen: number;
  simulatedNotice: string; // Always explicitly marks POC simulation
}

export interface EventOrder {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  briefId: string;
  proposalId: string;
  venueId: string;
  venueName: string;
  organizationName: string;
  status: 'draft' | 'signed' | 'confirmed' | 'final' | 'completed' | 'canceled';
  approvalCardVersion: number;
  approvalVoided: boolean;
  approvalVoidReason?: string;
  proposalSnapshot: Proposal;
  acceptedTerms: Proposal['terms'];
  lockedHeadcount?: { golfers: number; mealOnlyGuests: number; roomsPickedUp?: number; lockedAt: string };
  signatures: OrderSignature[];
  documentHash: string;
  merchantOfRecord: 'squeez' | 'operator';
  weatherDeclared?: { declaredAt: string; type: 'before_start' | 'after_start'; selectedOption: 'reschedule' | 'refund_golf' | 'none' };
  canceledAt?: string;
  cancellationRefundCents?: number;
  cancellationFeeKeptCents?: number;
  settlement?: {
    grossCapturedCents: number;
    refundedCents: number;
    incidentalsCents: number;
    squeezFeePct: number;
    squeezFeeCents: number;
    operatorPayoutCents: number;
    settledAt: string;
  };
}

// SC-07 Payment Schedule and Payments
export interface PaymentItem {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  orderId: string;
  label: string;
  kind: 'deposit' | 'scheduled_installment' | 'balance' | 'incidental' | 'attrition';
  amountRule: string;
  amountCents: number;
  dueRule: string;
  dueAt: string;
  noticeSentAt?: string;
  chargeMethod: 'hosted_page' | 'stored_credential_consent' | 'loyalty_hybrid';
  consentCapturedAt?: string;
  consentRuleText?: string;
  merchantOfRecord: 'squeez' | 'operator';
  state: 'created' | 'pending' | 'authorized' | 'captured' | 'failed' | 'retrying' | 'partially_refunded' | 'refunded' | 'disputed' | 'settled';
  retryCount: number;
  failureReason?: string;
  processorRef?: string;
  pointsApplied?: number;
  idempotencyKey: string;
  refunds: Array<{ id: string; amountCents: number; reason: string; ruleApplied: string; refundedAt: string }>;
}

// SC-08 Change Order
export interface ChangeOrder {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  orderId: string;
  changeType: 'headcount' | 'menu' | 'start_time' | 'add_on' | 'date' | 'resource' | 'lodging';
  description: string;
  beforeSummary: string;
  afterSummary: string;
  beforeTotalCents: number;
  afterTotalCents: number;
  priceDifferenceCents: number;
  ruleApplied: string;
  status: 'requested' | 'priced' | 'approved' | 'applied' | 'declined';
  requiresHumanApproval: boolean;
  approvedByOrganizerAt?: string;
  approvedByOperatorAt?: string;
}

// SC-09 Authority Grant
export interface AuthorityGrant {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  partyRole: 'operator' | 'organizer';
  grantedBy: string;
  venueIds: string[];
  eventTypes: string[];
  excludedDates: string[];
  excludedDayparts: string[];
  perEventCapCents: number | null; // null => no default cap, must be set before autonomous signing
  openTotalCapCents: number;
  concessionBudgetPct: number;
  floorsPerPackageCents: Record<string, number>;
  namedApprovers: string[];
  responseWindowHours: number;
  validFrom: string;
  validTo?: string;
  revokedAt?: string | null;
  signature: string;
}

// SC-10 Milestone
export interface Milestone {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  orderId: string;
  type: string;
  title: string;
  dueAt: string;
  owner: 'concierge' | 'organizer' | 'desk';
  state: 'pending' | 'reminded' | 'completed' | 'overdue' | 'skipped';
  remindersSent: number;
  isMoneyDeadline: boolean;
  actionSummary: string;
}

// SC-11 Audit Event
export interface AuditEvent {
  id: string;
  tenantId: string;
  timestamp: string;
  objectType: string;
  objectId: string;
  action: string;
  actor: string;
  beforeJson: string | null;
  afterJson: string | null;
  ruleId: string;
  promptVersion?: string;
}

// SC-12 Market Scan
export interface MarketScanVenueEntry {
  venueId: string;
  venueName: string;
  venueType: string;
  packId: string;
  networkStatus: NetworkStatus;
  distanceMiles: number;
  distanceBasis: 'road' | 'estimated';
  label: ScanLabel;
  reason: string;
  conditions: string[];
  unknowns: string[];
  estimatedAllInPerPlayerCents: number | null;
  estimatedStatus: TermStatus;
  score: number;
  scoreBreakdown: Record<string, number>;
  evidence: Array<{ source: string; readAt: string; excerpt: string }>;
  imageUrl?: string;
}

export interface MarketScan {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  briefId: string;
  searchCenter: string;
  radiusMiles: number;
  distanceBasis: 'road' | 'estimated';
  weightProfileId: string;
  weightProfileVersion: number;
  venues: MarketScanVenueEntry[];
  missingVenueTypes: string[];
  offerWiderRadiusMiles?: number;
  lanes: Array<{
    lane: 'best_overall_fit' | 'best_value' | 'least_back_and_forth' | 'elevated_version';
    venueId: string;
    venueName: string;
    tradeOff: string;
    priceDeltaCents?: number;
  }>;
  sensitivityBoundary?: {
    isRobust: boolean;
    closeVenues: [string, string] | null;
    flippingCriterion?: string;
    tradeOffQuestion?: string;
  };
}

// SC-13 Opportunity
export interface Opportunity {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  requestId: string;
  briefId: string;
  venueId: string;
  venueName: string;
  organization: string;
  eventName: string;
  eventDate: string;
  stage: 'new' | 'incomplete' | 'qualified' | 'proposed' | 'negotiating' | 'with_team' | 'won' | 'lost';
  completenessPct: number;
  estimatedValueCents: number;
  owner: string;
  nextStep: string;
  dueAt: string;
  lossReason?: string;
  openQuestions?: string[];
  addOnsRequested?: string[];
  priceObjection?: boolean;
}

// SC-14 Resource
export interface Resource {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  venueId: string;
  type: 'course' | 'tee_time_block' | 'bay' | 'room_type' | 'function_space' | 'meal' | 'av' | 'transport' | 'activity';
  name: string;
  capacityByLayout: Record<string, number>;
  schedule: string;
  priceCents: number;
  priceUnit: string;
  terms: string;
  dependsOnResourceId?: string;
  available: boolean;
  evidence: string;
}

// SC-15 Weight Profile
export interface WeightCriterion {
  key: string;
  label: string;
  weight: number; // Normalized to sum 100 across active soft criteria
  hardOrSoft: 'hard' | 'soft';
  target?: string | number;
  threshold?: string | number;
  direction: 'higher_better' | 'lower_better' | 'target';
  visibility: 'private' | 'shared_summary';
  reasonSource?: string;
  supportingSpan?: string;
}

export interface WeightProfile {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  party: 'organizer' | 'operator';
  scope: 'organizer' | 'organization' | 'event' | 'operator' | 'venue' | 'event_type' | 'date_class' | 'daypart';
  scopeId: string;
  name: string;
  parentProfileId?: string;
  criteria: WeightCriterion[];
  confirmedBy?: string;
  confirmedAt?: string;
  activeFrom: string;
}

// SC-16 Demand Forecast
export interface DemandForecast {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  venueId: string;
  eventDate: string;
  daypart: string;
  teeSheetHorizonStatus: 'within_horizon' | 'beyond_horizon';
  generatedAt: string;
  expiresAt: string;
  comparableDates: string[];
  excludedDates: Array<{ date: string; reason: string }>;
  bookingCurveVersion: string;
  calibrationVersion: string;
  lowRounds: number;
  baseRounds: number;
  highRounds: number;
  realizedGreenFeeCents: number;
  ancillaryRegularDayCents: {
    cartAndRangeCents: number;
    fbAndBevCartCents: number;
    retailAndOtherCents: number;
  };
  regularVariableCostsCents: number;
  displacedRegularDayContributionCents: number;
  confidence: 'high' | 'medium' | 'low';
  assumptions: string[];
  overrides?: Array<{ field: string; value: number; actor: string; reason: string; at: string }>;
}

// SC-17 Quote Decision
export interface QuoteDecision {
  id: string;
  version: number;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  actor: string;
  requestId: string;
  venueId: string;
  scenarioName: string;
  organizerProfileId?: string;
  organizerProfileVersion?: number;
  operatorProfileId: string;
  operatorProfileVersion: number;
  forecastId: string;
  eventRevenueCents: number;
  eventAncillaryCents: number;
  eventIncrementalCostsCents: number;
  eventContributionCents: number;
  displacedRegularDayContributionCents: number;
  opportunityCostGapCents: number;
  marginOfSafetyPct: number;
  weightedUtilityOperator: number;
  weightedUtilityOrganizer?: number;
  ruleOutcomes: Array<{ ruleId: string; passed: boolean; detail: string }>;
  recommendation:
    | 'accept'
    | 'conditional_accept'
    | 'counter'
    | 'alternate_date'
    | 'alternate_daypart'
    | 'change_format'
    | 'add_minimum'
    | 'add_ancillary'
    | 'escalate'
    | 'decline';
  reasonCodes: string[];
  topDrivers: string[];
  humanApprovalRequired: boolean;
  approvalReasonCode?: string;
  scenarioComparisons?: Array<{
    structure: string;
    date: string;
    daypart: string;
    eventContributionCents: number;
    displacedContributionCents: number;
    gapCents: number;
    marginOfSafetyPct: number;
    organizerPerPlayerCents: number;
    mutualUtilityScore: number;
    tradeOffNote: string;
  }>;
}

export interface VenueConfig {
  id: string;
  parentBusinessId?: string;
  name: string;
  venueType: string;
  packId: 'golf_course' | 'golf_entertainment' | 'private_dining';
  networkStatus: NetworkStatus;
  roadMilesFromCenter: number;
  straightLineMilesFromCenter: number;
  lat: number;
  lng: number;
  timezone: string;
  imageUrl?: string;
  teeSheetHorizonDays: number;
  merchantOfRecord: 'squeez' | 'operator';
  squeezFeePct: number;
  capacityMax: number;
  shotgunFormula?: { holes: number; groupsPerHole: number; playersPerGroup: number };
  bayFormula?: { bays: number; playersPerBay: number; peoplePerBay: number };
  formatsOffered: string[];
  daypartsAllowed: string[];
  privateClubRule?: {
    requiresMemberSponsor: boolean;
    requiresClubApproval: boolean;
    outsideDaysAllowed: string[];
    namedContact: string;
  };
  packages: Array<{
    key: string;
    name: string;
    minHeadcount: number;
    maxHeadcount: number;
    priceCents: number;
    priceUnit: 'per_player' | 'per_person' | 'per_bay_hour';
    foodPortionCents: number;
    inclusions: string[];
    exclusions: string[];
    effectiveFrom: string;
    effectiveTo?: string;
    isSelfServiceInstant?: boolean;
  }>;
  mealOnlyGuestPriceCents: number;
  serviceChargeName: string;
  serviceChargePct: number;
  taxPct: number | null; // null => not_stated (e.g., Driftwood Range fixture!)
  taxExemptEligible: boolean;
  concessionLadder: Array<{
    step: number;
    type: 'quieter_day' | 'low_cost_inclusion' | 'fb_upgrade' | 'deposit_timing' | 'unit_price';
    label: string;
    costToVenueCents: number;
    enabled: boolean;
  }>;
  terms: {
    depositSchedule: string;
    depositMinPct: number;
    cancellationLadder: string;
    finalCountDeadlineDays: number;
    kitchenIncreaseLimitPct: number;
    weatherPolicy: string;
    outsideFoodAllowed: boolean;
    insuranceRequired: boolean;
    publishedReadAt: string;
  };
  roomBlockTerms?: {
    ratePerNightCents: number;
    minRooms: number;
    cutoffDays: number;
    attritionPct: number;
    resortFeeCents: number;
    lodgingTaxPct: number;
  };
  publicPageConflicts: Array<{
    field: string;
    publicValue: string;
    publicSource: string;
    deskValue: string;
    deskSource: string;
  }>;
  publishedUrls: string[];
  inquiryFormFields: string[];
  responseRecordScore: number; // 0-100
  avgResponseMinutes: number;
  priceCalendarMultipliers: Record<string, number>; // e.g., mon/tue/wed/thu/fri/sat/sun
  blackoutDates: string[];
}

export interface FeatureSwitches {
  scope: 'global' | 'parent' | 'venue';
  scopeId: string;
  negotiationEnabled: boolean;
  signingEnabled: boolean;
  paymentsEnabled: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface ApprovalItem {
  id: string;
  tenantId: string;
  createdAt: string;
  updatedAt: string;
  party: 'operator' | 'organizer' | 'squeez_ops';
  venueId?: string;
  requestId?: string;
  proposalId?: string;
  orderId?: string;
  reasonCode: string;
  ruleStoppedAutonomy: string;
  deskRecommendation: string;
  summary: string;
  estimatedValueCents: number;
  completenessPct: number;
  status: 'pending' | 'approved' | 'edited' | 'declined' | 'expired';
  dueAt: string;
  decidedBy?: string;
  decidedAt?: string;
  note?: string;
}

export interface OutboxMessage {
  id: string;
  channel: 'email' | 'sms';
  recipient: string;
  recipientVerified: boolean;
  subject?: string;
  body: string;
  category: string;
  status: 'queued' | 'delivered_simulated' | 'blocked_unverified' | 'blocked_opted_out';
  createdAt: string;
}

export interface KnowledgeDocument {
  id: string;
  venueId: string;
  title: string;
  docType: 'policy' | 'package' | 'faq' | 'guide' | 'weather' | 'cancellation';
  filename: string;
  content: string;
  chunkCount: number;
  uploadedAt: string;
  uploadedBy: string;
}

export interface DemoUser {
  id: string;
  email: string;
  name: string;
  firstName: string;
  role: ActorRole;
  organization: string;
  tenantId: string;
  venueId?: string;
  verified: boolean;
  smsOptIn: boolean;
}
