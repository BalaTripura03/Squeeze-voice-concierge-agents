import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Copy,
  FileSearch,
  Mail,
  MessageSquare,
  Scale,
} from 'lucide-react';
import type { Brief, Counter, CounterAsk, DemoUser, Proposal } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatCents, formatShortDate, humanizeKey } from '../lib/format.ts';
import type { NavSection } from './HomeDashboard.tsx';

interface Props {
  token: string;
  user: DemoUser;
  users: DemoUser[];
  activeBriefId: string | null;
  onSelectBriefId: (id: string) => void;
  onNavigate: (section: NavSection) => void;
  onSwitchUser: (email: string) => void;
  onRefreshGlobal: () => void;
}

export const ProposalsPage: React.FC<Props> = ({
  token,
  user,
  users,
  activeBriefId,
  onSelectBriefId,
  onNavigate,
  onSwitchUser,
  onRefreshGlobal,
}) => {
  const isOrganizer =
    user.role === 'organizer' ||
    user.role === 'organizer_approver' ||
    user.role === 'squeez_ops' ||
    user.role === 'admin';

  const [briefs, setBriefs] = useState<Brief[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);
  const [counters, setCounters] = useState<Counter[]>([]);

  // Review Offer / Counter state
  const [askType, setAskType] = useState<CounterAsk['type']>('deposit_timing');
  const [askValue, setAskValue] = useState('25% deposit at signing');
  const [askNote, setAskNote] = useState('');

  // Preferred Date Dual Hold (Squeez Request)
  const [showDualHold, setShowDualHold] = useState(false);
  const [dualHoldResult, setDualHoldResult] = useState<string | null>(null);

  // Off-Network Email Draft & Reply Parser
  const [showOffNetwork, setShowOffNetwork] = useState(false);
  const [offNetDraft, setOffNetDraft] = useState<{ subject: string; body: string } | null>(null);
  const [offNetReplyText, setOffNetReplyText] = useState(
    'We can host 120 golfers on Thursday April 15 for $115 per player including carts and range balls. Rain reschedule within 12 months. Deposit is 50% upon signing.',
  );

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadProposals = async (briefIdOverride?: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      let targetBriefId = briefIdOverride ?? activeBriefId;
      if (isOrganizer) {
        const bRes = await api.listBriefs(token);
        setBriefs(bRes.briefs ?? []);
        if (!targetBriefId && bRes.briefs.length > 0) {
          targetBriefId = bRes.briefs[0].id;
          onSelectBriefId(targetBriefId);
        }
      }
      const pRes = await api.listProposals(
        token,
        isOrganizer && targetBriefId ? { briefId: targetBriefId } : user.venueId ? { venueId: user.venueId } : {},
      );
      setProposals(pRes.proposals ?? []);
      if (pRes.proposals.length > 0) {
        setSelectedProposalId((prev) =>
          prev && pRes.proposals.some((p) => p.id === prev) ? prev : pRes.proposals[0].id,
        );
      } else {
        setSelectedProposalId(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load proposals.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProposals();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user.id, activeBriefId]);

  const selectedProposal = proposals.find((p) => p.id === selectedProposalId) ?? proposals[0] ?? null;

  useEffect(() => {
    if (!selectedProposal) {
      setCounters([]);
      return;
    }
    api
      .listNegotiations(token, selectedProposal.id)
      .then((res) => setCounters(res.counters ?? []))
      .catch(() => setCounters([]));
  }, [token, selectedProposal?.id, selectedProposal?.version]);

  const handleQuickDispatch = async () => {
    const bid = activeBriefId ?? briefs[0]?.id;
    if (!bid) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const b = briefs.find((x) => x.id === bid);
      if (b?.state === 'draft') {
        await api.confirmBrief(token, bid);
      }
      await api.dispatchBrief(token, bid, {
        venueIds: ['lantana_springs', 'cypress_ridge', 'palmetto_dunes'],
      });
      await loadProposals(bid);
      onRefreshGlobal();
      setStatusMsg('Received normalized offers from 3 partner venues.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not fetch proposals.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendCounter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProposal) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.sendCounter(token, selectedProposal.id, {
        asks: [{ type: askType, requestedValue: askValue, gapCited: 'Organizer priority adjustment' }],
        note: askNote.trim(),
        expectedVersion: selectedProposal.version,
      });
      await loadProposals(selectedProposal.briefId);
      const negRes = await api.listNegotiations(token, selectedProposal.id);
      setCounters(negRes.counters ?? []);
      setAskNote('');
      onRefreshGlobal();
      setStatusMsg(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send offer update.');
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptProposal = async (prop: Proposal) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.acceptProposal(token, prop.id);
      onRefreshGlobal();
      setStatusMsg(
        `Offer accepted! Event Agreement ${res.order.id} prepared (${formatCents(
          res.order.proposalSnapshot.allInTotalCents,
        )} all in). Redirecting to Payment Summary...`,
      );
      onNavigate('payments');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to accept offer.');
    } finally {
      setBusy(false);
    }
  };

  const handleDualHold = async (action: 'place' | 'simulate_accept' | 'simulate_decline') => {
    const bid = activeBriefId ?? briefs[0]?.id;
    if (!bid) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.squeezRequest(token, {
        briefId: bid,
        venueId: 'lantana_springs',
        holdDate: '2027-04-15',
        preferredDate: '2027-04-17',
        action,
      });
      setDualHoldResult(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update preferred-date hold.');
    } finally {
      setBusy(false);
    }
  };

  const handleDraftEmail = async () => {
    const bid = activeBriefId ?? briefs[0]?.id;
    if (!bid) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.draftOffNetworkEmail(token, bid, 'bayside_links');
      setOffNetDraft(res.draft);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to prepare email draft.');
    } finally {
      setBusy(false);
    }
  };

  const handleParseReply = async () => {
    const bid = activeBriefId ?? briefs[0]?.id;
    if (!bid || !offNetReplyText.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.parseOffNetworkReply(token, bid, 'bayside_links', offNetReplyText);
      await loadProposals(bid);
      setStatusMsg('Extracted offer terms from venue reply and added to comparison below.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not parse reply.');
    } finally {
      setBusy(false);
    }
  };

  const organizerDemo = users.find((u) => u.role === 'organizer') ?? users[0];

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div role="status" className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm text-[#166534]">
          {statusMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0F172A]">Proposals</h1>
          <p className="text-sm text-[#475569] mt-1">
            Compare every venue offer on an all-in basis with service charges, taxes, and missing items clearly separated.
          </p>
        </div>

        {isOrganizer && briefs.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select event brief"
              value={activeBriefId ?? briefs[0].id}
              onChange={(e) => onSelectBriefId(e.target.value)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
            >
              {briefs.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.eventName.value}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy}
              onClick={handleQuickDispatch}
              className="rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-50"
            >
              Request Fresh Venue Offers
            </button>
          </div>
        )}
      </div>

      {/* Empty or Loading */}
      {loading ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
          Loading venue proposals...
        </div>
      ) : proposals.length === 0 ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-center space-y-3">
          <Scale className="h-9 w-9 text-[#94A3B8] mx-auto" aria-hidden="true" />
          <div className="font-display text-base font-semibold text-[#0F172A]">No proposals for this event yet</div>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            Select matching golf venues on the Venues page and send your event request to receive instant normalized offers.
          </p>
          <div className="flex justify-center gap-3 pt-1">
            {isOrganizer && (
              <button
                type="button"
                onClick={handleQuickDispatch}
                disabled={busy}
                className="rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143326]"
              >
                Request Offers Now
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('venues')}
              className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              Explore Venues
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Side-by-Side Comparison Grid */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            {proposals.map((p) => {
              const isSelected = selectedProposal?.id === p.id;
              const isAccepted = p.status === 'accepted';
              return (
                <div
                  key={p.id}
                  className={`rounded-xl border bg-white p-5 flex flex-col justify-between space-y-4 ${
                    isSelected ? 'border-[#1B4332] ring-1 ring-[#1B4332]' : 'border-[#E2E8F0]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="rounded bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#334155]">
                          {p.source === 'parsed_reply' ? 'Parsed Email Offer' : 'TeeTalk Event Desk'}
                        </span>
                        <h2 className="font-display text-lg font-bold text-[#0F172A] mt-1.5">{p.venueName}</h2>
                        <div className="text-xs text-[#64748B]">
                          {formatShortDate(p.date)} · {p.start.time} ({humanizeKey(p.start.type)})
                        </div>
                      </div>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                          isAccepted
                            ? 'bg-[#E6F4EA] text-[#1B4332]'
                            : 'bg-[#FDF8EE] text-[#8C6823]'
                        }`}
                      >
                        {humanizeKey(p.status)}
                      </span>
                    </div>

                    {/* All-in Pricing */}
                    <div className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-3.5 flex items-baseline justify-between">
                      <div>
                        <div className="text-[11px] uppercase tracking-wide text-[#64748B]">All-In Total</div>
                        <div className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                          {formatCents(p.allInTotalCents)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] uppercase tracking-wide text-[#64748B]">Per Golfer</div>
                        <div className="font-mono text-base font-semibold text-[#1B4332] tabular-nums">
                          {formatCents(p.perPlayerAllInCents)}
                        </div>
                      </div>
                    </div>

                    {/* Breakdown & Terms */}
                    <div className="space-y-2 text-xs text-[#334155]">
                      <div>
                        <strong className="text-[#0F172A]">Included:</strong>{' '}
                        {p.inclusions.length > 0 ? p.inclusions.join(', ') : 'Standard course outing'}
                      </div>
                      {p.notStated.length > 0 && (
                        <div className="rounded-lg bg-[#FFFBEB] border border-[#F59E0B]/40 p-2 text-[#92400E]">
                          <strong>Not Stated:</strong> {p.notStated.join(', ')}
                        </div>
                      )}
                      <div>
                        <strong className="text-[#0F172A]">Deposit:</strong> {p.terms.depositSchedule.value}
                      </div>
                      <div>
                        <strong className="text-[#0F172A]">Cancellation:</strong> {p.terms.cancellationLadder.value}
                      </div>
                      <div>
                        <strong className="text-[#0F172A]">Weather Policy:</strong> {p.terms.weatherPolicy.value}
                      </div>
                      {p.terms.roomBlock && (
                        <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-2.5 text-[11px] space-y-0.5">
                          <div className="font-semibold text-[#0F172A]">Lodging Room Block</div>
                          <div>
                            {p.terms.roomBlock.roomsPerNight} rooms · {formatCents(p.terms.roomBlock.ratePerNightCents)}/night ·{' '}
                            {p.terms.roomBlock.attritionPct}% attrition
                          </div>
                        </div>
                      )}
                      {p.flaggedTermChanges && p.flaggedTermChanges.length > 0 && (
                        <div className="rounded-lg bg-[#FEF2F2] border border-[#FCA5A5] p-2 text-[#991B1B] flex items-start gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{p.flaggedTermChanges[p.flaggedTermChanges.length - 1]}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="pt-3 border-t border-[#E2E8F0] flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedProposalId(p.id)}
                      className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold ${
                        isSelected
                          ? 'border-[#1B4332] bg-[#FAF9F5] text-[#1B4332]'
                          : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      Review Offer
                    </button>
                    {isOrganizer ? (
                      <button
                        type="button"
                        disabled={busy || isAccepted}
                        onClick={() => handleAcceptProposal(p)}
                        className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#1B4332] px-3 py-2 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        {isAccepted ? 'Accepted' : 'Accept Offer'}
                      </button>
                    ) : (
                      organizerDemo && (
                        <button
                          type="button"
                          onClick={() => onSwitchUser(organizerDemo.email)}
                          className="flex-1 rounded-lg bg-[#1B4332] px-3 py-2 text-xs font-semibold text-white"
                        >
                          Switch to Organizer
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Review Offer / Negotiation Panel */}
          {selectedProposal && (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <MessageSquare className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                      Review Offer & Negotiate Terms — {selectedProposal.venueName}
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      Request structured adjustments. Both AI agents negotiate inside written rules without exposing private floors or budgets.
                    </p>
                  </div>
                </div>
                <span className="text-xs font-medium text-[#64748B]">Offer v{selectedProposal.version}</span>
              </div>

              {/* Quick Concessions + Custom Ask */}
              <div className="flex flex-wrap gap-2">
                {[
                  { label: 'Ask for 25% Deposit', type: 'deposit_timing' as const, val: '25% deposit at signing' },
                  { label: 'Add Range Balls & Putting Contest', type: 'inclusion' as const, val: 'range_balls_putting_contest' },
                  { label: 'Shift to Weekday Pricing', type: 'date' as const, val: 'Thursday morning' },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setAskType(preset.type);
                      setAskValue(preset.val);
                    }}
                    className="rounded-lg border border-[#CBD5E1] bg-[#FAF9F5] px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:border-[#1B4332]"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleSendCounter} className="grid grid-cols-1 gap-3 md:grid-cols-12 items-end">
                <div className="md:col-span-3">
                  <label htmlFor="ask-type" className="block text-xs font-medium text-[#475569] mb-1">
                    Adjustment Type
                  </label>
                  <select
                    id="ask-type"
                    value={askType}
                    onChange={(e) => setAskType(e.target.value as CounterAsk['type'])}
                    className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
                  >
                    <option value="deposit_timing">Deposit Timing</option>
                    <option value="inclusion">Included Extras</option>
                    <option value="date">Date / Daypart</option>
                    <option value="tier">Food & Beverage Tier</option>
                    <option value="price_per_unit">Per-Player Rate</option>
                  </select>
                </div>
                <div className="md:col-span-4">
                  <label htmlFor="ask-value" className="block text-xs font-medium text-[#475569] mb-1">
                    Requested Change
                  </label>
                  <input
                    id="ask-value"
                    type="text"
                    value={askValue}
                    onChange={(e) => setAskValue(e.target.value)}
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
                <div className="md:col-span-3">
                  <label htmlFor="ask-note" className="block text-xs font-medium text-[#475569] mb-1">
                    Optional Note
                  </label>
                  <input
                    id="ask-note"
                    type="text"
                    value={askNote}
                    onChange={(e) => setAskNote(e.target.value)}
                    placeholder="Context for the venue..."
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A]"
                  />
                </div>
                <div className="md:col-span-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-semibold text-white hover:bg-[#143326] disabled:opacity-50"
                  >
                    Send Request
                  </button>
                </div>
              </form>

              {/* Negotiation Round History */}
              {counters.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-[#E2E8F0]">
                  <div className="text-xs font-semibold text-[#0F172A]">Negotiation History</div>
                  {counters.map((c) => (
                    <div
                      key={c.id}
                      className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#0F172A]">Round {c.round}:</span>{' '}
                        {c.asks.map((a) => `${humanizeKey(a.type)}: ${a.requestedValue}`).join(', ')}
                      </div>
                      <span
                        className={`rounded px-2 py-0.5 font-medium ${
                          c.outcome === 'accepted'
                            ? 'bg-[#E6F4EA] text-[#1B4332]'
                            : c.outcome === 'declined' || c.outcome === 'injection_blocked'
                            ? 'bg-[#FEF2F2] text-[#991B1B]'
                            : 'bg-[#FDF8EE] text-[#8C6823]'
                        }`}
                      >
                        {humanizeKey(c.outcome)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Optional Workflows: Dual Date Hold & Off-Network Venue Outreach */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
              <h3 className="font-display text-sm font-semibold text-[#0F172A]">Preferred-Date Dual Hold</h3>
            </div>
            <button
              type="button"
              onClick={() => setShowDualHold((v) => !v)}
              className="text-xs font-semibold text-[#1B4332] hover:underline"
            >
              {showDualHold ? 'Hide' : 'Open Tool'}
            </button>
          </div>
          <p className="text-xs text-[#64748B]">
            Hold an open Thursday date while placing a waitlist offer on a preferred Saturday—automatically releases the backup hold if Saturday clears.
          </p>
          {showDualHold && (
            <div className="space-y-3 pt-2 border-t border-[#E2E8F0]">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDualHold('place')}
                  className="rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Hold Thursday & Request Saturday
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDualHold('simulate_accept')}
                  className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A]"
                >
                  Venue Accepts Saturday
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDualHold('simulate_decline')}
                  className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A]"
                >
                  Venue Declines Saturday
                </button>
              </div>
              {dualHoldResult && <div className="text-xs text-[#1B4332] bg-[#F0FDF4] p-2.5 rounded-lg">{dualHoldResult}</div>}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
              <h3 className="font-display text-sm font-semibold text-[#0F172A]">Venues Outside TeeTalk Network</h3>
            </div>
            <button
              type="button"
              onClick={() => setShowOffNetwork((v) => !v)}
              className="text-xs font-semibold text-[#1B4332] hover:underline"
            >
              {showOffNetwork ? 'Hide' : 'Open Tool'}
            </button>
          </div>
          <p className="text-xs text-[#64748B]">
            Prepare a copy-ready inquiry email for public courses not yet on TeeTalk (e.g., Bayside Links), then paste their email reply to compare offers side by side.
          </p>
          {showOffNetwork && (
            <div className="space-y-3 pt-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                disabled={busy}
                onClick={handleDraftEmail}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Draft Email for Bayside Links
              </button>
              {offNetDraft && (
                <div className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-3 text-xs space-y-1">
                  <div className="font-semibold text-[#0F172A]">Subject: {offNetDraft.subject}</div>
                  <pre className="whitespace-pre-wrap font-sans text-[#334155]">{offNetDraft.body}</pre>
                </div>
              )}
              <div className="space-y-1.5">
                <label htmlFor="parse-reply-box" className="block text-xs font-medium text-[#334155]">
                  Paste Venue Email Reply
                </label>
                <textarea
                  id="parse-reply-box"
                  rows={2}
                  value={offNetReplyText}
                  onChange={(e) => setOffNetReplyText(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] p-2 text-xs text-[#0F172A]"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleParseReply}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#1B4332] bg-white px-3 py-1.5 text-xs font-semibold text-[#1B4332]"
                >
                  <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                  Extract Terms Into Comparison
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
