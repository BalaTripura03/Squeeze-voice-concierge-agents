export interface PackFieldDef {
  key: string;
  label: string;
  priority: 'P0' | 'P1';
  eventTypes: string[];
  questionPrompt: string;
  neverAskForEventTypes?: string[];
}

export interface PackItemCatalogEntry {
  key: string;
  label: string;
  component: 'golf' | 'food_and_beverage' | 'space' | 'lodging' | 'other';
  priceUnit: 'per_player' | 'per_person' | 'per_bay_hour' | 'per_room_night' | 'flat' | 'minimum_spend';
  taxableDefault: boolean;
  serviceChargeableDefault: boolean;
}

export interface PackSizeBand {
  min: number;
  max: number | null;
  path: 'not_an_event' | 'instant_package' | 'tee_time_block' | 'shotgun_or_block' | 'assisted_custom' | 'double_shotgun_or_decline';
  label: string;
}

export interface VenuePack {
  id: 'golf_course' | 'golf_entertainment' | 'private_dining';
  name: string;
  shipped: boolean;
  eventTypes: string[];
  inventoryUnits: string[];
  capacityMode: 'shotgun_or_tee_times' | 'bays_and_spaces' | 'rooms_and_covers';
  sizeBands: PackSizeBand[];
  itemCatalog: PackItemCatalogEntry[];
  fieldCatalog: PackFieldDef[];
  defaultWeatherPolicy: string;
  defaultDepositRules: Array<{ minDaysOut: number; depositPct: number; secondInstallmentPct?: number; secondInstallmentDaysOut?: number }>;
  defaultCancellationLadder: Array<{ label: string; minDaysOut: number; withinHoursOfSigning?: number; venueKeeps: 'none' | 'deposit' | '50_pct' | '100_pct' }>;
  milestoneTemplates: Record<string, Array<{ offsetDays: number; type: string; title: string; owner: 'concierge' | 'organizer' | 'desk'; isMoneyDeadline: boolean; actionSummary: string }>>;
  verticalTerms: string[];
}
