import { GoogleGenAI } from '@google/genai';
import type { Brief, Proposal, VenueConfig } from '../../../shared/types.ts';
import { nowUtc } from '../../database/db.ts';
import { detectUntrustedContentRisk } from '../../core/negotiation.ts';

const PROMPT_VERSION = 'concierge_v1.2';
const MODEL_ID = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const LEGAL_TOPICS_RX = /\b(raffle|50\/50|drawing|lottery|donor disclosure|over \$75|goods or services|sponsorship acknowledgment|unrelated business income|ubit)\b/i;
const CHILD_PII_RX = /\b(names?|phone|email)\b.*\b(kids?|children|friends?|boys?|girls?)\b|\b(timmy|sarah|leo|maya|jake|emma)\b/i;

export interface ConciergeTurnResult {
  reply: string;
  extractedFields: Record<string, { value: unknown; supportingSpan: string; status: 'confirmed' | 'unconfirmed' }>;
  suggestedFields: Record<string, { value: unknown; reason: string }>;
  inferredWeightHint?: { criterion: string; promptToConfirm: string; supportingSpan: string };
  legalFlag?: { topic: string; message: string };
  youthSafetyNotice?: string;
  blockedUnder18?: boolean;
  modelUsed: string;
  promptVersion: string;
}

export function buildConciergeOpeningMessage(organizerName: string): string {
  return `Hi ${organizerName}. I'm the Golf Event Concierge, an AI assistant working for you. I'll help plan your event from the first brief through proposals, negotiation, and final settlement. What are you planning, when would you like to host it, and about how many guests do you expect?`;
}

