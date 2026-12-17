import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, FileText, MapPin } from 'lucide-react';
import type { DemoUser, Hold, Opportunity, VenueConfig } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatCents, formatDateTime, formatShortDate, humanizeKey } from '../lib/format.ts';
import { VoiceAgentStage, type VoiceBubbleMessage } from './VoiceAgentStage.tsx';
import type { NavSection } from './HomeDashboard.tsx';

interface Props {
  token: string;
  user: DemoUser;
  onSwitchUser: (email: string) => void;
  onNavigate: (section: NavSection) => void;
}

export const EventDeskPage: React.FC<Props> = ({
  token,
  user,
  onSwitchUser,
  onNavigate,
}) => {
  const isVenueOrOps =
    user.role === 'venue_sales' ||
    user.role === 'venue_gm' ||
    user.role === 'venue_coordinator' ||
    user.role === 'venue_finance' ||
    user.role === 'parent_operator' ||
    user.role === 'squeez_ops' ||
    user.role === 'admin';

  const [venues, setVenues] = useState<Partial<VenueConfig>[]>([]);
  const [selectedVenueId, setSelectedVenueId] = useState<string>(user.venueId ?? 'lantana_springs');
  const [messages, setMessages] = useState<VoiceBubbleMessage[]>([]);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [useLiveAi, setUseLiveAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDeskData = async (vid = selectedVenueId) => {
    setErrorMsg(null);
    try {
      const vRes = await api.listVenues(token);
      setVenues(vRes.venues.filter((v) => v.networkStatus === 'desk'));

      const holdsRes = await api.listHolds(token, { venueId: vid });
      setHolds(holdsRes.holds);

      if (isVenueOrOps) {
        const oppRes = await api.listOpportunities(token, vid);
        setOpportunities(oppRes.opportunities);
      } else {
        setOpportunities([]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Event Desk data.');
    }
  };

  useEffect(() => {
    const vid = user.venueId ?? selectedVenueId;
    setSelectedVenueId(vid);
    setMessages([]);
    void loadDeskData(vid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user.id]);

  const handleVenueChange = async (vid: string) => {
    setSelectedVenueId(vid);
    setMessages([]);
    await loadDeskData(vid);
  };

  const currentVenue = venues.find((v) => v.id === selectedVenueId);

  const handleSendDeskMessage = async (text: string): Promise<string> => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.deskChat(token, {
        venueId: selectedVenueId,
        message: text,
        useLiveAi,
      });
      const replyText = messages.length === 0 ? `${res.openingDisclosure}\n\n${res.reply}` : res.reply;
      const quoteNote = res.instantQuote
        ? `Instant Quote: ${res.instantQuote.summary} · ${formatCents(res.instantQuote.totalCents)} (Tax: ${res.instantQuote.taxStatus})`
        : undefined;
      setMessages((prev) => [
        ...prev,
        { role: 'user', text, at: new Date().toISOString() },
        {
          role: 'assistant',
          text: replyText,
          at: new Date().toISOString(),
          metaNote: quoteNote,
          citations: res.citations,
        },
      ]);
      await loadDeskData(selectedVenueId);
      return replyText;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          {errorMsg}
        </div>
      )}

      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-white px-6 py-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0F172A]">
            Event Desk Agent
          </h1>
          <p className="text-sm text-[#475569]">
            The golf club’s virtual assistant that answers visitor enquiries, quotes event packages, and manages venue date holds.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Select golf venue"
            value={selectedVenueId}
            onChange={(e) => void handleVenueChange(e.target.value)}
            className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
          >
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} ({humanizeKey(v.venueType ?? '')})
              </option>
            ))}
          </select>

          {!isVenueOrOps && (
            <button
              type="button"
              onClick={() => onSwitchUser('ray@lantanasprings.com')}
              className="whitespace-nowrap shrink-0 rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326]"
            >
              Switch to Venue Manager (Ray)
            </button>
          )}
        </div>
      </div>

      {/* Main Split: Event Desk Voice Stage + Venue Packages & Requests */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <VoiceAgentStage
            agentName={`Event Desk Agent · ${currentVenue?.name ?? 'Golf Venue'}`}
            agentRoleLabel="Venue Event Representative"
            introduction="Answers organiser questions using official club policies, quotes approved event packages, and checks availability."
            openingGreeting={`Hello! I'm the Event Desk Agent for ${currentVenue?.name ?? 'this venue'}, an AI assistant working for the club. Ask about event availability, packages, cancellation rules, or rain policies.`}
            messages={messages}
            busy={busy}
            placeholder="Ask this venue's Event Desk about pricing, packages, dates, or policies..."
            quickPrompts={[
              {
                label: 'Youth bay party (10 guests)',
                text: 'Hi! Looking for a Saturday afternoon party for 10 kids aged 10 to 12 with food platters.',
              },
              {
                label: 'Cancellation & deposit policy',
                text: 'What are your deposit schedule and cancellation refund terms for outings?',
              },
              {
                label: 'Rain & weather policy',
                text: 'What happens if lightning or heavy rain cancels our tournament before tee-off?',
              },
            ]}
            onSendMessage={handleSendDeskMessage}
            headerRight={
              <label className="flex items-center gap-1.5 text-xs text-[#475569]">
                <input
                  type="checkbox"
                  checked={useLiveAi}
                  onChange={(e) => setUseLiveAi(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#1B4332]"
                />
                <span>Enhanced AI Phrasing</span>
              </label>
            }
          />
        </div>

        <div className="space-y-4 lg:col-span-5">
          {/* Venue Details & Packages */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#F1F5F9] pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#0F172A]">
                  {currentVenue?.name ?? 'Selected Venue'}
                </h2>
                <p className="flex items-center gap-1.5 text-xs text-[#64748B]">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{humanizeKey(currentVenue?.venueType ?? '')} · Max capacity {currentVenue?.capacityMax ?? '—'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('venues')}
                className="text-xs font-semibold text-[#1B4332] hover:underline"
              >
                Manage Venue
              </button>
            </div>

            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-[#64748B]">Approved Packages</div>
              {(currentVenue?.packages ?? []).map((pkg) => (
                <div key={pkg.key} className="rounded-lg border border-[#E2E8F0] bg-[#FAF9F5] p-3.5 text-xs">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold text-[#0F172A]">{pkg.name}</span>
                    <span className="font-mono font-bold text-[#1B4332] tabular-nums">
                      {formatCents(pkg.priceCents)} / {humanizeKey(pkg.priceUnit)}
                    </span>
                  </div>
                  <div className="mt-1 text-[#475569]">
                    Group size: {pkg.minHeadcount}–{pkg.maxHeadcount} guests · {pkg.inclusions.slice(0, 3).join(', ')}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Active Date Holds */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
              <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                Date Holds ({holds.length})
              </h3>
            </div>
            {holds.length === 0 ? (
              <p className="text-xs text-[#64748B]">No active date holds on this venue yet.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {holds.slice(0, 4).map((h) => (
                  <div key={h.id} className="flex items-center justify-between rounded-lg bg-[#FAF9F5] px-3 py-2">
                    <div>
                      <div className="font-medium text-[#0F172A]">
                        {formatShortDate(h.date)} · {humanizeKey(h.daypart)}
                      </div>
                      <div className="text-[#64748B]">
                        Option {h.optionNumber} · Expires {formatDateTime(h.expiresAt)}
                      </div>
                    </div>
                    <span className="font-semibold text-[#1B4332]">{humanizeKey(h.state)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Venue Incoming Requests (when viewing as Venue Staff) */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                  Incoming Event Requests
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="text-xs font-semibold text-[#1B4332] hover:underline"
              >
                View Reports
              </button>
            </div>

            {!isVenueOrOps ? (
              <p className="text-xs text-[#64748B]">
                Switch to a Venue Manager account above to inspect incoming event requests and quote approvals.
              </p>
            ) : opportunities.length === 0 ? (
              <p className="text-xs text-[#64748B]">No incoming requests for this venue yet.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {opportunities.slice(0, 4).map((o) => (
                  <div key={o.id} className="flex items-center justify-between rounded-lg bg-[#FAF9F5] px-3 py-2">
                    <div className="min-w-0 pr-2">
                      <div className="truncate font-semibold text-[#0F172A]">{o.eventName}</div>
                      <div className="text-[#64748B]">
                        {o.organization} · {formatShortDate(o.eventDate)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-[#0F172A] tabular-nums">
                        {formatCents(o.estimatedValueCents)}
                      </div>
                      <div className="inline-flex items-center gap-1 text-[#1B4332]">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        <span>{humanizeKey(o.stage)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
