import type { VenuePack } from './types.ts';

export const GOLF_ENTERTAINMENT_PACK: VenuePack = {
  id: 'golf_entertainment',
  name: 'Golf Entertainment & Bays Pack',
  shipped: true,
  eventTypes: [
    'youth_party',
    'social_party',
    'birthday_party',
    'corporate_outing',
    'team_building',
    'holiday_party',
    'league_series',
  ],
  inventoryUnits: ['bay', 'event_space', 'buyout'],
  capacityMode: 'bays_and_spaces',
  sizeBands: [
    { min: 1, max: 6, path: 'not_an_event', label: 'Standard bay reservation (1–6 guests)' },
    { min: 7, max: 24, path: 'instant_package', label: 'Instant Desk package (7–24 guests)' },
    { min: 25, max: null, path: 'assisted_custom', label: 'Assisted sales team proposal (25+ guests)' },
  ],
  itemCatalog: [
    { key: 'bay_rental', label: 'Hitting Bay Play (Per Bay / Hour)', component: 'golf', priceUnit: 'per_bay_hour', taxableDefault: true, serviceChargeableDefault: false },
    { key: 'youth_platter', label: 'Youth Party Platter Package', component: 'food_and_beverage', priceUnit: 'per_person', taxableDefault: true, serviceChargeableDefault: true },
    { key: 'social_fb', label: 'Appetizer & Beverage Package', component: 'food_and_beverage', priceUnit: 'per_person', taxableDefault: true, serviceChargeableDefault: true },
    { key: 'terrace_space', label: 'Private Terrace / Lounge Space', component: 'space', priceUnit: 'flat', taxableDefault: true, serviceChargeableDefault: false },
    { key: 'bay_coach', label: 'Golf Pro / Bay Coach', component: 'other', priceUnit: 'flat', taxableDefault: false, serviceChargeableDefault: false },
  ],
  fieldCatalog: [
    { key: 'organizerAge18Plus', label: 'Adult Organizer (18+)', priority: 'P0', eventTypes: ['youth_party'], questionPrompt: 'Are you 18 or over? Only an adult parent or guardian can book a youth event.' },
    { key: 'guestAgeRange', label: 'Guest Age Range', priority: 'P0', eventTypes: ['youth_party'], questionPrompt: 'What is the age range of the youth guests? (Please do not share children’s names or contact info.)' },
    { key: 'eventType', label: 'Event Type', priority: 'P0', eventTypes: ['*'], questionPrompt: 'What occasion are you celebrating?' },
    { key: 'dates', label: 'Date & Time Window', priority: 'P0', eventTypes: ['*'], questionPrompt: 'What date and afternoon/evening time works best?' },
    { key: 'golfers', label: 'Guest Headcount', priority: 'P0', eventTypes: ['*'], questionPrompt: 'How many guests are attending?' },
    { key: 'mealsAndBar', label: 'Food & Platters', priority: 'P0', eventTypes: ['*'], questionPrompt: 'Would you like party platters or dining packages included?' },
    { key: 'alcoholAllowed', label: 'Alcohol Selection', priority: 'P1', eventTypes: ['social_party', 'corporate_outing', 'holiday_party'], neverAskForEventTypes: ['youth_party'], questionPrompt: 'Would you like hosted drink packages?' },
    { key: 'budget', label: 'Target & Private Ceiling', priority: 'P0', eventTypes: ['*'], questionPrompt: 'What is your target budget?' },
  ],
  defaultWeatherPolicy: 'Covered bays play in rain. Only a venue closure triggers reschedule or refund.',
  defaultDepositRules: [
    { minDaysOut: 30, depositPct: 50 },
    { minDaysOut: 0, depositPct: 100 },
  ],
  defaultCancellationLadder: [
    { label: 'Within 72 hours of signing (event 30+ days away)', minDaysOut: 30, withinHoursOfSigning: 72, venueKeeps: 'none' },
    { label: '30 or more days before event', minDaysOut: 30, venueKeeps: 'deposit' },
    { label: 'Under 30 days before event', minDaysOut: 0, venueKeeps: '100_pct' },
  ],
  milestoneTemplates: {
    youth_party: [
      { offsetDays: 0, type: 'at_signing', title: 'Booking confirmed & event sheet ready', owner: 'desk', isMoneyDeadline: true, actionSummary: 'Confirm bays, clubs, platters, and host arrival details (no child PII stored).' },
      { offsetDays: -3, type: 'final_week_confirm', title: 'Confirm headcount & platter dietary needs', owner: 'concierge', isMoneyDeadline: false, actionSummary: 'Verify guest count and allergy notes.' },
      { offsetDays: 0, type: 'event_day_checkin', title: 'Bay check-in (first names entered on bay screen only)', owner: 'concierge', isMoneyDeadline: false, actionSummary: 'Host types first names directly at the bay screen on arrival.' },
      { offsetDays: 2, type: 'incidentals_thankyou', title: 'Final receipt & thank-you note draft', owner: 'desk', isMoneyDeadline: false, actionSummary: 'Close event and deliver reconciled receipt.' },
    ],
  },
  verticalTerms: ['hitting_bays', 'players_per_bay', 'people_per_bay', 'bay_per_hour', 'covered_bays'],
};
