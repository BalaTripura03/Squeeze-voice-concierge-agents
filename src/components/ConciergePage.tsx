import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  CheckCircle2,
  Lock,
  Scale,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { Brief, DemoUser, DoorType } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatCents, humanizeKey } from '../lib/format.ts';
import { VoiceAgentStage } from './VoiceAgentStage.tsx';
import type { NavSection } from './HomeDashboard.tsx';

interface Props {
  token: string;
  user: DemoUser;
  activeBriefId: string | null;
  onSelectBriefId: (id: string) => void;
  onSwitchUser: (email: string) => void;
  onNavigate: (section: NavSection) => void;
  onRefreshGlobal: () => void;
}

export const ConciergePage: React.FC<Props> = ({
  token,
  user,
  activeBriefId,
  onSelectBriefId,
  onSwitchUser,
  onNavigate,
  onRefreshGlobal,
}) => {
  const isOrganizer =
    user.role === 'organizer' ||
    user.role === 'organizer_approver' ||
    user.role === 'squeez_ops' ||
    user.role === 'admin';

  const [scenarios, setScenarios] = useState<
    Array<{ id: string; label: string; subtitle: string; briefId?: string; messages: string[] }>
  >([]);
  const [briefs, setBriefs] = useState<Brief[]>([]);
  const [activeBrief, setActiveBrief] = useState<Brief | null>(null);
  const [messages, setMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string; at: string }>>([]);
  const [useLiveAi, setUseLiveAi] = useState(false);
  const [doorDoor] = useState<DoorType>('white_label');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<{
    legalFlag?: string;
    youthSafetyNotice?: string;
    inferredWeightHint?: string;
  }>({});

  // Verification & Charity
  const [verifyCode, setVerifyCode] = useState('123456');
  const [charityName, setCharityName] = useState('Tampa Youth Mentoring Foundation');
  const [charityEin, setCharityEin] = useState('59-3847291');

  // Simple Budget Calculator toggle
  const [showCalculator, setShowCalculator] = useState(false);
  const [directCostDollars, setDirectCostDollars] = useState('110');
  const [contribDollars, setContribDollars] = useState('40');
  const [fixedCostsDollars, setFixedCostsDollars] = useState('8000');
  const [sponsorshipDollars, setSponsorshipDollars] = useState('3000');
  const [costPerGolferDollars, setCostPerGolferDollars] = useState('90');
  const [mathResult, setMathResult] = useState<Awaited<ReturnType<typeof api.computeMath>> | null>(null);

  const loadBriefDetail = async (id: string) => {
    const res = await api.getBrief(token, id);
    setActiveBrief(res.brief);
    setMessages(res.messages);
    setCharityName(res.brief.charity?.legalName || res.brief.organizerContact.organization);
    setCharityEin(res.brief.charity?.ein || '59-3847291');
    onSelectBriefId(res.brief.id);
  };

  const loadAll = async () => {
    if (!isOrganizer) return;
    try {
      const [scenRes, briefsRes] = await Promise.all([
        api.getScenarios(token),
        api.listBriefs(token),
      ]);
      setScenarios(scenRes.scenarios);
      setBriefs(briefsRes.briefs);
      const chosen =
        (activeBriefId && briefsRes.briefs.find((b) => b.id === activeBriefId)) ||
        briefsRes.briefs[0] ||
        null;
      if (chosen) {
        await loadBriefDetail(chosen.id);
      } else {
        setActiveBrief(null);
        setMessages([]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Concierge workspace.');
    }
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user.id]);

  if (!isOrganizer) {
    return (
      <section className="mx-auto max-w-3xl rounded-xl border border-[#E2E8F0] bg-white p-8">
        <div className="flex items-start gap-4">
          <ShieldAlert className="mt-1 h-6 w-6 shrink-0 text-[#B48A3E]" aria-hidden="true" />
          <div className="space-y-3">
            <h1 className="font-display text-xl font-semibold text-[#0F172A]">
              Concierge Agent is Private to Event Organizers
            </h1>
            <p className="text-sm text-[#475569]">
              You are currently viewing as venue staff ({user.name}). To keep organizer budget ceilings and private planning notes confidential, switch to an organizer account below.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={() => onSwitchUser('dana@youthmentoring.org')}
                className="rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326]"
              >
                Switch to Dana Mercer (Charity Organizer)
              </button>
              <button
                type="button"
                onClick={() => onSwitchUser('marcus@apexcorp.com')}
                className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#0F172A] hover:bg-[#FAF9F5]"
              >
                Switch to Marcus Chen (Corporate Lead)
              </button>
              <button
                type="button"
                onClick={() => onSwitchUser('priya@family.org')}
                className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#0F172A] hover:bg-[#FAF9F5]"
              >
                Switch to Priya Patel (Youth Host)
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const handleSendMessage = async (text: string): Promise<string> => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const res = await api.conciergeChat(token, {
        briefId: activeBrief?.id,
        message: text,
        useLiveAi,
        door: doorDoor,
      });
      if (res.blockedUnder18) {
        setMessages((prev) => [
          ...prev,
          { role: 'user', text, at: new Date().toISOString() },
          { role: 'assistant', text: res.reply, at: new Date().toISOString() },
        ]);
        setAlerts({ youthSafetyNotice: res.reply });
        return res.reply;
      }
      if (res.brief) {
        setActiveBrief(res.brief);
        setMessages(res.messages ?? []);
        onSelectBriefId(res.brief.id);
        setAlerts({
          legalFlag: res.legalFlag,
          youthSafetyNotice: res.youthSafetyNotice,
          inferredWeightHint: res.inferredWeightHint,
        });
        const listRes = await api.listBriefs(token);
        setBriefs(listRes.briefs);
      }
      return res.reply;
    } finally {
      setBusy(false);
    }
  };

  const handleRunScenario = async (scen: (typeof scenarios)[number]) => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      if (scen.briefId) {
        await loadBriefDetail(scen.briefId);
        setStatusMsg(`Loaded ${scen.label}.`);
        return;
      }
      const created = await api.createBrief(token, {
        door: doorDoor,
        eventType: scen.id === 'priya_youth' ? 'youth_party' : 'charity_tournament',
        eventName: scen.label,
      });
      let currentId: string | undefined = created.brief.id;
      for (const msg of scen.messages) {
        const res = await api.conciergeChat(token, { briefId: currentId, message: msg, useLiveAi, door: doorDoor });
        if (res.brief) {
          currentId = res.brief.id;
          setActiveBrief(res.brief);
          setMessages(res.messages ?? []);
          setAlerts({
            legalFlag: res.legalFlag,
            youthSafetyNotice: res.youthSafetyNotice,
            inferredWeightHint: res.inferredWeightHint,
          });
        }
      }
      await loadAll();
      if (currentId) await loadBriefDetail(currentId);
      setStatusMsg(`Scenario ready: ${scen.label}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to start demo scenario.');
    } finally {
      setBusy(false);
    }
  };

  const handleNewBrief = async () => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const res = await api.createBrief(token, { door: doorDoor, eventType: 'charity_tournament' });
      await loadAll();
      await loadBriefDetail(res.brief.id);
      setStatusMsg('Created a new event brief. Start talking or typing to fill details.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create event request.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAndFindVenues = async () => {
    if (!activeBrief) return;
    setErrorMsg(null);
    setStatusMsg(null);
    setBusy(true);
    try {
      const res = await api.confirmBrief(token, activeBrief.id);
      setActiveBrief(res.brief);
      onRefreshGlobal();
      setStatusMsg('Event details confirmed. Opening matching golf venues...');
      onNavigate('venues');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to confirm event brief.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyContact = async () => {
    if (!activeBrief) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.verifyContact(token, activeBrief.id, { code: verifyCode, smsOptIn: true });
      setActiveBrief(res.brief);
      setStatusMsg(res.message);
      onRefreshGlobal();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyCharity = async () => {
    if (!activeBrief) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.verifyCharity(token, activeBrief.id, { legalName: charityName, ein: charityEin });
      setActiveBrief(res.brief);
      setStatusMsg(`${humanizeKey(res.verification.status)}: ${res.verification.message}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Charity check failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCalculateMath = async () => {
    if (!activeBrief) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.computeMath(token, activeBrief.id, {
        directCostPerParticipantCents: Math.round(Number(directCostDollars || 0) * 100),
        contributionPerParticipantCents: Math.round(Number(contribDollars || 0) * 100),
        fixedCostsCents: Math.round(Number(fixedCostsDollars || 0) * 100),
        confirmedSponsorshipCents: Math.round(Number(sponsorshipDollars || 0) * 100),
        costPerParticipantOverrideCents: Math.round(Number(costPerGolferDollars || 0) * 100),
        attendanceLevels: [84, 100, 120],
        contingencyPct: 10,
      });
      setMathResult(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Calculation failed.');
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
      {statusMsg && (
        <div role="status" className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm text-[#166534]">
          {statusMsg}
        </div>
      )}

      {/* Top Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#E2E8F0] bg-white px-6 py-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0F172A]">Concierge Agent</h1>
          <p className="text-sm text-[#475569]">
            Speak or type your event needs once. Your Concierge builds a complete brief and keeps your maximum budget private.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Select event brief"
            value={activeBrief?.id ?? ''}
            onChange={(e) => e.target.value && void loadBriefDetail(e.target.value)}
            className="max-w-[260px] rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
          >
            {briefs.map((b) => (
              <option key={b.id} value={b.id}>
                {b.eventName.value} ({humanizeKey(b.state)})
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleNewBrief()}
            className="whitespace-nowrap shrink-0 rounded-lg border border-[#CBD5E1] bg-[#FAF9F5] px-4 py-2 text-sm font-medium text-[#0F172A] hover:bg-[#F1F5F9] disabled:opacity-50"
          >
            Create Event Request
          </button>
        </div>
      </div>

      {/* Main Split: Voice Stage + Live Event Brief */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <VoiceAgentStage
            agentName="Concierge Agent"
            agentRoleLabel="Organizer Event Planner"
            introduction="Helps you plan golf tournaments, corporate days, and group parties, set budgets, and match suitable venues."
            openingGreeting={`Hi ${user.firstName}! I'm the TeeTalk AI Concierge Agent, working for you. Tell me what kind of golf event you're planning, preferred dates, guest counts, and your target budget.`}
            messages={messages}
            busy={busy}
            placeholder="Describe your event (e.g. '120 golfers in April, lunch for 20, max $175 per player')..."
            quickPrompts={[
              {
                label: 'Charity tournament (120 golfers)',
                text: 'April charity scramble for 100 to 120 golfers plus 20 lunch guests. Saturday preferred, Thursday fine. Not over $175 per player.',
              },
              {
                label: 'Check raffle compliance',
                text: 'Can we run a 50/50 raffle and offer sponsor recognition packages?',
              },
              {
                label: 'Set priorities',
                text: 'Raising maximum charity funds matters most, while keeping travel under 30 minutes.',
              },
            ]}
            onSendMessage={handleSendMessage}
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
            extraNotices={
              (alerts.legalFlag || alerts.youthSafetyNotice || alerts.inferredWeightHint) && (
                <div className="space-y-2 text-xs">
                  {alerts.legalFlag && (
                    <div className="flex items-start gap-2 text-[#92400E]">
                      <Scale className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        <strong>Compliance Reminder:</strong> {alerts.legalFlag}
                      </span>
                    </div>
                  )}
                  {alerts.youthSafetyNotice && (
                    <div className="flex items-start gap-2 text-[#1E3A8A]">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{alerts.youthSafetyNotice}</span>
                    </div>
                  )}
                  {alerts.inferredWeightHint && (
                    <div className="flex items-center justify-between gap-2 text-[#1B4332]">
                      <span>{alerts.inferredWeightHint}</span>
                    </div>
                  )}
                </div>
              )
            }
          />

          {/* Quick Demo Scenarios */}
          {scenarios.length > 0 && (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
              <h2 className="font-display text-sm font-semibold text-[#0F172A]">
                Quick Demo Scenarios
              </h2>
              <p className="mt-0.5 text-xs text-[#64748B]">
                Load a sample organizer conversation to preview instant brief extraction and budget guidance.
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {scenarios.slice(0, 4).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRunScenario(s)}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#FAF9F5] px-3.5 py-2.5 text-left text-xs transition-colors hover:border-[#1B4332] hover:bg-white disabled:opacity-50"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[#0F172A]">{s.label}</div>
                      <div className="truncate text-[#64748B]">{s.subtitle}</div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#1B4332]" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Column: Event Brief, Verification & Budget Calculator */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-6">
            <div className="flex items-center justify-between gap-3 border-b border-[#F1F5F9] pb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-[#0F172A]">
                  Event Brief & Requirements
                </h2>
                <p className="text-xs text-[#64748B]">
                  Automatically updated from your conversation
                </p>
              </div>
              {activeBrief && (
                <span className="text-xs font-semibold text-[#1B4332]">
                  {humanizeKey(activeBrief.state)}
                </span>
              )}
            </div>

            {activeBrief ? (
              <div className="mt-4 space-y-4">
                <dl className="divide-y divide-[#F1F5F9] text-sm">
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-[#64748B]">Event Type</dt>
                    <dd className="text-right font-medium text-[#0F172A]">
                      {humanizeKey(activeBrief.eventType.value)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-[#64748B]">Golfers & Non-Golf Guests</dt>
                    <dd className="text-right font-mono font-medium text-[#0F172A] tabular-nums">
                      {activeBrief.attendees.value.golfersMin}–{activeBrief.attendees.value.golfersMax} golfers · {activeBrief.attendees.value.mealOnlyGuests} meal guests
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-[#64748B]">Dates & Time</dt>
                    <dd className="text-right font-medium text-[#0F172A]">
                      {activeBrief.dates.value.exactDate ??
                        `${activeBrief.dates.value.windowStart} to ${activeBrief.dates.value.windowEnd}`}{' '}
                      · {humanizeKey(activeBrief.daypart.value)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-[#64748B]">Format & Start</dt>
                    <dd className="text-right font-medium text-[#0F172A]">
                      {humanizeKey(activeBrief.format.value)} · {humanizeKey(activeBrief.startType.value)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="text-[#64748B]">Target Budget</dt>
                    <dd className="text-right font-mono font-medium text-[#0F172A] tabular-nums">
                      {formatCents(activeBrief.budgetTargetPerPlayerCents.value)} / player
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 py-2">
                    <dt className="flex items-center gap-1 text-[#991B1B]">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Private Max Budget</span>
                    </dt>
                    <dd className="text-right font-mono font-semibold text-[#991B1B] tabular-nums">
                      {formatCents(activeBrief.budgetCeilingPerPlayerCents.value)} / player
                      <div className="font-sans text-[11px] font-normal text-[#64748B]">
                        Private · never shared with venues
                      </div>
                    </dd>
                  </div>
                </dl>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmAndFindVenues()}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#143326] disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Confirm Requirements & Find Venues</span>
                </button>
              </div>
            ) : (
              <p className="py-6 text-sm text-[#64748B]">
                Start a conversation on the left or click Create Event Request to begin planning.
              </p>
            )}
          </div>

          {/* Contact & Charity Verification */}
          {activeBrief && (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
              <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                Organizer Verification
              </h3>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#FAF9F5] p-3 text-xs">
                <div>
                  <div className="font-semibold text-[#0F172A]">
                    Contact: {activeBrief.organizerContact.verified ? 'Verified' : 'Verification Needed'}
                  </div>
                  <div className="text-[#64748B]">Kept private until you accept a venue offer</div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    aria-label="Verification code"
                    type="text"
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value)}
                    className="w-20 rounded border border-[#CBD5E1] bg-white px-2 py-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleVerifyContact()}
                    className="rounded bg-[#0F172A] px-2.5 py-1 font-medium text-white hover:bg-[#1E293B]"
                  >
                    Verify
                  </button>
                </div>
              </div>

              {activeBrief.eventType.value === 'charity_tournament' && (
                <div className="space-y-2 rounded-lg bg-[#FAF9F5] p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#0F172A]">Nonprofit Tax-Exempt Check (Simulated)</span>
                    <span className="font-semibold text-[#1B4332]">
                      {humanizeKey(activeBrief.charity?.status ?? 'not_claimed')}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      aria-label="Nonprofit legal name"
                      type="text"
                      value={charityName}
                      onChange={(e) => setCharityName(e.target.value)}
                      className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      aria-label="Nonprofit EIN"
                      type="text"
                      value={charityEin}
                      onChange={(e) => setCharityEin(e.target.value)}
                      className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleVerifyCharity()}
                    className="rounded bg-[#1B4332] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#143326]"
                  >
                    Verify Tax-Exempt Status
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Budget & Fundraising Math Calculator */}
          {activeBrief && (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calculator className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                  <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                    Ticket Price & Break-Even Planner
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCalculator((prev) => !prev)}
                  className="text-xs font-semibold text-[#1B4332] hover:underline"
                >
                  {showCalculator ? 'Hide' : 'Open Planner'}
                </button>
              </div>

              {showCalculator && (
                <div className="mt-4 space-y-3 border-t border-[#F1F5F9] pt-4 text-xs">
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1">
                      <span className="text-[#64748B]">Cost / Golfer ($)</span>
                      <input
                        type="number"
                        value={directCostDollars}
                        onChange={(e) => setDirectCostDollars(e.target.value)}
                        className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[#64748B]">Cause Margin / Golfer ($)</span>
                      <input
                        type="number"
                        value={contribDollars}
                        onChange={(e) => setContribDollars(e.target.value)}
                        className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[#64748B]">Fixed Costs ($)</span>
                      <input
                        type="number"
                        value={fixedCostsDollars}
                        onChange={(e) => setFixedCostsDollars(e.target.value)}
                        className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[#64748B]">Confirmed Sponsors ($)</span>
                      <input
                        type="number"
                        value={sponsorshipDollars}
                        onChange={(e) => setSponsorshipDollars(e.target.value)}
                        className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono"
                      />
                    </label>
                    <label className="col-span-2 space-y-1">
                      <span className="text-[#64748B]">Variable Golfer Expense ($)</span>
                      <input
                        type="number"
                        value={costPerGolferDollars}
                        onChange={(e) => setCostPerGolferDollars(e.target.value)}
                        className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 font-mono"
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCalculateMath()}
                    className="w-full rounded-lg bg-[#1B4332] px-3 py-2 font-medium text-white hover:bg-[#143326]"
                  >
                    Calculate Player Price & Net Raised
                  </button>

                  {mathResult && (
                    <div className="space-y-2 rounded-lg bg-[#FAF9F5] p-3">
                      <div className="flex justify-between">
                        <span className="text-[#64748B]">Suggested Ticket</span>
                        <span className="font-mono font-bold text-[#0F172A] tabular-nums">
                          {formatCents(mathResult.math.playerPriceCents)} / player · {formatCents(mathResult.math.foursomePriceCents)} / foursome
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-[#64748B]">Break-Even Count</span>
                        <span className="font-mono font-bold text-[#1B4332] tabular-nums">
                          {mathResult.math.breakEvenParticipants ?? 'N/A'} golfers
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                        {mathResult.math.scenarios.map((s) => (
                          <div key={s.attendance} className="rounded border border-[#E2E8F0] bg-white p-2">
                            <div className="text-[11px] text-[#64748B]">{s.attendance} golfers</div>
                            <div className="font-mono font-semibold text-[#1B4332] tabular-nums">
                              {formatCents(s.netRaisedCents)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