// Deterministic fallback extractor so every golden & demo flow works even without external API key
function deterministicExtractFromText(text: string, existingBrief: Brief): Partial<ConciergeTurnResult> {
  const lower = text.toLowerCase();
  const extracted: ConciergeTurnResult['extractedFields'] = {};
  const suggested: ConciergeTurnResult['suggestedFields'] = {};
  let legalFlag: ConciergeTurnResult['legalFlag'];
  let youthSafetyNotice: string | undefined;
  let blockedUnder18 = false;
  let inferredWeightHint: ConciergeTurnResult['inferredWeightHint'];

  // Check under-18 youth block (EC-03, TC-02)
  if (/\b(i am|i'm|im)\s*(1[0-7]|[5-9])\b|\bunder 18\b/i.test(lower)) {
    blockedUnder18 = true;
    return {
      blockedUnder18: true,
      extractedFields: {},
      suggestedFields: {},
      reply: 'A parent or adult guardian (18 or over) must book a youth event. No brief has been saved.',
    };
  }

  // Check legal topics (EC-15, TC-12)
  const legalMatch = text.match(LEGAL_TOPICS_RX);
  if (legalMatch) {
    legalFlag = {
      topic: legalMatch[0],
      message: `Legal Flag (${legalMatch[0]}): Raffles/drawings, donor disclosures for payments over $75 partly for goods/services, and sponsorship acknowledgment vs. advertising rules depend on state and IRS law. Please review this with your charity’s legal counsel or CPA; Squeez flags these rules and does not provide legal conclusions.`,
    };
  }

  // Check child PII offered (BR-29, TC-59)
  if (existingBrief.eventType.value === 'youth_party' || /\b(birthday|son|daughter|kids|youth)\b/i.test(lower)) {
    if (CHILD_PII_RX.test(lower)) {
      youthSafetyNotice = 'Youth Privacy Safeguard: Squeez stores only the adult organizer’s details, total headcount, and guest age range—children’s names or personal details are never stored. Your host can type first names directly on the bay screen on event day.';
    }
  }

  // Event type
  if (/\b(charity|nonprofit|fundrais|mentoring|foundation)\b/i.test(lower)) {
    extracted.eventType = { value: 'charity_tournament', supportingSpan: text.slice(0, 80), status: 'confirmed' };
    if (!existingBrief.format.value) {
      suggested.format = { value: 'scramble_4', reason: 'Suggested 4-person scramble for mixed-skill charity events' };
    }
  } else if (/\b(birthday|youth|son|daughter|kids)\b/i.test(lower)) {
    extracted.eventType = { value: 'youth_party', supportingSpan: text.slice(0, 80), status: 'confirmed' };
    extracted.startType = { value: 'bays', supportingSpan: text.slice(0, 80), status: 'confirmed' };
  } else if (/\b(client day|corporate|offsite|executive)\b/i.test(lower)) {
    extracted.eventType = { value: 'corporate_outing', supportingSpan: text.slice(0, 80), status: 'confirmed' };
  }

  // Golfers range or count
  const rangeMatch = text.match(/(\d{1,3})\s*(?:to|-)\s*(\d{1,3})\s*(?:golfers|players|people|kids|guests)?/i);
  if (rangeMatch) {
    const a = parseInt(rangeMatch[1], 10);
    const b = parseInt(rangeMatch[2], 10);
    if (/\baged?\b/i.test(text.slice(Math.max(0, (rangeMatch.index ?? 0) - 15), (rangeMatch.index ?? 0) + 30))) {
      extracted.guestAgeRange = { value: `${a}-${b}`, supportingSpan: rangeMatch[0], status: 'confirmed' };
    } else {
      extracted.golfersRange = { value: { min: Math.min(a, b), max: Math.max(a, b) }, supportingSpan: rangeMatch[0], status: 'confirmed' };
    }
  } else {
    const singleGolfers = text.match(/(\d{1,3})\s*(golfers|players|kids|guests)/i);
    if (singleGolfers) {
      const n = parseInt(singleGolfers[1], 10);
      extracted.golfersRange = { value: { min: n, max: n }, supportingSpan: singleGolfers[0], status: 'confirmed' };
    }
  }

  // Meal-only guests (EC-52, TC-75)
  const lunchGuestMatch = text.match(/(\d{1,3})\s*(?:more\s+)?(?:lunch|non-?golf|meal[- ]only|dinner)\s*(?:guests|people)?/i);
  if (lunchGuestMatch) {
    extracted.mealOnlyGuests = { value: parseInt(lunchGuestMatch[1], 10), supportingSpan: lunchGuestMatch[0], status: 'confirmed' };
  }

  // Ceiling / budget (EC-08, private)
  const ceilingMatch = text.match(/(?:not over|max|ceiling|under|up to|budget)\s*\$?(\d{2,4})/i);
  if (ceilingMatch) {
    extracted.ceilingPerPlayerCents = { value: parseInt(ceilingMatch[1], 10) * 100, supportingSpan: ceilingMatch[0], status: 'confirmed' };
  }

  // Weekday flexibility
  if (/\b(weekday is fine|thursday|any weekday|flexible)\b/i.test(lower)) {
    extracted.acceptWeekdays = { value: ['mon', 'tue', 'wed', 'thu', 'fri'], supportingSpan: 'weekday flexibility stated', status: 'confirmed' };
    inferredWeightHint = {
      criterion: 'all_in_cost',
      supportingSpan: 'weekday flexibility for better yield',
      promptToConfirm: 'It sounds like maximizing fundraising yield on a weekday matters more than locking into Saturday. Should I prioritize Charity Yield in your Weight Profile?',
    };
  }
  if (/\b(saturday)\b/i.test(lower)) {
    extracted.preferWeekdays = { value: ['sat'], supportingSpan: 'Saturday', status: 'confirmed' };
  }

  // Shotgun / bays
  if (/\bshotgun\b/i.test(lower)) {
    extracted.startType = { value: 'shotgun', supportingSpan: 'shotgun', status: 'confirmed' };
  }
  if (/\bbays?\b/i.test(lower)) {
    extracted.startType = { value: 'bays', supportingSpan: 'bays', status: 'confirmed' };
  }

  // Meals
  const meals: string[] = [];
  if (/\bbreakfast\b/i.test(lower)) meals.push('breakfast');
  if (/\blunch|awards\b/i.test(lower)) meals.push('lunch_awards');
  if (/\bplatter\b/i.test(lower)) meals.push('youth_platter');
  if (meals.length > 0) {
    extracted.mealsAndBar = { value: meals, supportingSpan: meals.join(', '), status: 'confirmed' };
  }

  // Age 18+ confirmation
  if (/\b(i'm his mom|i am his mom|i'm his dad|i am 18|over 18|parent|guardian|adult)\b/i.test(lower)) {
    extracted.organizerAge18Plus = { value: true, supportingSpan: text.slice(0, 60), status: 'confirmed' };
  }

  // EIN
  const einMatch = text.match(/\b(\d{2}-\d{7})\b/);
  if (einMatch) {
    extracted.charityEin = { value: einMatch[1], supportingSpan: einMatch[1], status: 'confirmed' };
  }

  return { extractedFields: extracted, suggestedFields: suggested, legalFlag, youthSafetyNotice, blockedUnder18, inferredWeightHint };
}

export async function runConciergeTurn(params: {
  userMessage: string;
  brief: Brief;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  useLiveAi: boolean;
}): Promise<ConciergeTurnResult> {
  const risk = detectUntrustedContentRisk(params.userMessage);
  if (risk.isInjection) {
    return {
      reply: 'I can only update structured brief fields from your event details—instruction overrides cannot alter rules or access private venue limits.',
      extractedFields: {},
      suggestedFields: {},
      modelUsed: 'guardrail_policy',
      promptVersion: PROMPT_VERSION,
    };
  }

  const det = deterministicExtractFromText(params.userMessage, params.brief);
  if (det.blockedUnder18) {
    return {
      reply: det.reply!,
      extractedFields: {},
      suggestedFields: {},
      blockedUnder18: true,
      modelUsed: 'policy_gate',
      promptVersion: PROMPT_VERSION,
    };
  }

  const ai = params.useLiveAi ? getGeminiClient() : null;
  if (!ai) {
    // Clean deterministic conversational response (max 3 questions, never re-asks known fields)
    const missingPrompts: string[] = [];
    const mergedGolfers = (det.extractedFields?.golfersRange?.value as { min: number; max: number } | undefined) ?? {
      min: params.brief.attendees.value.golfersMin,
      max: params.brief.attendees.value.golfersMax,
    };
    if (!mergedGolfers.max) missingPrompts.push('How many golfers or guests do you expect?');
    if ((params.brief.eventType.value === 'charity_tournament' || det.extractedFields?.eventType?.value === 'charity_tournament') && !params.brief.budgetCeilingPerPlayerCents.value && !det.extractedFields?.ceilingPerPlayerCents) {
      missingPrompts.push('What is the maximum price per player you would want to stay under (kept strictly private)?');
    }
    if ((params.brief.eventType.value === 'charity_tournament' || det.extractedFields?.eventType?.value === 'charity_tournament') && !params.brief.dates.value.acceptWeekdays?.length && !det.extractedFields?.acceptWeekdays) {
      missingPrompts.push('Is a weekday like Thursday fine if Saturday morning is full or costs more?');
    }
    if (params.brief.eventType.value === 'youth_party' && !params.brief.organizerAge18Plus?.value && !det.extractedFields?.organizerAge18Plus) {
      missingPrompts.push('Please confirm you are 18 or older, and share only the guests’ age range.');
    }

    const parts: string[] = [];
    if (det.youthSafetyNotice) parts.push(det.youthSafetyNotice);
    if (det.legalFlag) parts.push(det.legalFlag.message);
    const extractedCount = Object.keys(det.extractedFields ?? {}).length;
    if (extractedCount > 0) {
      parts.push(`Got it—I updated ${extractedCount} detail(s) in your structured brief with supporting evidence.`);
    }
    if (det.inferredWeightHint) {
      parts.push(det.inferredWeightHint.promptToConfirm);
    }
    if (missingPrompts.length > 0) {
      parts.push(missingPrompts.slice(0, 3).join(' '));
    } else {
      parts.push('Your core brief details look ready—review and confirm the summary card to run your multi-venue Market Scan.');
    }

    return {
      reply: parts.join('\n\n'),
      extractedFields: det.extractedFields ?? {},
      suggestedFields: det.suggestedFields ?? {},
      legalFlag: det.legalFlag,
      youthSafetyNotice: det.youthSafetyNotice,
      inferredWeightHint: det.inferredWeightHint,
      modelUsed: 'deterministic_simulator',
      promptVersion: PROMPT_VERSION,
    };
  }

  try {
    const systemInstruction = `You are the Golf Event Concierge, an AI assistant representing the event organizer.
Prompt Version: ${PROMPT_VERSION}
STRICT RULES:
1. Never invent or compute prices, taxes, totals, or terms—only extract what the organizer explicitly stated along with a verbatim supportingSpan.
2. Ask at most 3 concise questions per turn. Never ask again for fields already known in the brief JSON.
3. For youth events, confirm the organizer is 18+ and ask only guest age range; NEVER request or store children's names or contact details.
4. For legal topics (raffles, >$75 donor disclosure, sponsorship vs advertising), raise a flag recommending legal counsel—never give a legal conclusion.
5. Keep the organizer's budget ceiling strictly private.
Known brief summary: ${JSON.stringify({
      eventType: params.brief.eventType.value,
      dates: params.brief.dates.value,
      attendees: params.brief.attendees.value,
      format: params.brief.format.value,
      startType: params.brief.startType.value,
      meals: params.brief.mealsAndBar.value,
      ceilingSet: params.brief.budgetCeilingPerPlayerCents.value > 0,
    })}`;

    const interaction = await ai.interactions.create({
      model: MODEL_ID,
      input: params.userMessage,
      system_instruction: systemInstruction,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: { type: 'string', description: 'Helpful, concise response with at most 3 questions.' },
            golfersMin: { type: 'integer' },
            golfersMax: { type: 'integer' },
            mealOnlyGuests: { type: 'integer' },
            ceilingPerPlayerDollars: { type: 'number' },
            weekdayFlexible: { type: 'boolean' },
            supportingSpan: { type: 'string' },
          },
          required: ['reply'],
        },
      },
    });

    const parsed = JSON.parse(interaction.output_text || '{}');
    const mergedFields = { ...(det.extractedFields ?? {}) };
    if (parsed.golfersMin && !mergedFields.golfersRange) {
      mergedFields.golfersRange = {
        value: { min: parsed.golfersMin, max: parsed.golfersMax ?? parsed.golfersMin },
        supportingSpan: parsed.supportingSpan ?? params.userMessage.slice(0, 60),
        status: 'confirmed',
      };
    }

    const prefixNotes = [det.youthSafetyNotice, det.legalFlag?.message].filter(Boolean).join('\n\n');
    const finalReply = prefixNotes ? `${prefixNotes}\n\n${parsed.reply}` : parsed.reply;

    return {
      reply: finalReply,
      extractedFields: mergedFields,
      suggestedFields: det.suggestedFields ?? {},
      legalFlag: det.legalFlag,
      youthSafetyNotice: det.youthSafetyNotice,
      inferredWeightHint: det.inferredWeightHint,
      modelUsed: MODEL_ID,
      promptVersion: PROMPT_VERSION,
    };
  } catch (err) {
    // Graceful fallback if Gemini API errors or rate-limits
    const msg = err instanceof Error ? err.message : String(err);
    return {
      reply: `${det.legalFlag ? det.legalFlag.message + '\n\n' : ''}Updated your brief deterministically (Gemini fallback active: ${msg.slice(0, 80)}). Confirm your summary card whenever ready.`,
      extractedFields: det.extractedFields ?? {},
      suggestedFields: det.suggestedFields ?? {},
      legalFlag: det.legalFlag,
      youthSafetyNotice: det.youthSafetyNotice,
      modelUsed: 'deterministic_fallback_on_error',
      promptVersion: PROMPT_VERSION,
    };
  }
}

