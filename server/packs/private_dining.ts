import type { VenuePack } from './types.ts';

// Dry-run pack only (TC-48): validates that adding a completely different venue vertical
// works with 0 changes to server/core/ (TC-47). Never shipped as a live venue.
export const PRIVATE_DINING_PACK: VenuePack = {
  id: 'private_dining',
  name: 'Private Dining Room Pack (Dry Run Only)',
  shipped: false,
  eventTypes: ['corporate_dinner', 'holiday_party', 'social_party'],
  inventoryUnits: ['dining_room', 'seating_window'],
  capacityMode: 'rooms_and_covers',
  sizeBands: [
    { min: 10, max: 24, path: 'instant_package', label: 'Semi-private dining table (10–24 covers)' },
    { min: 25, max: 80, path: 'assisted_custom', label: 'Full private dining buyout (25–80 covers)' },
  ],
  itemCatalog: [
    { key: 'prix_fixe_dinner', label: 'Three-Course Prix Fixe Menu', component: 'food_and_beverage', priceUnit: 'per_person', taxableDefault: true, serviceChargeableDefault: true },
    { key: 'room_minimum', label: 'Private Dining Room Minimum Spend', component: 'space', priceUnit: 'minimum_spend', taxableDefault: true, serviceChargeableDefault: true },
  ],
  fieldCatalog: [
    { key: 'eventType', label: 'Dining Occasion', priority: 'P0', eventTypes: ['*'], questionPrompt: 'What type of private dinner are you hosting?' },
    { key: 'dates', label: 'Preferred Evening', priority: 'P0', eventTypes: ['*'], questionPrompt: 'Which evening and seating time do you prefer?' },
    { key: 'golfers', label: 'Guest Covers', priority: 'P0', eventTypes: ['*'], questionPrompt: 'How many dining guests will attend?' },
    { key: 'mealsAndBar', label: 'Menu Tier', priority: 'P0', eventTypes: ['*'], questionPrompt: 'Which prix fixe menu tier and beverage pairing do you want?' },
    { key: 'budget', label: 'Target Budget per Cover', priority: 'P0', eventTypes: ['*'], questionPrompt: 'What is your target budget per guest?' },
  ],
  defaultWeatherPolicy: 'Indoor dining room; weather does not affect seating unless municipal emergency closure.',
  defaultDepositRules: [
    { minDaysOut: 30, depositPct: 25 },
    { minDaysOut: 0, depositPct: 50 },
  ],
  defaultCancellationLadder: [
    { label: '14+ days before seating', minDaysOut: 14, venueKeeps: 'deposit' },
    { label: 'Under 14 days before seating', minDaysOut: 0, venueKeeps: '50_pct' },
  ],
  milestoneTemplates: {
    corporate_dinner: [
      { offsetDays: -7, type: 'final_count_lock', title: 'Lock final cover count & dietary cards', owner: 'desk', isMoneyDeadline: true, actionSummary: 'Lock final dining covers.' },
    ],
  },
  verticalTerms: ['covers', 'prix_fixe', 'seating_window', 'sommelier', 'corkage'],
};
