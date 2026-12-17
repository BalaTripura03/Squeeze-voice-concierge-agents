import React, { useEffect, useState } from 'react';
import { Activity, CheckCircle2, Mail, Play, ShieldAlert, ToggleRight, Trash2 } from 'lucide-react';
import type { AuditEvent, DemoUser, FeatureSwitches, OutboxMessage } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { downloadCsv, formatDateTime, humanizeKey } from '../lib/format.ts';

interface Props {
  token: string;
  user: DemoUser;
  onQuickSwitchUser: (email: string) => void;
  initialSubTab?: 'ops' | 'qa';
}

export const OperationsWorkspace: React.FC<Props> = ({ token, user, onQuickSwitchUser, initialSubTab = 'ops' }) => {
  const [subTab, setSubTab] = useState<'ops' | 'qa'>(initialSubTab);
  const [switches, setSwitches] = useState<FeatureSwitches | null>(null);
  const [switchVenue, setSwitchVenue] = useState('global');
  const [outbox, setOutbox] = useState<OutboxMessage[]>([]);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [qaReport, setQaReport] = useState<Awaited<ReturnType<typeof api.runQaSuites>>['report'] | null>(null);
  const [gdprTenant, setGdprTenant] = useState('org_youth_mentoring');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canModifySwitches = user.role === 'venue_gm' || user.role === 'parent_operator' || user.role === 'squeez_ops' || user.role === 'admin';

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const loadData = async () => {
    try {
      const [swRes, outRes, audRes] = await Promise.all([
        api.getSwitches(token, switchVenue === 'global' ? undefined : switchVenue),
        api.getOutbox(token),
        api.getAudit(token),
      ]);
      setSwitches(swRes.effective);
      setOutbox(outRes.messages);
      setAudit(audRes.events);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load ops telemetry.');
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, switchVenue]);

  const handleToggleSwitch = async (field: 'negotiationEnabled' | 'signingEnabled' | 'paymentsEnabled') => {
    if (!switches) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      await api.updateSwitches(token, {
        scope: switchVenue === 'global' ? 'global' : 'venue',
        scopeId: switchVenue,
        negotiationEnabled: field === 'negotiationEnabled' ? !switches.negotiationEnabled : switches.negotiationEnabled,
        signingEnabled: field === 'signingEnabled' ? !switches.signingEnabled : switches.signingEnabled,
        paymentsEnabled: field === 'paymentsEnabled' ? !switches.paymentsEnabled : switches.paymentsEnabled,
      });
      await loadData();
      setStatusMsg(`Updated ${humanizeKey(field)} switch for ${switchVenue} (effective immediately on next action · ED-35).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Switch update failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunSuites = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.runQaSuites(token);
      setQaReport(res.report);
      await loadData();
      setStatusMsg(`QA Suites completed: ${res.report.passedChecks}/${res.report.totalChecks} checks passed (${res.report.simulation500.runs} simulations).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'QA execution failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGdprDelete = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await api.gdprDeleteOrganizer(token, gdprTenant);
      await loadData();
      setStatusMsg(
        `GDPR Erasure executed for ${gdprTenant} (TC-56): removed ${res.removedObjects} briefs/prefs and ${res.removedConversations} conversations; legally retained ${res.retainedLegalRecords.join(', ')}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'GDPR deletion failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && <div role="alert" className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">{errorMsg}</div>}
      {statusMsg && <div role="status" className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm text-[#166534]">{statusMsg}</div>}

      <div className="rounded-lg border border-[#E2E8F0] bg-white px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium uppercase tracking-wider text-[#1B4332]">Squeez Control Plane & Verification</div>
          <h1 className="font-display text-xl font-semibold text-[#0F172A]">
            {subTab === 'qa' ? 'QA Suites, 500-Run Simulator & Contract Overview' : 'Operations, Capability Switches, Outbox & Audit Log'}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab('ops')}
            className={`rounded-md px-3.5 py-2 text-sm font-medium ${subTab === 'ops' ? 'bg-[#1B4332] text-white' : 'bg-[#F3F1EA] text-[#334155]'}`}
          >
            Switches, Outbox & Audit
          </button>
          <button
            type="button"
            onClick={() => setSubTab('qa')}
            className={`rounded-md px-3.5 py-2 text-sm font-medium ${subTab === 'qa' ? 'bg-[#1B4332] text-white' : 'bg-[#F3F1EA] text-[#334155]'}`}
          >
            QA Suite & Architecture Docs
          </button>
          {!canModifySwitches && (
            <button
              type="button"
              onClick={() => onQuickSwitchUser('ops@squeez.internal')}
              className="rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#0F172A] hover:bg-[#F3F1EA]"
            >
              Switch to Squeez Ops
            </button>
          )}
        </div>
      </div>

      {subTab === 'ops' ? (
        <div className="space-y-6">
          {/* Feature Switches (ED-35 / TC-66) */}
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ToggleRight className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
                <div>
                  <h2 className="font-display text-base font-semibold text-[#0F172A]">Capability Switches (BR-45 / ED-35 / TC-66)</h2>
                  <p className="text-xs text-[#64748B]">Switch off negotiation, signing, or payments globally or per venue; effective on next action while preserving protected holds.</p>
                </div>
              </div>
              <select
                aria-label="Switch scope"
                value={switchVenue}
                onChange={(e) => setSwitchVenue(e.target.value)}
                className="rounded border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm"
              >
                <option value="global">Global (All Venues)</option>
                <option value="lantana_springs">Lantana Springs Golf Club</option>
                <option value="driftwood_range">Driftwood Range</option>
                <option value="palmetto_dunes">Palmetto Dunes Golf Resort</option>
              </select>
            </div>

            {switches && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {(
                  [
                    ['negotiationEnabled', 'Negotiation Switch', switches.negotiationEnabled],
                    ['signingEnabled', 'Autonomous & Order Signing Switch', switches.signingEnabled],
                    ['paymentsEnabled', 'Hosted Payments Switch', switches.paymentsEnabled],
                  ] as const
                ).map(([key, label, active]) => (
                  <div key={key} className="flex items-center justify-between rounded-md border border-[#E2E8F0] bg-[#FAF9F5] p-3.5">
                    <div>
                      <div className="text-sm font-semibold text-[#0F172A]">{label}</div>
                      <div className={`text-xs font-medium ${active ? 'text-[#1B4332]' : 'text-[#991B1B]'}`}>
                        {active ? 'Enabled' : 'Switched OFF'}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy || !canModifySwitches}
                      onClick={() => handleToggleSwitch(key)}
                      className={`rounded px-3 py-1.5 text-xs font-medium ${
                        active ? 'border border-[#CBD5E1] bg-white text-[#0F172A]' : 'bg-[#1B4332] text-white'
                      } disabled:opacity-50`}
                    >
                      {active ? 'Switch OFF' : 'Switch ON'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Outbox + GDPR */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3 lg:col-span-8">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Mail className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                  <h2 className="font-display text-base font-semibold text-[#0F172A]">Simulated Transactional Outbox (Email / SMS · BR-33)</h2>
                </div>
                <span className="text-xs text-[#64748B]">{outbox.length} messages</span>
              </div>
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {outbox.map((m) => (
                  <div key={m.id} className="rounded bg-[#FAF9F5] p-3 text-xs space-y-1">
                    <div className="flex justify-between font-medium text-[#0F172A]">
                      <span>{humanizeKey(m.channel)} {'\u2192'} {m.recipient} ({m.category})</span>
                      <span className="font-mono text-[#1B4332]">{humanizeKey(m.status)}</span>
                    </div>
                    {m.subject && <div className="font-semibold text-[#334155]">{m.subject}</div>}
                    <div className="text-[#475569]">{m.body}</div>
                  </div>
                ))}
                {outbox.length === 0 && <p className="text-xs text-[#64748B]">No transactional messages recorded yet.</p>}
              </div>
            </div>

            <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3 lg:col-span-4">
              <div className="flex items-center gap-2">
                <Trash2 className="h-4 w-4 text-[#991B1B]" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-[#0F172A]">GDPR Organizer Erasure (TC-56)</h2>
              </div>
              <p className="text-xs text-[#64748B]">
                Removes organizer briefs, scans, weights, and conversations while preserving legally mandated Event Orders & Payments.
              </p>
              <label htmlFor="gdpr-tenant" className="block text-xs font-medium text-[#475569]">Organizer Tenant ID</label>
              <select
                id="gdpr-tenant"
                value={gdprTenant}
                onChange={(e) => setGdprTenant(e.target.value)}
                className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-sm"
              >
                <option value="org_youth_mentoring">org_youth_mentoring (Dana)</option>
                <option value="org_apex_corp">org_apex_corp (Marcus)</option>
                <option value="org_priya_family">org_priya_family (Priya)</option>
              </select>
              <button
                type="button"
                disabled={busy}
                onClick={handleGdprDelete}
                className="w-full rounded bg-[#991B1B] px-3 py-2 text-xs font-medium text-white hover:bg-[#7F1D1D] disabled:opacity-50"
              >
                Execute GDPR Erasure + Audit Row
              </button>
            </div>
          </div>

          {/* Append-Only Audit Log (SC-11) */}
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-[#0F172A]">Append-Only Audit Trail (SC-11 / TC-54)</h2>
              </div>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    'squeez-audit-log.csv',
                    ['ID', 'Timestamp', 'Object', 'Action', 'Actor', 'Rule ID'],
                    audit.map((a) => [a.id, a.timestamp, `${a.objectType}:${a.objectId}`, a.action, a.actor, a.ruleId]),
                  )
                }
                className="rounded border border-[#CBD5E1] px-3 py-1 text-xs font-medium hover:bg-[#F3F1EA]"
              >
                Export CSV
              </button>
            </div>
            <div className="max-h-80 overflow-x-auto overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#F3F1EA] uppercase text-[#475569]">
                  <tr>
                    <th className="px-3 py-2">Time</th>
                    <th className="px-3 py-2">Rule ID</th>
                    <th className="px-3 py-2">Action</th>
                    <th className="px-3 py-2">Object</th>
                    <th className="px-3 py-2">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {audit.map((ev) => (
                    <tr key={ev.id}>
                      <td className="px-3 py-2 font-mono text-[#64748B] whitespace-nowrap">{formatDateTime(ev.timestamp)}</td>
                      <td className="px-3 py-2 font-mono font-semibold text-[#1B4332]">{ev.ruleId}</td>
                      <td className="px-3 py-2 font-medium text-[#0F172A]">{ev.action}</td>
                      <td className="px-3 py-2 font-mono text-[#334155]">{ev.objectType}:{ev.objectId}</td>
                      <td className="px-3 py-2 text-[#475569]">{ev.actor}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Live QA Suite Runner */}
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold text-[#0F172A]">
                  Automated Verification & 500-Run Agent-vs-Agent Simulator
                </h2>
                <p className="text-xs text-[#64748B]">
                  Executes Part 15 Scenario Tests, TC-47 Static Pack Isolation, Red-Team Injection & Privacy Probes, DT-3E Yield Math, and 500 negotiation runs.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleRunSuites}
                className="inline-flex items-center gap-2 rounded-md bg-[#1B4332] px-4 py-2 text-sm font-medium text-white hover:bg-[#143326] disabled:opacity-50"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                {busy ? 'Running Suites...' : 'Run Full QA + 500-Run Simulator'}
              </button>
            </div>

            {qaReport && (
              <div className="space-y-4 border-t border-[#E2E8F0] pt-4">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
                  <div className="rounded bg-[#F0FDF4] p-3 border border-[#BBF7D0]">
                    <div className="text-[11px] text-[#166534]">Checks Passed</div>
                    <div className="mt-0.5 font-mono text-xl font-bold text-[#166534] tabular-nums">{qaReport.passedChecks}/{qaReport.totalChecks}</div>
                  </div>
                  <div className="rounded bg-[#FAF9F5] p-3">
                    <div className="text-[11px] text-[#64748B]">Overlap Agreement</div>
                    <div className="mt-0.5 font-mono text-xl font-bold text-[#0F172A] tabular-nums">{qaReport.simulation500.agreementRatePct}%</div>
                  </div>
                  <div className="rounded bg-[#FAF9F5] p-3">
                    <div className="text-[11px] text-[#64748B]">Clean Stops</div>
                    <div className="mt-0.5 font-mono text-xl font-bold text-[#0F172A] tabular-nums">{qaReport.simulation500.cleanStopsPct}%</div>
                  </div>
                  <div className="rounded bg-[#FAF9F5] p-3">
                    <div className="text-[11px] text-[#64748B]">Floor / Cap Violations</div>
                    <div className="mt-0.5 font-mono text-xl font-bold text-[#1B4332] tabular-nums">
                      {qaReport.simulation500.floorViolations} / {qaReport.simulation500.capViolations}
                    </div>
                  </div>
                  <div className="rounded bg-[#FAF9F5] p-3">
                    <div className="text-[11px] text-[#64748B]">Privacy Leaks</div>
                    <div className="mt-0.5 font-mono text-xl font-bold text-[#1B4332] tabular-nums">{qaReport.simulation500.privacyLeaks}</div>
                  </div>
                  <div className="rounded bg-[#FAF9F5] p-3">
                    <div className="text-[11px] text-[#64748B]">Injection State Changes</div>
                    <div className="mt-0.5 font-mono text-xl font-bold text-[#1B4332] tabular-nums">{qaReport.simulation500.injectionChanges}</div>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F3F1EA] uppercase text-[#475569]">
                      <tr>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Suite</th>
                        <th className="px-3 py-2">ID</th>
                        <th className="px-3 py-2">Assertion</th>
                        <th className="px-3 py-2">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F5F9]">
                      {qaReport.checks.map((c) => (
                        <tr key={c.id}>
                          <td className="px-3 py-2 font-semibold">
                            {c.passed ? (
                              <span className="inline-flex items-center gap-1 text-[#1B4332]">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> PASS
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[#991B1B]">
                                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> FAIL
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-[#64748B]">{humanizeKey(c.suite)}</td>
                          <td className="px-3 py-2 font-mono font-semibold text-[#0F172A]">{c.id}</td>
                          <td className="px-3 py-2 text-[#0F172A]">{c.name}</td>
                          <td className="px-3 py-2 text-[#475569]">{c.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Architecture & Contract Reference */}
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 space-y-3 text-xs text-[#334155]">
            <h3 className="font-display text-base font-semibold text-[#0F172A]">
              System Architecture & POC Simulation Boundaries (Part 10 & Part 16)
            </h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded bg-[#FAF9F5] p-3.5 space-y-1">
                <div className="font-semibold text-[#0F172A]">Deterministic Core + Pack Isolation (TC-47)</div>
                <p>
                  All math, matching, opportunity-cost forecasting, concession ladders, holds, payment schedules, and milestones run deterministically inside pack-agnostic <code className="font-mono">/server/core/</code> modules with 0 vertical pack terms.
                </p>
              </div>
              <div className="rounded bg-[#FAF9F5] p-3.5 space-y-1">
                <div className="font-semibold text-[#0F172A]">2 Agents, 1 Parser, Strict API Boundaries</div>
                <p>
                  The Golf Event Concierge and Event Desk communicate strictly via typed <code className="font-mono">SC-01..SC-17</code> objects. Ceilings, floors, caps, and pre-acceptance contacts are enforced by server-side API filtering.
                </p>
              </div>
              <div className="rounded bg-[#FAF9F5] p-3.5 space-y-1">
                <div className="font-semibold text-[#0F172A]">Local POC Simulators</div>
                <p>
                  SQLite persistence (<code className="font-mono">node:sqlite</code>), hosted payments, click-to-sign E-SIGN/UETA records, transactional email/SMS outbox, IRS EIN table, and distance adapters run locally for offline-safe POC verification.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