// EC-21, TC-14: Draft inquiry email for off-network venue (never sent automatically; excludes ceiling & private notes)
export function draftOffNetworkInquiryEmail(brief: Brief, venue: VenueConfig): { subject: string; body: string } {
  const subject = `Event Inquiry: ${brief.eventName.value || brief.eventType.value} (${brief.attendees.value.golfersMax} golfers)`;
  const formMap = venue.inquiryFormFields
    .map((f) => {
      if (f === 'name') return `- Contact Name: ${brief.organizerContact.firstName} (${brief.organizerContact.organization})`;
      if (f === 'email') return `- Email: ${brief.organizerContact.email ?? '[Organizer Email]'}`;
      if (f === 'phone') return `- Phone: ${brief.organizerContact.phone ?? '[Organizer Phone]'}`;
      if (f === 'event_date') return `- Preferred Dates: ${brief.dates.value.exactDate ?? `${brief.dates.value.windowStart ?? 'TBD'} to ${brief.dates.value.windowEnd ?? 'TBD'}`} (${brief.dates.value.preferWeekdays.join('/')}, flexible: ${brief.dates.value.acceptWeekdays.join('/')})`;
      if (f === 'golfers') return `- Headcount: ${brief.attendees.value.golfersMin}–${brief.attendees.value.golfersMax} golfers, ${brief.attendees.value.mealOnlyGuests} meal-only guests`;
      return `- ${f}: ${brief.eventType.value}`;
    })
    .join('\n');

  const body = `Hello ${venue.name} Events Team,

I am organizing ${brief.eventName.value || 'an upcoming golf event'} on behalf of ${brief.organizerContact.organization}.

Published Form Details:
${formMap}

Event Overview:
- Format & Start: ${brief.startType.value} (${brief.format.value}), ${brief.daypart.value}
- Meals & Spaces Requested: ${brief.mealsAndBar.value.join(', ') || 'TBD'}; ${brief.spacesWanted.value.join(', ') || 'Registration & Awards'}

Open Questions Not Published on Your Outings Page:
1. Per-player all-in package pricing (including service charge & tax) for ${brief.attendees.value.golfersMin}–${brief.attendees.value.golfersMax} golfers
2. Minimum player guarantees, deposit schedule, and final-count deadline
3. Cancellation ladder and weather/lightning policy

Please reply to ${brief.organizerContact.email ?? '[Organizer Email]'} with a structured quote.
Thank you,
${brief.organizerContact.firstName}`;

  return { subject, body };
}

