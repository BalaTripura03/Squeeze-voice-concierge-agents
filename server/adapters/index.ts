import { db, newId, nowUtc } from '../database/db.ts';
import { CHARITY_IRS_FIXTURES } from '../simulators/fixtures.ts';
import type { CharityStatus, OutboxMessage } from '../../shared/types.ts';

// 1. Maps & Road Distance Adapter (Simulated local + fallback straight_line * 1.3)
export interface DistanceAdapter {
  getRoadDistance(fromLat: number, fromLng: number, toLat: number, toLng: number, knownRoadMiles?: number): { miles: number; basis: 'road' | 'estimated' };
}

export const localMapsAdapter: DistanceAdapter = {
  getRoadDistance(fromLat, fromLng, toLat, toLng, knownRoadMiles) {
    if (typeof knownRoadMiles === 'number' && knownRoadMiles > 0) {
      return { miles: knownRoadMiles, basis: 'road' };
    }
    const R = 3958.8;
    const dLat = ((toLat - fromLat) * Math.PI) / 180;
    const dLng = ((toLng - fromLng) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((fromLat * Math.PI) / 180) * Math.cos((toLat * Math.PI) / 180) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const straight = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return { miles: Math.round(straight * 1.3 * 10) / 10, basis: 'estimated' };
  },
};

// 2. Charity Verification Adapter (IRS EO BMF local fixture simulator)
export interface CharityVerificationResult {
  ein: string;
  claimedLegalName: string;
  irsLegalName?: string;
  exemptType?: string;
  status: CharityStatus;
  charityTermsUnlocked: boolean;
  requiresHumanReview: boolean;
  message: string;
}

export const charityVerificationAdapter = {
  verify(legalName?: string, ein?: string): CharityVerificationResult {
    if (!ein && !legalName) {
      return {
        ein: '',
        claimedLegalName: '',
        status: 'not_claimed',
        charityTermsUnlocked: false,
        requiresHumanReview: false,
        message: 'No charity status claimed.',
      };
    }
    const cleanEin = (ein ?? '').trim();
    const cleanName = (legalName ?? '').trim();
    if (!cleanEin) {
      return {
        ein: '',
        claimedLegalName: cleanName,
        status: 'claimed',
        charityTermsUnlocked: false,
        requiresHumanReview: false,
        message: 'Name supplied without EIN; cannot verify yet.',
      };
    }
    const record = CHARITY_IRS_FIXTURES[cleanEin];
    if (!record) {
      return {
        ein: cleanEin,
        claimedLegalName: cleanName,
        status: 'not_found',
        charityTermsUnlocked: false,
        requiresHumanReview: true,
        message: 'EIN not found in IRS Exempt Organization data. Upload determination letter for Squeez Operations review.',
      };
    }
    if (record.status === 'mismatch' || (cleanName && record.legalName.toLowerCase() !== cleanName.toLowerCase())) {
      return {
        ein: cleanEin,
        claimedLegalName: cleanName,
        irsLegalName: record.legalName,
        status: 'mismatch',
        charityTermsUnlocked: false,
        requiresHumanReview: true,
        message: `Legal name mismatch (claimed "${cleanName}", IRS record "${record.legalName}"). Routed to Squeez Operations.`,
      };
    }
    return {
      ein: cleanEin,
      claimedLegalName: cleanName || record.legalName,
      irsLegalName: record.legalName,
      exemptType: record.exemptType,
      status: 'verified',
      charityTermsUnlocked: true,
      requiresHumanReview: false,
      message: `Verified 501(c)(3) tax-exempt organization: ${record.legalName} (EIN ${cleanEin}).`,
    };
  },
};

// 3. Simulated Payment Processor Adapter (Never stores or logs card numbers)
export const paymentProcessorAdapter = {
  simulateCharge(params: {
    amountCents: number;
    simulateOutcome?: 'success' | 'fail_declined' | 'fail_insufficient';
    merchantOfRecord: 'squeez' | 'operator';
  }): { ok: boolean; processorRef: string; failureReason?: string; simulatedLabel: string } {
    const ref = `sim_tx_${newId('pay')}`;
    if (params.simulateOutcome === 'fail_declined') {
      return { ok: false, processorRef: ref, failureReason: 'Simulated card declined by issuer (DT-14 test mode)', simulatedLabel: 'SIMULATED_PROCESSOR' };
    }
    if (params.simulateOutcome === 'fail_insufficient') {
      return { ok: false, processorRef: ref, failureReason: 'Simulated insufficient funds (DT-14 test mode)', simulatedLabel: 'SIMULATED_PROCESSOR' };
    }
    return { ok: true, processorRef: ref, simulatedLabel: 'SIMULATED_PROCESSOR' };
  },
  simulateRefund(amountCents: number, originalRef?: string): { ok: boolean; refundRef: string; amountCents: number } {
    return { ok: true, refundRef: `sim_ref_${newId('rf')}_for_${originalRef ?? 'tx'}`, amountCents };
  },
};

// 4. Local Outbox (Email & SMS Simulator) - Never sends real external messages
export const messagingAdapter = {
  sendEmail(recipient: string, recipientVerified: boolean, subject: string, body: string, category: string): OutboxMessage {
    const msg: OutboxMessage = {
      id: newId('msg'),
      channel: 'email',
      recipient,
      recipientVerified,
      subject,
      body,
      category,
      status: 'delivered_simulated',
      createdAt: nowUtc(),
    };
    db.prepare(`
      INSERT INTO outbox_messages (id, channel, recipient, recipient_verified, subject, body, category, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(msg.id, msg.channel, msg.recipient, recipientVerified ? 1 : 0, subject, body, category, msg.status, msg.createdAt);
    return msg;
  },

  sendSms(recipient: string, recipientVerified: boolean, optedIn: boolean, body: string, category: string): OutboxMessage {
    const status: OutboxMessage['status'] = !recipientVerified
      ? 'blocked_unverified'
      : !optedIn
        ? 'blocked_opted_out'
        : 'delivered_simulated';
    const msg: OutboxMessage = {
      id: newId('sms'),
      channel: 'sms',
      recipient,
      recipientVerified,
      body: `${body} (Reply STOP to opt out)`,
      category,
      status,
      createdAt: nowUtc(),
    };
    db.prepare(`
      INSERT INTO outbox_messages (id, channel, recipient, recipient_verified, subject, body, category, status, created_at)
      VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?)
    `).run(msg.id, msg.channel, msg.recipient, recipientVerified ? 1 : 0, msg.body, category, msg.status, msg.createdAt);
    return msg;
  },

  listOutbox(): OutboxMessage[] {
    const rows = db.prepare(`SELECT * FROM outbox_messages ORDER BY created_at DESC LIMIT 100`).all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      channel: r.channel as 'email' | 'sms',
      recipient: String(r.recipient),
      recipientVerified: Boolean(r.recipient_verified),
      subject: r.subject ? String(r.subject) : undefined,
      body: String(r.body),
      category: String(r.category),
      status: r.status as OutboxMessage['status'],
      createdAt: String(r.created_at),
    }));
  },
};

// 5. Loyalty Points Simulator (P2: points stay inside program ecosystem; never display dollar/point conversion rate)
export const loyaltyAdapter = {
  getBalance(organization: string) {
    if (organization.toLowerCase().includes('apex')) {
      return { programName: 'Apex Executive Rewards', pointsBalance: 450000, eligibleForDeposit: true, eligibleForBalance: true };
    }
    return { programName: 'Local Luxury™ Member Points', pointsBalance: 120000, eligibleForDeposit: true, eligibleForBalance: false };
  },
  redeemPoints(pointsRequested: number, totalDueCents: number): { pointsRedeemed: number; remainingCashDueCents: number } {
    // Program internal valuation stays hidden from UI (BR-22 / Part 8: never show a points rate beside points)
    const maxUsableCents = Math.min(totalDueCents, Math.floor(pointsRequested));
    const pointsRedeemed = maxUsableCents;
    return { pointsRedeemed, remainingCashDueCents: totalDueCents - maxUsableCents };
  },
};
