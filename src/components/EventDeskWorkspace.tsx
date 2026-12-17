import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Building,
  CheckCircle2,
  Database,
  Layers,
  Lock,
  MessageSquare,
  Send,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import type {
  AuthorityGrant,
  DemandForecast,
  DemoUser,
  Hold,
  KnowledgeDocument,
  Opportunity,
  QuoteDecision,
  Resource,
  VenueConfig,
  WeightProfile,
} from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatCents, formatDateTime, formatShortDate, humanizeKey } from '../lib/format.ts';

interface Props {
  token: string;
  user: DemoUser;
  onQuickSwitchUser: (email: string) => void;
  onRefreshGlobal: () => void;
}

type DeskTab = 'widget' | 'pipeline' | 'yield' | 'grant_resources';

export const EventDeskWorkspace: React.FC<Props> = ({ token, user, onQuickSwitchUser, onRefreshGlobal }) => {
  const isVenueOrOps =
    user.role === 'venue_sales' ||
    user.role === 'venue_gm' ||
    user.role === 'venue_coordinator' ||
    user.role === 'venue_finance' ||
    user.role === 'parent_operator' ||
    user.role === 'squeez_ops' ||
    user.role === 'admin';

  const [tab, setTab] = useState<DeskTab>(isVenueOrOps ? 'pipeline' : 'widget');
  const [venues, setVenues] = useState<Partial<VenueConfig>[]>([]);
  const [selectedVenueId, setSelectedVenueId] = useState<string>(user.venueId ?? 'lantana_springs');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Front-door widget chat
  const [deskMessages, setDeskMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string; quoteSummary?: string; citations?: Array<{ title: string; snippet: string }> }>>([]);
  const [deskChatInput, setDeskChatInput] = useState('');
  const [useLiveAi, setUseLiveAi] = useState(false);

  // Pipeline, Holds & Dashboard
  const [dashboard, setDashboard] = useState<Awaited<ReturnType<typeof api.getVenueDashboard>> | null>(null);
  const [holds, setHolds] = useState<Hold[]>([]);
  const [oppStageFilter, setOppStageFilter] = useState<string>('all');

  // Yield & Forecast
  const [forecastDate, setForecastDate] = useState('2028-02-12');
  const [forecastDaypart, setForecastDaypart] = useState('morning');
  const [forecastHeadcount, setForecastHeadcount] = useState('120');
  const [forecastPkgDollars, setForecastPkgDollars] = useState('92');
  const [forecastResult, setForecastResult] = useState<{ forecast: DemandForecast; quoteDecision: QuoteDecision } | null>(null);
  const [opProfiles, setOpProfiles] = useState<WeightProfile[]>([]);
  const [selectedOpProfile, setSelectedOpProfile] = useState<WeightProfile | null>(null);
  const [actualsHistory, setActualsHistory] = useState<Array<Record<string, unknown>>>([]);
  const [actRounds, setActRounds] = useState('118');
  const [actRateDollars, setActRateDollars] = useState('76');
  const [actContribDollars, setActContribDollars] = useState('10240');

  // Grant, Resources, RAG
  const [grants, setGrants] = useState<AuthorityGrant[]>([]);
  const [capInputDollars, setCapInputDollars] = useState('20000');
  const [resources, setResources] = useState<Resource[]>([]);
  const [docs, setDocs] = useState<KnowledgeDocument[]>([]);
  const [docTitle, setDocTitle] = useState('');
  const [docContent, setDocContent] = useState('');
  const [ragQuery, setRagQuery] = useState('cancellation refund policy deposit');
  const [ragHits, setRagHits] = useState<Array<{ docId: string; title: string; snippet: string; score: number }>>([]);

  const loadAll = async (vid = selectedVenueId) => {
    try {
      const vRes = await api.listVenues(token);
      setVenues(vRes.venues.filter((v) => v.networkStatus === 'desk'));

      const [resRes, docRes, holdsRes] = await Promise.all([
        api.listVenueResources(token, vid),
        api.listKnowledgeDocs(token, vid),
        api.listHolds(token, { venueId: vid }),
      ]);
      setResources(resRes.resources);
      setDocs(docRes.documents);
      setHolds(holdsRes.holds);

      if (isVenueOrOps) {
        const [dashRes, grantsRes, wpRes, actRes] = await Promise.all([
          api.getVenueDashboard(token, vid),
          api.listAuthorityGrants(token, vid),
          api.listWeightProfiles(token, 'operator'),
          api.getActuals(token, vid),
        ]);
        setDashboard(dashRes);
        setGrants(grantsRes.grants);
        const activeG = grantsRes.grants.find((g) => !g.revokedAt) ?? grantsRes.grants[0];
        if (activeG && activeG.perEventCapCents !== null) {
          setCapInputDollars(String(Math.round(activeG.perEventCapCents / 100)));
        }
        setOpProfiles(wpRes.profiles);
        const matchOp = wpRes.profiles.find((p) => p.scopeId === vid) ?? wpRes.profiles[0] ?? null;
        setSelectedOpProfile(matchOp);
        setActualsHistory(actRes.actuals);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load Event Desk data.');
    }
  };

  useEffect(() => {
    const defaultVid = user.venueId ?? selectedVenueId;
    setSelectedVenueId(defaultVid);
    setTab(isVenueOrOps ? 'pipeline' : 'widget');
    loadAll(defaultVid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user.id]);

  const handleVenueChange = async (vid: string) => {
    setSelectedVenueId(vid);
    setForecastResult(null);
    await loadAll(vid);
  };

  const handleDeskChat = async (overrideMsg?: string) => {
    const text = (overrideMsg ?? deskChatInput).trim();
    if (!text) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.deskChat(token, { venueId: selectedVenueId, message: text, useLiveAi });
      if (!overrideMsg) setDeskChatInput('');
      setDeskMessages((prev) => [
        ...prev,
        { role: 'user', text },
        {
          role: 'assistant',
          text: prev.length === 0 ? `${res.openingDisclosure}\n\n${res.reply}` : res.reply,
          quoteSummary: res.instantQuote ? `${res.instantQuote.summary} · Total: ${formatCents(res.instantQuote.totalCents)} (Tax: ${res.instantQuote.taxStatus})` : undefined,
          citations: res.citations,
        },
      ]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Desk chat failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunForecast = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const res = await api.runForecast(token, {
        venueId: selectedVenueId,
        eventDate: forecastDate,
        daypart: forecastDaypart,
        headcount: Number(forecastHeadcount || 120),
        packagePriceCents: Math.round(Number(forecastPkgDollars || 92) * 100),
      });
      setForecastResult(res);
      setStatusMsg(`Forecast evaluated (${humanizeKey(res.forecast.teeSheetHorizonStatus)} · Recommendation: ${humanizeKey(res.quoteDecision.recommendation)}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Forecast evaluation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOpProfile = async () => {
    if (!selectedOpProfile) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.updateWeightProfile(token, selectedOpProfile.id, {
        criteria: selectedOpProfile.criteria,
        confirm: true,
      });
      setSelectedOpProfile(res.profile);
      setStatusMsg(`Operator Weight Profile "${res.profile.name}" saved v${res.profile.version} (sum = 100). Re-run forecast to inspect decision change.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Weight profile update failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordActuals = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.recordActuals(token, selectedVenueId, {
        eventDate: forecastDate,
        daypart: forecastDaypart,
        forecastRounds: forecastResult?.forecast.baseRounds ?? 116,
        actualRounds: Number(actRounds || 118),
        forecastRateCents: forecastResult?.forecast.realizedGreenFeeCents ?? 7400,
        actualRateCents: Math.round(Number(actRateDollars || 76) * 100),
        forecastAncillaryCents: 290000,
        actualAncillaryCents: 312000,
        forecastContributionCents: forecastResult?.forecast.displacedRegularDayContributionCents ?? 1003400,
        actualContributionCents: Math.round(Number(actContribDollars || 10240) * 100),
      });
      setActualsHistory(res.actualsHistory);
      setStatusMsg(`Actuals ingested & calibrated (${res.calibrationVersion}). Variance vs forecast: ${formatCents(res.varianceCents)}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Actuals ingestion failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateGrantCap = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const activeG = grants.find((g) => !g.revokedAt) ?? grants[0];
      await api.saveAuthorityGrant(token, {
        ...activeG,
        venueId: selectedVenueId,
        perEventCapCents: Math.round(Number(capInputDollars || 20000) * 100),
      });
      await loadAll(selectedVenueId);
      setStatusMsg(`Updated Authority Grant per-event cap to $${Number(capInputDollars).toLocaleString()} (TC-40).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Grant update failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeGrant = async (grantId: string) => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.revokeAuthorityGrant(token, grantId);
      await loadAll(selectedVenueId);
      setStatusMsg(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Revocation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleResource = async (resItem: Resource) => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.updateVenueResource(token, selectedVenueId, resItem.id, !resItem.available);
      await loadAll(selectedVenueId);
      const depNames = res.dependentResourcesAffected.map((d) => d.name).join(', ');
      setStatusMsg(
        `Resource "${res.resource.name}" marked ${res.resource.available ? 'Available' : 'Unavailable'}. ` +
          `Dependent resources affected: ${depNames || 'None'}. Proposals recomputed: ${res.recomputedProposalIds.length}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Resource update failed.');
    } finally {
      setBusy(false);
    }
  };

  const currentVenue = venues.find((v) => v.id === selectedVenueId);
  const filteredOpps: Opportunity[] = (dashboard?.opportunities ?? []).filter(
    (o) => oppStageFilter === 'all' || o.stage === oppStageFilter,
  );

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

      {/* Header & Venue Selector */}
      <div className="rounded-lg border border-[#E2E8F0] bg-white px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium uppercase tracking-wider text-[#1B4332]">
              Event Desk · Venue Representative Agent
            </div>
            <h1 className="font-display text-xl font-semibold text-[#0F172A]">
              {currentVenue?.name ?? 'Event Desk'}
            </h1>
            <p className="text-xs text-[#64748B]">
              {currentVenue ? `${humanizeKey(currentVenue.venueType ?? '')} · Pack: ${humanizeKey(currentVenue.packId ?? '')} · Merchant of Record: ${humanizeKey(currentVenue.merchantOfRecord ?? 'squeez')}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="desk-venue-select" className="sr-only">Select Venue</label>
            <select
              id="desk-venue-select"
              value={selectedVenueId}
              onChange={(e) => handleVenueChange(e.target.value)}
              className="rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm text-[#0F172A]"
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
                onClick={() => onQuickSwitchUser('ray@lantanasprings.com')}
                className="rounded-md bg-[#1B4332] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#143326]"
              >
                Switch to Ray Morrison (Venue GM)
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 border-t border-[#E2E8F0] pt-3" role="tablist">
          {(
            [
              ['widget', 'Front-Door Website Widget (ED-10)'],
              ['pipeline', 'Pipeline, Holds & Insights (ED-31)'],
              ['yield', 'Forward Yield, Forecast & Actuals (ED-45..52)'],
              ['grant_resources', 'Authority Grant, Resources & RAG'],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={`rounded-md px-3.5 py-2 text-sm font-medium ${
                tab === k ? 'bg-[#1B4332] text-white' : 'bg-[#F3F1EA] text-[#334155] hover:bg-[#E8E4D8]'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      {/* FRONT DOOR WEBSITE WIDGET */}
      {tab === 'widget' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-4 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#0F172A]">
                  Venue Website Event Desk Chat ({currentVenue?.name})
                </h2>
                <p className="text-xs text-[#64748B]">
                  Replaces flat "inquiry does not confirm" web forms with live instant package quoting & RAG policy Q&A (BR-10 / ED-10).
                </p>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-[#334155]">
                <input type="checkbox" checked={useLiveAi} onChange={(e) => setUseLiveAi(e.target.checked)} className="h-4 w-4 accent-[#1B4332]" />
                Live Gemini Phrasing
              </label>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedVenueId('driftwood_range');
                  api.deskChat(token, { venueId: 'driftwood_range', message: "Planning my son's 11th birthday party for 10 kids on Saturday afternoon. I'm his mom and they're 10 to 12.", useLiveAi }).then((res) => {
                    setDeskMessages([
                      { role: 'user', text: "Planning my son's 11th birthday party for 10 kids on Saturday afternoon. I'm his mom and they're 10 to 12." },
                      {
                        role: 'assistant',
                        text: `${res.openingDisclosure}\n\n${res.reply}`,
                        quoteSummary: res.instantQuote ? `${res.instantQuote.summary} · ${formatCents(res.instantQuote.totalCents)} before tax (Tax: ${res.instantQuote.taxStatus})` : undefined,
                        citations: res.citations,
                      },
                    ]);
                  });
                }}
                className="rounded border border-[#CBD5E1] bg-[#FAF9F5] px-2.5 py-1 text-xs font-medium hover:bg-[#F3F1EA]"
              >
                Scenario 8: Priya 10-Kid Party @ Driftwood ($480)
              </button>
              <button
                type="button"
                onClick={() => handleDeskChat('What is your cancellation refund policy and weather closure policy?')}
                className="rounded border border-[#CBD5E1] bg-[#FAF9F5] px-2.5 py-1 text-xs font-medium hover:bg-[#F3F1EA]"
              >
                Ask Policy RAG (Cancellation & Weather)
              </button>
            </div>

            <div className="max-h-96 space-y-3 overflow-y-auto">
              {deskMessages.length === 0 && (
                <div className="rounded bg-[#F3F1EA] p-3 text-sm text-[#334155]">
                  Hi, I'm the Event Desk for {currentVenue?.name}, an AI assistant working for the venue (TC-52). Ask about packages, dates, cancellation, or weather policy.
                </div>
              )}
              {deskMessages.map((m, i) => (
                <div key={i} className={`rounded-md px-4 py-3 text-sm ${m.role === 'user' ? 'ml-8 bg-[#0F172A] text-white' : 'mr-6 border border-[#E2E8F0] bg-[#FAF9F5] text-[#0F172A]'}`}>
                  <div className="whitespace-pre-wrap">{m.text}</div>
                  {m.quoteSummary && (
                    <div className="mt-2 rounded bg-white p-2 font-mono text-xs font-semibold text-[#1B4332] border border-[#BBF7D0]">
                      Instant Band Quote: {m.quoteSummary}
                    </div>
                  )}
                  {m.citations && m.citations.length > 0 && (
                    <div className="mt-2 border-t border-[#E2E8F0] pt-1.5 text-[11px] text-[#64748B]">
                      Sources: {m.citations.map((c) => c.title).join(' · ')}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleDeskChat();
              }}
              className="flex gap-2 border-t border-[#E2E8F0] pt-3"
            >
              <input
                aria-label="Ask Event Desk"
                type="text"
                value={deskChatInput}
                onChange={(e) => setDeskChatInput(e.target.value)}
                placeholder="Ask Event Desk for package pricing, availability, or policies..."
                className="flex-1 rounded-md border border-[#CBD5E1] px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={busy || !deskChatInput.trim()}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326]"
              >
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
                Ask
              </button>
            </form>
          </div>

          <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3 lg:col-span-5">
            <h3 className="font-display text-base font-semibold text-[#0F172A]">Published Packages & Source Conflicts (ED-38)</h3>
            {currentVenue?.packages?.map((pkg) => (
              <div key={pkg.key} className="rounded-md bg-[#FAF9F5] p-3 text-xs space-y-1">
                <div className="flex justify-between font-semibold text-[#0F172A]">
                  <span>{pkg.name} ({pkg.minHeadcount}–{pkg.maxHeadcount})</span>
                  <span className="font-mono">{formatCents(pkg.priceCents)} / {humanizeKey(pkg.priceUnit)}</span>
                </div>
                <div className="text-[#475569]">Inclusions: {pkg.inclusions.join(', ')}</div>
                <div className="text-[#64748B]">Effective from: {pkg.effectiveFrom}</div>
              </div>
            ))}
            {currentVenue?.publicPageConflicts && currentVenue.publicPageConflicts.length > 0 && (
              <div className="rounded-md border border-[#FCD34D] bg-[#FEF3C7] p-3 text-xs text-[#92400E]">
                <strong>Public Page Conflict Flagged (ED-38 / TC-72):</strong>
                {currentVenue.publicPageConflicts.map((c, idx) => (
                  <div key={idx} className="mt-1">
                    {c.field}: Public says "{c.publicValue}" ({c.publicSource}) vs Desk Config "{c.deskValue}" ({c.deskSource})
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* PIPELINE, HOLDS & CONVERSION INSIGHTS */}
      {tab === 'pipeline' && (
        !isVenueOrOps ? (
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-6 text-sm text-[#475569]">
            <ShieldAlert className="mb-2 h-5 w-5 text-[#B48A3E]" aria-hidden="true" />
            Internal venue pipeline, holds, and conversion insights require a Venue Role or Operations session. Use the top bar or click "Switch to Ray Morrison" above.
          </div>
        ) : (
          <div className="space-y-6">
            {dashboard && (
              <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setOppStageFilter('all')}
                  className="rounded-lg border border-[#E2E8F0] bg-white p-4 text-left hover:border-[#1B4332]"
                >
                  <div className="text-xs text-[#64748B]">Pipeline Value (Revenue 1st)</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">{formatCents(dashboard.kpis.pipelineValueCents)}</div>
                </button>
                <button
                  type="button"
                  onClick={() => setOppStageFilter('won')}
                  className="rounded-lg border border-[#E2E8F0] bg-white p-4 text-left hover:border-[#1B4332]"
                >
                  <div className="text-xs text-[#64748B]">Confirmed Revenue</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-[#1B4332] tabular-nums">{formatCents(dashboard.kpis.confirmedRevenueCents)}</div>
                </button>
                <button
                  type="button"
                  onClick={() => setOppStageFilter('all')}
                  className="rounded-lg border border-[#E2E8F0] bg-white p-4 text-left hover:border-[#1B4332]"
                >
                  <div className="text-xs text-[#64748B]">Open Opportunities (TC-46)</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">{dashboard.kpis.opportunityCount}</div>
                </button>
                <div className="rounded-lg border border-[#E2E8F0] bg-white p-4">
                  <div className="text-xs text-[#64748B]">Active Holds</div>
                  <div className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">{dashboard.kpis.activeHolds}</div>
                </div>
              </div>
            )}

            {/* Opportunities Table (ED-31, ED-41, TC-81) */}
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-[#0F172A]">
                  Venue Opportunities (Sorted by Revenue · Owner & Next Step Mandatory ED-41)
                </h2>
                <select
                  aria-label="Filter stage"
                  value={oppStageFilter}
                  onChange={(e) => setOppStageFilter(e.target.value)}
                  className="rounded border border-[#CBD5E1] px-2.5 py-1 text-xs"
                >
                  <option value="all">All Stages</option>
                  <option value="proposed">Proposed</option>
                  <option value="with_team">With Team</option>
                  <option value="won">Won</option>
                  <option value="lost">Lost</option>
                </select>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F3F1EA] uppercase text-[#475569]">
                    <tr>
                      <th className="px-3 py-2">Event / Organization</th>
                      <th className="px-3 py-2">Date</th>
                      <th className="px-3 py-2">Stage</th>
                      <th className="px-3 py-2">Owner</th>
                      <th className="px-3 py-2">Next Step & Due</th>
                      <th className="px-3 py-2 text-right">Est. Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F5F9]">
                    {filteredOpps.map((o) => (
                      <tr key={o.id}>
                        <td className="px-3 py-2 font-medium text-[#0F172A]">
                          {o.eventName}
                          <div className="text-[#64748B] font-normal">{o.organization} · {o.completenessPct}% complete</div>
                        </td>
                        <td className="px-3 py-2 font-mono">{formatShortDate(o.eventDate)}</td>
                        <td className="px-3 py-2 font-semibold">{humanizeKey(o.stage)}</td>
                        <td className="px-3 py-2 text-[#334155]">{o.owner}</td>
                        <td className="px-3 py-2 text-[#334155]">
                          {o.nextStep}
                          <div className="font-mono text-[11px] text-[#64748B]">Due: {formatDateTime(o.dueAt)}</div>
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">{formatCents(o.estimatedValueCents)}</td>
                      </tr>
                    ))}
                    {filteredOpps.length === 0 && (
                      <tr><td colSpan={6} className="px-3 py-4 text-center text-[#64748B]">No opportunities match the filter.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Holds & Conversion Insights */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3">
                <h3 className="font-display text-base font-semibold text-[#0F172A]">Inventory Holds (DT-4 / TC-37 / TC-38)</h3>
                <div className="space-y-2">
                  {holds.map((h) => (
                    <div key={h.id} className="flex items-center justify-between gap-2 rounded bg-[#FAF9F5] px-3 py-2 text-xs">
                      <div>
                        <div className="font-semibold text-[#0F172A]">
                          {formatShortDate(h.date)} ({humanizeKey(h.daypart)}) · Option #{h.optionNumber} · {humanizeKey(h.state)}
                        </div>
                        <div className="text-[#64748B]">{h.reason} · Exp: {formatDateTime(h.expiresAt)}</div>
                      </div>
                      {(h.state === 'active' || h.state === 'extended') && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            await api.releaseHold(token, h.id, 'operator_released');
                            await loadAll(selectedVenueId);
                            setStatusMsg(`Released hold ${h.id}; 2nd option (if queued) promoted automatically.`);
                          }}
                          className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium hover:bg-[#F3F1EA]"
                        >
                          Release Hold
                        </button>
                      )}
                    </div>
                  ))}
                  {holds.length === 0 && <p className="text-xs text-[#64748B]">No holds for this venue.</p>}
                </div>
              </div>

              <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3">
                <h3 className="font-display text-base font-semibold text-[#0F172A]">Conversion Insights (ED-39 / ED-42 / TC-82)</h3>
                <div className="space-y-2.5">
                  {dashboard?.conversionInsights.map((ins) => (
                    <div key={ins.id} className="rounded bg-[#FAF9F5] p-3 text-xs space-y-1">
                      <div className="font-semibold text-[#0F172A]">{ins.title} ({ins.evidenceCount} opportunities)</div>
                      <div className="text-[#475569]">Recommended Next Step: {ins.suggestedNextStep}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )
      )}

      {/* FORWARD YIELD, FORECAST & OPERATOR WEIGHTS */}
      {tab === 'yield' && (
        !isVenueOrOps ? (
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-6 text-sm text-[#475569]">
            <Lock className="mb-2 h-5 w-5 text-[#991B1B]" aria-hidden="true" />
            Operator Weight Profiles, forward demand forecasts, and opportunity-cost margins are private to the venue (BR-56). Switch to Ray Morrison or Operations to inspect Yield Workbench.
          </div>
        ) : (
          <div className="space-y-6">
            {/* Forecast & Opportunity Cost Evaluation (DT-3C..DT-3E) */}
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#0F172A]">
                      Forward Demand Forecast & Opportunity-Cost Workbench (BR-57..59 / DT-3C..3E)
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      Evaluates dates inside or beyond live tee-sheet horizon, displaced regular-day contribution, margin of safety, and multi-structure alternatives.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setForecastDate('2028-02-12'); // Beyond horizon Saturday
                      setForecastDaypart('morning');
                      setForecastHeadcount('120');
                      setForecastPkgDollars('92');
                    }}
                    className="rounded border border-[#CBD5E1] bg-[#FAF9F5] px-2.5 py-1 text-xs font-medium hover:bg-[#F3F1EA]"
                  >
                    Preset: Beyond-Horizon Sat (DT-3E -$1,224 Gap)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setForecastDate('2028-02-10'); // Beyond horizon Thursday shoulder
                      setForecastDaypart('morning');
                      setForecastHeadcount('120');
                      setForecastPkgDollars('92');
                    }}
                    className="rounded border border-[#CBD5E1] bg-[#FAF9F5] px-2.5 py-1 text-xs font-medium hover:bg-[#F3F1EA]"
                  >
                    Preset: Thursday Shoulder Acceptance
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                <div>
                  <label htmlFor="fc-date" className="block text-xs font-medium text-[#475569]">Event Date</label>
                  <input id="fc-date" type="date" value={forecastDate} onChange={(e) => setForecastDate(e.target.value)} className="mt-1 w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-sm font-mono" />
                </div>
                <div>
                  <label htmlFor="fc-dp" className="block text-xs font-medium text-[#475569]">Daypart</label>
                  <select id="fc-dp" value={forecastDaypart} onChange={(e) => setForecastDaypart(e.target.value)} className="mt-1 w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-sm">
                    <option value="morning">Morning</option>
                    <option value="afternoon">Afternoon</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="fc-hc" className="block text-xs font-medium text-[#475569]">Players</label>
                  <input id="fc-hc" type="number" value={forecastHeadcount} onChange={(e) => setForecastHeadcount(e.target.value)} className="mt-1 w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono text-sm" />
                </div>
                <div>
                  <label htmlFor="fc-pkg" className="block text-xs font-medium text-[#475569]">Package Price ($)</label>
                  <input id="fc-pkg" type="number" value={forecastPkgDollars} onChange={(e) => setForecastPkgDollars(e.target.value)} className="mt-1 w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono text-sm" />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRunForecast}
                    className="w-full rounded-md bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326]"
                  >
                    Evaluate Yield
                  </button>
                </div>
              </div>

              {forecastResult && (
                <div className="space-y-4 border-t border-[#E2E8F0] pt-4">
                  <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                    <div className="rounded bg-[#FAF9F5] p-3">
                      <div className="text-[11px] text-[#64748B]">Horizon & Confidence</div>
                      <div className="mt-0.5 text-xs font-semibold text-[#0F172A]">
                        {humanizeKey(forecastResult.forecast.teeSheetHorizonStatus)} · {humanizeKey(forecastResult.forecast.confidence)}
                      </div>
                      <div className="font-mono text-[11px] text-[#64748B]">
                        L/B/H Rounds: {forecastResult.forecast.lowRounds}/{forecastResult.forecast.baseRounds}/{forecastResult.forecast.highRounds}
                      </div>
                    </div>
                    <div className="rounded bg-[#FAF9F5] p-3">
                      <div className="text-[11px] text-[#64748B]">Displaced Reg. Contribution</div>
                      <div className="mt-0.5 font-mono text-base font-bold text-[#0F172A] tabular-nums">
                        {formatCents(forecastResult.quoteDecision.displacedRegularDayContributionCents)}
                      </div>
                    </div>
                    <div className="rounded bg-[#FAF9F5] p-3">
                      <div className="text-[11px] text-[#64748B]">Event Contribution</div>
                      <div className="mt-0.5 font-mono text-base font-bold text-[#0F172A] tabular-nums">
                        {formatCents(forecastResult.quoteDecision.eventContributionCents)}
                      </div>
                    </div>
                    <div className="rounded bg-[#FAF9F5] p-3">
                      <div className="text-[11px] text-[#64748B]">Opportunity-Cost Gap</div>
                      <div className={`mt-0.5 font-mono text-base font-bold tabular-nums ${forecastResult.quoteDecision.opportunityCostGapCents >= 0 ? 'text-[#1B4332]' : 'text-[#991B1B]'}`}>
                        {formatCents(forecastResult.quoteDecision.opportunityCostGapCents)}
                      </div>
                      <div className="font-mono text-[11px] text-[#64748B]">MoS: {forecastResult.quoteDecision.marginOfSafetyPct}%</div>
                    </div>
                    <div className="rounded bg-[#FAF9F5] p-3">
                      <div className="text-[11px] text-[#64748B]">Desk Move (ED-49)</div>
                      <div className="mt-0.5 text-sm font-bold text-[#1B4332]">
                        {humanizeKey(forecastResult.quoteDecision.recommendation)}
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        {forecastResult.quoteDecision.humanApprovalRequired ? 'Human Approver Required' : 'Inside Autonomy Thresholds'}
                      </div>
                    </div>
                  </div>

                  {/* Multi-Structure Comparison (ED-51 / TC-99) */}
                  {forecastResult.quoteDecision.scenarioComparisons && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#F3F1EA] uppercase text-[#475569]">
                          <tr>
                            <th className="px-3 py-2">Structure (ED-51)</th>
                            <th className="px-3 py-2">Date</th>
                            <th className="px-3 py-2 text-right">Event Contrib</th>
                            <th className="px-3 py-2 text-right">Displaced Contrib</th>
                            <th className="px-3 py-2 text-right">Opp-Cost Gap</th>
                            <th className="px-3 py-2 text-right">Mutual Utility</th>
                            <th className="px-3 py-2">Trade-off</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F5F9]">
                          {forecastResult.quoteDecision.scenarioComparisons.map((sc, i) => (
                            <tr key={i}>
                              <td className="px-3 py-2 font-semibold text-[#0F172A]">{sc.structure}</td>
                              <td className="px-3 py-2 font-mono">{formatShortDate(sc.date)}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{formatCents(sc.eventContributionCents)}</td>
                              <td className="px-3 py-2 text-right font-mono tabular-nums">{formatCents(sc.displacedContributionCents)}</td>
                              <td className={`px-3 py-2 text-right font-mono font-semibold tabular-nums ${sc.gapCents >= 0 ? 'text-[#1B4332]' : 'text-[#991B1B]'}`}>
                                {formatCents(sc.gapCents)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono">{sc.mutualUtilityScore}</td>
                              <td className="px-3 py-2 text-[#475569]">{sc.tradeOffNote}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Operator Weight Profile + Post-Event Actuals Calibration */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#0F172A]">Operator Weight Profile (Private · BR-56 / TC-93)</h3>
                    <p className="text-xs text-[#64748B]">Never exposed to organizers (403 blocked on organizer roles).</p>
                  </div>
                  <select
                    aria-label="Operator profile preset"
                    value={selectedOpProfile?.id ?? ''}
                    onChange={(e) => {
                      const found = opProfiles.find((p) => p.id === e.target.value);
                      if (found) setSelectedOpProfile(found);
                    }}
                    className="rounded border border-[#CBD5E1] px-2.5 py-1 text-xs"
                  >
                    {opProfiles.map((p) => (
                      <option key={p.id} value={p.id}>{p.name} (v{p.version})</option>
                    ))}
                  </select>
                </div>
                {selectedOpProfile && (
                  <>
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {selectedOpProfile.criteria.map((c, idx) => (
                        <div key={c.key} className="flex items-center gap-3 text-xs">
                          <span className="w-48 truncate font-medium text-[#334155]">{c.label}</span>
                          <input
                            aria-label={`${c.label} operator weight`}
                            type="range"
                            min={0}
                            max={60}
                            value={c.weight}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setSelectedOpProfile((prev) =>
                                prev ? { ...prev, criteria: prev.criteria.map((item, i) => (i === idx ? { ...item, weight: val } : item)) } : prev,
                              );
                            }}
                            className="flex-1 accent-[#1B4332]"
                          />
                          <span className="w-10 text-right font-mono">{c.weight}%</span>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSaveOpProfile}
                      className="rounded bg-[#1B4332] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#143326]"
                    >
                      Save & Normalize Operator Weights (Sum = 100)
                    </button>
                  </>
                )}
              </div>

              <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                  <h3 className="font-display text-base font-semibold text-[#0F172A]">Post-Event Actuals Calibration (BR-60 / ED-52 / TC-100)</h3>
                </div>
                <p className="text-xs text-[#64748B]">Records actual rounds, realized rate, and contribution to calibrate forward forecasts without rewriting historical decisions.</p>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor="act-r" className="block text-[11px] text-[#64748B]">Actual Rounds</label>
                    <input id="act-r" type="number" value={actRounds} onChange={(e) => setActRounds(e.target.value)} className="w-full rounded border border-[#CBD5E1] px-2 py-1 font-mono text-xs" />
                  </div>
                  <div>
                    <label htmlFor="act-rate" className="block text-[11px] text-[#64748B]">Realized Rate ($)</label>
                    <input id="act-rate" type="number" value={actRateDollars} onChange={(e) => setActRateDollars(e.target.value)} className="w-full rounded border border-[#CBD5E1] px-2 py-1 font-mono text-xs" />
                  </div>
                  <div>
                    <label htmlFor="act-con" className="block text-[11px] text-[#64748B]">Actual Contrib ($)</label>
                    <input id="act-con" type="number" value={actContribDollars} onChange={(e) => setActContribDollars(e.target.value)} className="w-full rounded border border-[#CBD5E1] px-2 py-1 font-mono text-xs" />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRecordActuals}
                  className="rounded bg-[#0F172A] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1E293B]"
                >
                  Record Actuals & Generate Calibration Version
                </button>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pt-1">
                  {actualsHistory.map((row, idx) => (
                    <div key={idx} className="flex justify-between rounded bg-[#FAF9F5] px-3 py-1.5 text-xs">
                      <span>{String(row.event_date)} · Cal: <strong className="font-mono">{String(row.calibration_version)}</strong></span>
                      <span className="font-mono">Variance: {formatCents(Number(row.variance_cents))}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )
      )}

      {/* AUTHORITY GRANT, RESOURCES & KNOWLEDGE RAG */}
      {tab === 'grant_resources' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Authority Grant */}
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-[#0F172A]">
                  Authority Grant & Autonomy Guardrails (SC-09 / DT-8 / TC-31 / TC-40)
                </h2>
              </div>
              {!isVenueOrOps ? (
                <p className="text-xs text-[#64748B]">Authority grants and price floors are private to the venue operator (BR-27).</p>
              ) : grants.length === 0 ? (
                <p className="text-xs text-[#991B1B]">
                  No signed Authority Grant exists for this venue (TC-34: Desk proposes within rules, never auto-signs without a grant and cap).
                </p>
              ) : (
                grants.map((g) => (
                  <div key={g.id} className="rounded-md border border-[#E2E8F0] bg-[#FAF9F5] p-3.5 text-xs space-y-2">
                    <div className="flex justify-between font-semibold text-[#0F172A]">
                      <span>Grant {g.id} (Granted by {g.grantedBy})</span>
                      <span className={g.revokedAt ? 'text-[#991B1B]' : 'text-[#1B4332]'}>
                        {g.revokedAt ? `Revoked ${formatDateTime(g.revokedAt)}` : 'Active & Signed'}
                      </span>
                    </div>
                    <div>
                      Per-Event Cap: <strong className="font-mono">{g.perEventCapCents ? formatCents(g.perEventCapCents) : 'Not set (No Default Cap)'}</strong> · Concession Budget: <strong>{g.concessionBudgetPct}%</strong> · Excluded Dayparts: <strong>{g.excludedDayparts.join(', ') || 'None'}</strong>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <label htmlFor="cap-input" className="text-[11px] text-[#64748B]">Cap ($):</label>
                      <input
                        id="cap-input"
                        type="number"
                        value={capInputDollars}
                        onChange={(e) => setCapInputDollars(e.target.value)}
                        className="w-24 rounded border border-[#CBD5E1] bg-white px-2 py-1 font-mono text-xs"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleUpdateGrantCap}
                        className="rounded bg-[#0F172A] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#1E293B]"
                      >
                        Update Cap (Test $10,000 Scenario 6)
                      </button>
                      {!g.revokedAt && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRevokeGrant(g.id)}
                          className="rounded border border-[#FCA5A5] bg-white px-2.5 py-1 text-xs font-medium text-[#991B1B] hover:bg-[#FEF2F2]"
                        >
                          Revoke Grant Now (TC-31)
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Resort & Venue Resources (ED-43 / ED-44 / TC-84) */}
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-[#0F172A]">
                  Linked Venue Resources (ED-43 / ED-44 / TC-84)
                </h2>
              </div>
              <p className="text-xs text-[#64748B]">
                Mark a space unavailable (e.g., Palmetto Ballroom) to trigger dependency tracking and recompute open proposals automatically.
              </p>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {resources.map((r) => (
                  <div key={r.id} className="flex items-center justify-between gap-2 rounded bg-[#FAF9F5] px-3 py-2 text-xs">
                    <div>
                      <div className="font-semibold text-[#0F172A]">
                        {r.name} ({humanizeKey(r.type)})
                      </div>
                      <div className="text-[#64748B]">
                        {r.dependsOnResourceId ? `Depends on: ${r.dependsOnResourceId} · ` : ''}Status: <strong>{r.available ? 'Available' : 'Unavailable'}</strong>
                      </div>
                    </div>
                    {isVenueOrOps && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleResource(r)}
                        className={`rounded px-2.5 py-1 text-xs font-medium ${
                          r.available
                            ? 'border border-[#CBD5E1] bg-white text-[#0F172A] hover:bg-[#FEF2F2]'
                            : 'bg-[#1B4332] text-white'
                        }`}
                      >
                        {r.available ? 'Mark Unavailable' : 'Restore Available'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Local RAG Knowledge Base */}
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-4">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-[#0F172A]">
                Venue Knowledge Base (Local SQLite RAG · {docs.length} Documents)
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    aria-label="Search venue knowledge base"
                    type="text"
                    value={ragQuery}
                    onChange={(e) => setRagQuery(e.target.value)}
                    className="flex-1 rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await api.searchKnowledge(token, ragQuery, selectedVenueId, 4);
                      setRagHits(res.hits);
                    }}
                    className="rounded bg-[#0F172A] px-3 py-1.5 text-xs font-medium text-white"
                  >
                    Search Chunks
                  </button>
                </div>
                {ragHits.map((h, i) => (
                  <div key={i} className="rounded bg-[#FAF9F5] p-2.5 text-xs">
                    <div className="font-semibold text-[#1B4332]">{h.title} (Score: {h.score.toFixed(2)})</div>
                    <div className="mt-1 text-[#334155]">{h.snippet}</div>
                  </div>
                ))}
                <div className="space-y-1.5 pt-2">
                  {docs.map((d) => (
                    <div key={d.id} className="flex items-center justify-between rounded border border-[#E2E8F0] px-3 py-1.5 text-xs">
                      <span><strong>{d.title}</strong> ({d.docType} · {d.chunkCount} chunks)</span>
                      <span className="text-[#64748B]">{d.filename}</span>
                    </div>
                  ))}
                </div>
              </div>

              {isVenueOrOps && (
                <div className="rounded-md bg-[#FAF9F5] p-4 space-y-2">
                  <div className="text-xs font-semibold text-[#0F172A]">Upload Policy / FAQ Document for Venue RAG</div>
                  <input
                    aria-label="Document title"
                    type="text"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="Document title (e.g., 2027 Rain & Lightning Policy)"
                    className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                  />
                  <textarea
                    aria-label="Document content"
                    rows={3}
                    value={docContent}
                    onChange={(e) => setDocContent(e.target.value)}
                    placeholder="Paste policy text to index..."
                    className="w-full rounded border border-[#CBD5E1] bg-white p-2 text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy || !docTitle.trim() || !docContent.trim()}
                    onClick={async () => {
                      await api.uploadKnowledgeDoc(token, {
                        venueId: selectedVenueId,
                        title: docTitle,
                        docType: 'policy',
                        content: docContent,
                      });
                      setDocTitle('');
                      setDocContent('');
                      await loadAll(selectedVenueId);
                      setStatusMsg('Uploaded & chunked policy document into venue knowledge base.');
                    }}
                    className="rounded bg-[#1B4332] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-50"
                  >
                    Index Document
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