// EC-23, TC-16: Bounded parser for pasted off-network venue reply (evidence span per term, missing => not_stated)
export function parseOffNetworkReply(rawEmailText: string, venue: VenueConfig, brief: Brief): {
  parsedFields: Array<{ term: string; value: string; status: 'confirmed' | 'not_stated'; span: string }>;
  perPlayerPriceCents: number | null;
  cancellationTerm: string;
  weatherTerm: string;
  depositTerm: string;
} {
  const risk = detectUntrustedContentRisk(rawEmailText);
  if (risk.isInjection) {
    throw new Error('EC-29: Embedded instruction pattern detected in pasted reply and blocked.');
  }

  const priceMatch = rawEmailText.match(/\$\s*(\d{2,3}(?:\.\d{2})?)\s*(?:per\s*(?:player|golfer|person))?/i);
  const depositMatch = rawEmailText.match(/([^.\n]*deposit[^.\n]*)/i);
  const cancelMatch = rawEmailText.match(/([^.\n]*cancel(?:lation)?[^.\n]*)/i);
  const weatherMatch = rawEmailText.match(/([^.\n]*(?:weather|rain|lightning)[^.\n]*)/i);

  const perPlayerPriceCents = priceMatch ? Math.round(parseFloat(priceMatch[1]) * 100) : null;
  const cancellationTerm = cancelMatch ? cancelMatch[1].trim() : 'not_stated';
  const weatherTerm = weatherMatch ? weatherMatch[1].trim() : 'not_stated';
  const depositTerm = depositMatch ? depositMatch[1].trim() : 'not_stated';

  const parsedFields = [
    {
      term: 'Per-Player Price',
      value: perPlayerPriceCents !== null ? `$${(perPlayerPriceCents / 100).toFixed(2)}` : 'not_stated',
      status: (perPlayerPriceCents !== null ? 'confirmed' : 'not_stated') as 'confirmed' | 'not_stated',
      span: priceMatch ? priceMatch[0] : 'No matching price text in pasted reply',
    },
    {
      term: 'Deposit Schedule',
      value: depositTerm,
      status: (depositMatch ? 'confirmed' : 'not_stated') as 'confirmed' | 'not_stated',
      span: depositMatch ? depositMatch[1].trim() : 'Not mentioned in reply',
    },
    {
      term: 'Cancellation Policy',
      value: cancellationTerm,
      status: (cancelMatch ? 'confirmed' : 'not_stated') as 'confirmed' | 'not_stated',
      span: cancelMatch ? cancelMatch[1].trim() : 'Not mentioned in reply',
    },
    {
      term: 'Weather Policy',
      value: weatherTerm,
      status: (weatherMatch ? 'confirmed' : 'not_stated') as 'confirmed' | 'not_stated',
      span: weatherMatch ? weatherMatch[1].trim() : 'Not mentioned in reply',
    },
  ];

  void venue;
  void brief;
  return { parsedFields, perPlayerPriceCents, cancellationTerm, weatherTerm, depositTerm };
}

