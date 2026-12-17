import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Download,
  Lightbulb,
  TrendingUp,
} from 'lucide-react';
import type {
  Brief,
  DemandForecast,
  DemoUser,
  EventOrder,
  Opportunity,
  QuoteDecision,
  VenueConfig,
} from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { downloadCsv, formatCents, formatShortDate, humanizeKey } from '../lib/format.ts';

interface Props {
  token: string;
  user: DemoUser;
  users: DemoUser[];
  onSwitchUser: (email: string) => void;
}

export const ReportsPage: React.FC<Props> = ({ token, user, users, onSwitchUser }) => {
  const isVenueOrOps =
    user.role === 'venue_sales' ||
    user.role === 'venue_gm' ||
    user.role === 'venue_coordinator' ||
    user.role === 'venue_finance' ||
    user.role === 'parent_operator' ||
    user.role === 'squeez_ops' ||
    user.role === 'admin';

  const [venues, setVenues] = useState<Partial<VenueConfig>[]>([]);
  const [dashboard, setDashboard] = useState<Awaited<ReturnType<typeof api.getVenueDashboard>> | null>(null);
  const [orders, setOrders] = useState<EventOrder[]>([]);
  const [briefs, setBriefs] = useState<Brief[]>([]);

  // Forecast tool state
  const [forecastVenueId, setForecastVenueId] = useState(user.venueId ?? 'lantana_springs');
  const [forecastDate, setForecastDate] = useState('2027-10-16');
  const [forecastDaypart, setForecastDaypart] = useState('morning');
  const [forecastHeadcount, setForecastHeadcount] = useState('120');
  const [forecastPackageDollars, setForecastPackageDollars] = useState('92');
  const [forecastResult, setForecastResult] = useState<{
    forecast: DemandForecast;
    quoteDecision: QuoteDecision;
  } | null>(null);

  const [actuals, setActuals] = useState<Array<Record<string, unknown>>>([]);
  const [showActuals, setShowActuals] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadReports = async () => {
    setErrorMsg(null);
    try {
      const [vRes, oRes] = await Promise.all([
        api.listVenues(token),
        api.listOrders(token).catch(() => ({ orders: [] as EventOrder[] })),
      ]);
      setVenues(vRes.venues.filter((v) => v.networkStatus === 'desk'));
      setOrders(oRes.orders ?? []);

      if (isVenueOrOps) {
        const [dashRes, actRes] = await Promise.all([
          api.getVenueDashboard(token, user.venueId),
          api.getActuals(token, user.venueId ?? forecastVenueId).catch(() => ({ actuals: [] })),
        ]);
        setDashboard(dashRes);
        setActuals(actRes.actuals ?? []);
      } else {
        setDashboard(null);
        const bRes = await api.listBriefs(token).catch(() => ({ briefs: [] as Brief[] }));
        setBriefs(bRes.briefs ?? []);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load reports.');
    }
  };

  useEffect(() => {
    if (user.venueId) setForecastVenueId(user.venueId);
    void loadReports();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user.id]);

  const handleRunForecast = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.runForecast(token, {
        venueId: forecastVenueId,
        eventDate: forecastDate,
        daypart: forecastDaypart,
        headcount: Number(forecastHeadcount) || 120,
        packagePriceCents: Math.round((Number(forecastPackageDollars) || 92) * 100),
      });
      setForecastResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to calculate date yield.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportPipeline = () => {
    if (!dashboard) return;
    downloadCsv(
      'teetalk-venue-pipeline.csv',
      ['Organization', 'Event', 'Venue', 'Date', 'Stage', 'Estimated Value', 'Next Step'],
      dashboard.opportunities.map((o: Opportunity) => [
        o.organization,
        o.eventName,
        o.venueName,
        o.eventDate,
        humanizeKey(o.stage),
        (o.estimatedValueCents / 100).toFixed(2),
        o.nextStep,
      ]),
    );
  };

  const gmDemo = users.find((u) => u.role === 'venue_gm');
  const opsDemo = users.find((u) => u.role === 'squeez_ops');

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          {errorMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0F172A]">Reports & Business Insights</h1>
          <p className="text-sm text-[#475569] mt-1">
            Track event revenue pipeline, conversion opportunities, and future tee-sheet yield performance.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!isVenueOrOps && gmDemo && (
            <button
              type="button"
              onClick={() => onSwitchUser(gmDemo.email)}
              className="rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143326]"
            >
              View Venue Revenue Insights ({gmDemo.firstName})
            </button>
          )}
          {isVenueOrOps && dashboard && (
            <button
              type="button"
              onClick={handleExportPipeline}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
          )}
        </div>
      </div>

      {isVenueOrOps && dashboard ? (
        <>
          {/* KPI Row */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
              <div className="text-xs font-medium text-[#64748B]">Active Pipeline Value</div>
              <div className="font-mono text-2xl font-bold text-[#0F172A] mt-2 tabular-nums">
                {formatCents(dashboard.kpis.pipelineValueCents)}
              </div>
              <div className="text-xs text-[#64748B] mt-1">Across open event requests</div>
            </div>
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
              <div className="text-xs font-medium text-[#64748B]">Confirmed Event Revenue</div>
              <div className="font-mono text-2xl font-bold text-[#1B4332] mt-2 tabular-nums">
                {formatCents(dashboard.kpis.confirmedRevenueCents)}
              </div>
              <div className="text-xs text-[#64748B] mt-1">Signed & deposited agreements</div>
            </div>
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
              <div className="text-xs font-medium text-[#64748B]">Open Inquiries</div>
              <div className="font-mono text-2xl font-bold text-[#0F172A] mt-2 tabular-nums">
                {dashboard.kpis.opportunityCount}
              </div>
              <div className="text-xs text-[#64748B] mt-1">Sorted by revenue priority</div>
            </div>
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
              <div className="text-xs font-medium text-[#64748B]">Active Date Holds</div>
              <div className="font-mono text-2xl font-bold text-[#8C6823] mt-2 tabular-nums">
                {dashboard.kpis.activeHolds}
              </div>
              <div className="text-xs text-[#64748B] mt-1">Auto-expiring inventory blocks</div>
            </div>
          </div>

          {/* Revenue Pipeline Table */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-[#0F172A]">
                  Event Revenue Pipeline (Highest Value First)
                </h2>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF9F5] text-[#64748B] border-b border-[#E2E8F0]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Event & Organization</th>
                    <th className="px-4 py-3 font-medium">Venue</th>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3 font-medium">Stage</th>
                    <th className="px-4 py-3 font-medium">Owner & Next Step</th>
                    <th className="px-4 py-3 font-medium text-right">Est. Revenue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {dashboard.opportunities.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-[#64748B]">
                        No venue inquiries recorded yet.
                      </td>
                    </tr>
                  ) : (
                    dashboard.opportunities.map((o) => (
                      <tr key={o.id} className="hover:bg-[#FAF9F5]">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-[#0F172A]">{o.eventName}</div>
                          <div className="text-[#64748B]">{o.organization}</div>
                        </td>
                        <td className="px-4 py-3 text-[#334155]">{o.venueName}</td>
                        <td className="px-4 py-3 text-[#334155]">{formatShortDate(o.eventDate)}</td>
                        <td className="px-4 py-3">
                          <span className="rounded bg-[#F1F5F9] px-2 py-0.5 font-medium text-[#334155]">
                            {humanizeKey(o.stage)}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-[#0F172A]">{o.owner}</div>
                          <div className="text-[#64748B]">{o.nextStep}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-[#0F172A] tabular-nums">
                          {formatCents(o.estimatedValueCents)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Conversion Insights */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Lightbulb className="h-4 w-4 text-[#B48A3E]" aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-[#0F172A]">
                Conversion Insights & Recommended Next Steps
              </h2>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {dashboard.conversionInsights.map((ins) => (
                <div key={ins.id} className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-4 space-y-1.5">
                  <div className="text-sm font-semibold text-[#0F172A]">{ins.title}</div>
                  <div className="text-xs text-[#475569]">{ins.suggestedNextStep}</div>
                  <div className="text-[11px] text-[#64748B]">Based on {ins.evidenceCount} recent event request(s)</div>
                </div>
              ))}
            </div>
          </div>

          {/* Future Date Yield & Opportunity Cost */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
                <div>
                  <h2 className="font-display text-base font-semibold text-[#0F172A]">
                    Future Date Yield & Displacement Analysis
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    Evaluate whether accepting a large outing beats expected regular-day tee-sheet revenue on dates beyond your live booking window.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-5 items-end">
              <div>
                <label htmlFor="fc-venue" className="block text-xs font-medium text-[#475569] mb-1">Venue</label>
                <select
                  id="fc-venue"
                  value={forecastVenueId}
                  onChange={(e) => setForecastVenueId(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
                >
                  {venues.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="fc-date" className="block text-xs font-medium text-[#475569] mb-1">Future Date</label>
                <input
                  id="fc-date"
                  type="date"
                  value={forecastDate}
                  onChange={(e) => setForecastDate(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="fc-daypart" className="block text-xs font-medium text-[#475569] mb-1">Daypart</label>
                <select
                  id="fc-daypart"
                  value={forecastDaypart}
                  onChange={(e) => setForecastDaypart(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
                >
                  <option value="morning">Morning</option>
                  <option value="afternoon">Afternoon</option>
                </select>
              </div>
              <div>
                <label htmlFor="fc-rate" className="block text-xs font-medium text-[#475569] mb-1">Package ($ / golfer)</label>
                <input
                  id="fc-rate"
                  type="number"
                  value={forecastPackageDollars}
                  onChange={(e) => setForecastPackageDollars(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRunForecast}
                  className="w-full rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-semibold text-white hover:bg-[#143326] disabled:opacity-50"
                >
                  Calculate Yield
                </button>
              </div>
            </div>

            {forecastResult && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-4 pt-2 border-t border-[#E2E8F0]">
                <div className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-3.5">
                  <div className="text-[11px] uppercase tracking-wide text-[#64748B]">Event Contribution</div>
                  <div className="font-mono text-lg font-bold text-[#0F172A] mt-1 tabular-nums">
                    {formatCents(forecastResult.quoteDecision.eventContributionCents)}
                  </div>
                  <div className="text-[11px] text-[#64748B] mt-0.5">
                    {forecastHeadcount} golfers + ancillaries - costs
                  </div>
                </div>
                <div className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-3.5">
                  <div className="text-[11px] uppercase tracking-wide text-[#64748B]">Displaced Regular Day</div>
                  <div className="font-mono text-lg font-bold text-[#0F172A] mt-1 tabular-nums">
                    {formatCents(forecastResult.quoteDecision.displacedRegularDayContributionCents)}
                  </div>
                  <div className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                    Forecast {forecastResult.forecast.lowRounds} / {forecastResult.forecast.baseRounds} / {forecastResult.forecast.highRounds} rounds
                  </div>
                </div>
                <div className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-3.5">
                  <div className="text-[11px] uppercase tracking-wide text-[#64748B]">Opportunity-Cost Gap</div>
                  <div
                    className={`font-mono text-lg font-bold mt-1 tabular-nums ${
                      forecastResult.quoteDecision.opportunityCostGapCents >= 0 ? 'text-[#1B4332]' : 'text-[#991B1B]'
                    }`}
                  >
                    {formatCents(forecastResult.quoteDecision.opportunityCostGapCents)}
                  </div>
                  <div className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                    Margin of safety: {forecastResult.quoteDecision.marginOfSafetyPct}%
                  </div>
                </div>
                <div className="rounded-lg bg-[#FDF8EE] border border-[#B48A3E]/35 p-3.5">
                  <div className="text-[11px] uppercase tracking-wide text-[#8C6823]">Recommended Action</div>
                  <div className="font-display text-base font-bold text-[#0F172A] mt-1">
                    {humanizeKey(forecastResult.quoteDecision.recommendation)}
                  </div>
                  <div className="text-[11px] text-[#64748B] mt-0.5">
                    Confidence: {humanizeKey(forecastResult.forecast.confidence)}
                  </div>
                </div>
              </div>
            )}

            {/* Actuals backtest drawer */}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowActuals((v) => !v)}
                className="text-xs font-semibold text-[#1B4332] hover:underline"
              >
                {showActuals ? 'Hide Post-Event Calibration History' : `View Post-Event Forecast Calibration (${actuals.length})`}
              </button>
              {showActuals && (
                <div className="mt-3 text-xs text-[#475569] space-y-1.5">
                  {actuals.length === 0 ? (
                    <p>No post-event actuals recorded yet.</p>
                  ) : (
                    actuals.map((row, idx) => (
                      <div key={idx} className="rounded bg-[#FAF9F5] p-2.5 flex justify-between">
                        <span>{String(row.event_date)} ({String(row.daypart)}) · Calibration {String(row.calibration_version)}</span>
                        <span className="font-mono font-semibold tabular-nums">
                          Variance: {formatCents(Number(row.variance_cents ?? 0))}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        /* Organizer View on Reports */
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
              <div className="text-xs font-medium text-[#64748B]">Your Planned Events</div>
              <div className="font-mono text-2xl font-bold text-[#0F172A] mt-2 tabular-nums">{briefs.length}</div>
            </div>
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
              <div className="text-xs font-medium text-[#64748B]">Active Event Agreements</div>
              <div className="font-mono text-2xl font-bold text-[#1B4332] mt-2 tabular-nums">{orders.length}</div>
            </div>
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
              <div className="text-xs font-medium text-[#64748B]">Committed Spend (All In)</div>
              <div className="font-mono text-2xl font-bold text-[#0F172A] mt-2 tabular-nums">
                {formatCents(orders.reduce((s, o) => s + o.proposalSnapshot.allInTotalCents, 0))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[#0F172A]">
                Want to preview the Venue GM Revenue & Yield Report?
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Venue pipeline, conversion diagnostics, and forward tee-sheet displacement reports are private to golf course operators and operations leads.
              </p>
            </div>
            <div className="flex gap-2">
              {gmDemo && (
                <button
                  type="button"
                  onClick={() => onSwitchUser(gmDemo.email)}
                  className="rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143326]"
                >
                  Switch to Course GM ({gmDemo.firstName})
                </button>
              )}
              {opsDemo && (
                <button
                  type="button"
                  onClick={() => onSwitchUser(opsDemo.email)}
                  className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#0F172A]"
                >
                  Switch to Operations
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