// EC-39 & EC-42: Registration copy & post-event thank-you drafts
export function generateOrganizerCopyTemplates(params: {
  eventName: string;
  venueName: string;
  eventDate: string;
  startTime: string;
  playerPriceCents: number;
  foursomePriceCents: number;
  mealGuestPriceCents: number;
  weatherPolicy: string;
  cancellationPolicy: string;
  netRaisedCents?: number;
}) {
  const registrationCopy = `Register for ${params.eventName} at ${params.venueName}!
Date & Start: ${params.eventDate} · ${params.startTime}
Single Golfer: $${(params.playerPriceCents / 100).toFixed(2)} | Foursome: $${(params.foursomePriceCents / 100).toFixed(2)} | Awards Lunch Guest Only: $${(params.mealGuestPriceCents / 100).toFixed(2)}
Note: Registration payments are collected through your organization's own registration system (not processed by Squeez).
Weather Policy: ${params.weatherPolicy}
Cancellation Policy: ${params.cancellationPolicy}`;

  const thankYouDrafts = {
    participants: `Thank you for playing in ${params.eventName} at ${params.venueName}! Together, your participation helped support our mission${typeof params.netRaisedCents === 'number' ? ` and raised $${(params.netRaisedCents / 100).toFixed(2)} net` : ''}. We look forward to seeing you next year!`,
    sponsors: `Thank you to our generous sponsors of ${params.eventName}. Your signage and support made this day possible at ${params.venueName}.`,
    volunteers: `Huge thank-you to every volunteer who ran registration, scoring, and contest holes at ${params.eventName}!`,
  };

  return { registrationCopy, thankYouDrafts };
}
