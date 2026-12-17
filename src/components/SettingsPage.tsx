import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Mail,
  Play,
  RotateCcw,
  ShieldCheck,
  ToggleRight,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import type {
  AuditEvent,
  DemoUser,
  FeatureSwitches,
  KnowledgeDocument,
  OutboxMessage,
  VenueConfig,
} from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { downloadCsv, formatDateTime, humanizeKey } from '../lib/format.ts';

interface Props {
  token: string;
  user: DemoUser;
  users: DemoUser[];
  onSwitchUser: (email: string) => void;
  onResetDemo: () => Promise<void>;
}

export const SettingsPage: React.FC<Props> = ({
  token,
  user,
  users,
  onSwitchUser,
  onResetDemo,
}) => {
  const canModifyOps =
    user.role === 'venue_gm' ||
    user.role === 'parent_operator' ||
    user.role === 'squeez_ops' ||
    user.role === 'admin';
  const canManageKnowledge =
    user.role === 'venue_sales' || canModifyOps;

  // Switches
  const [switchScope, setSwitchScope] = useState('global');
  const [switches, setSwitches] = useState<FeatureSwitches | null>(null);

  // Knowledge Base
  const [venues, setVenues] = useState<Partial<VenueConfig>[]>([]);
  const [kbVenueId, setKbVenueId] = useState(user.venueId ?? 'lantana_springs');
  const [docs, setDocs] = useState<KnowledgeDocument[]>([]);
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState<'policy' | 'package' | 'faq' | 'guide' | 'weather' | 'cancellation'>('policy');
  const [docContent, setDocContent] = useState('');

  // Diagnostics (collapsed by default for clean executive demo)
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [outbox, setOutbox] = useState<OutboxMessage[]>([]);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [qaReport, setQaReport] = useState<Awaited<ReturnType<typeof api.runQaSuites>>['report'] | null>(null);
  const [gdprTenant, setGdprTenant] = useState('org_youth_mentoring');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadSettingsData = async () => {
    setErrorMsg(null);
    try {
      const [swRes, vRes, docRes] = await Promise.all([
        api.getSwitches(token, switchScope === 'global' ? undefined : switchScope),
        api.listVenues(token),
        api.listKnowledgeDocs(token, kbVenueId),
      ]);
      setSwitches(swRes.effective);
      setVenues(vRes.venues.filter((v) => v.networkStatus === 'desk'));
      setDocs(docRes.documents ?? []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load settings.');
    }
  };

  useEffect(() => {
    void loadSettingsData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user.id, switchScope, kbVenueId]);

  const loadDiagnostics = async () => {
    try {
      const [oRes, aRes] = await Promise.all([api.getOutbox(token), api.getAudit(token)]);
      setOutbox(oRes.messages ?? []);
      setAudit(aRes.events ?? []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (showDiagnostics) {
      void loadDiagnostics();
    }
  }, [showDiagnostics, token]);

  const handleToggleSwitch = async (field: 'negotiationEnabled' | 'signingEnabled' | 'paymentsEnabled') => {
    if (!switches) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.updateSwitches(token, {
        scope: switchScope === 'global' ? 'global' : 'venue',
        scopeId: switchScope,
        negotiationEnabled: field === 'negotiationEnabled' ? !switches.negotiationEnabled : switches.negotiationEnabled,
        signingEnabled: field === 'signingEnabled' ? !switches.signingEnabled : switches.signingEnabled,
        paymentsEnabled: field === 'paymentsEnabled' ? !switches.paymentsEnabled : switches.paymentsEnabled,
      });
      await loadSettingsData();
      setStatusMsg(`Updated ${humanizeKey(field)} setting for ${switchScope}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update setting.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docTitle.trim() || !docContent.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.uploadKnowledgeDoc(token, {
        venueId: kbVenueId,
        title: docTitle.trim(),
        docType,
        content: docContent.trim(),
      });
      setDocTitle('');
      setDocContent('');
      await loadSettingsData();
      setStatusMsg('Venue policy document added to Event Desk knowledge base.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to upload document.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    setBusy(true);
    try {
      await api.deleteKnowledgeDoc(token, docId);
      await loadSettingsData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete document.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunSuites = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.runQaSuites(token);
      setQaReport(res.report);
      await loadDiagnostics();
      setStatusMsg(`Verification completed: ${res.report.passedChecks}/${res.report.totalChecks} checks passed (${res.report.simulation500.runs} simulations).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'QA suite run failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGdprDelete = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.gdprDeleteOrganizer(token, gdprTenant);
      await loadDiagnostics();
      setStatusMsg(
        `Privacy erasure complete: removed ${res.removedObjects} briefs/profiles and ${res.removedConversations} chats; retained required legal records (${res.retainedLegalRecords.join(', ')}).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Privacy erasure failed.');
    } finally {
      setBusy(false);
    }
  };

  const opsDemo = users.find((u) => u.role === 'squeez_ops');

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
          <h1 className="font-display text-2xl font-bold text-[#0F172A]">Settings</h1>
          <p className="text-sm text-[#475569] mt-1">
            Switch between organizer and golf venue personas, manage Event Desk documents, and control system capabilities.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onResetDemo()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Reset Demo Data
        </button>
      </div>

      {/* Demo Persona Switcher */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
          <div>
            <h2 className="font-display text-base font-semibold text-[#0F172A]">Demo Account Personas</h2>
            <p className="text-xs text-[#64748B]">
              Switch perspectives instantly to demonstrate the Organizer, Finance Approver, Golf Course Manager, and Operations experience.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {users.map((u) => {
            const isCurrent = u.id === user.id;
            return (
              <div
                key={u.id}
                className={`rounded-lg border p-3.5 flex items-center justify-between gap-3 ${
                  isCurrent ? 'border-[#1B4332] bg-[#FAF9F5]' : 'border-[#E2E8F0] bg-white'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#0F172A] truncate">{u.name}</div>
                  <div className="text-xs text-[#64748B] truncate">{humanizeKey(u.role)} · {u.organization}</div>
                </div>
                {isCurrent ? (
                  <span className="rounded bg-[#E6F4EA] px-2 py-0.5 text-[11px] font-semibold text-[#1B4332] shrink-0">
                    Active
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSwitchUser(u.email)}
                    className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#0F172A] hover:border-[#1B4332] shrink-0"
                  >
                    Switch
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Feature Controls */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ToggleRight className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#0F172A]">Platform Safety Controls</h2>
              <p className="text-xs text-[#64748B]">
                Pause or enable automated negotiation, agreement signing, or payment collection globally or per golf course.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Control scope"
              value={switchScope}
              onChange={(e) => setSwitchScope(e.target.value)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm text-[#0F172A]"
            >
              <option value="global">All Venues (Global)</option>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
            {!canModifyOps && opsDemo && (
              <button
                type="button"
                onClick={() => onSwitchUser(opsDemo.email)}
                className="rounded-lg border border-[#1B4332] px-3 py-1.5 text-xs font-semibold text-[#1B4332]"
              >
                Switch to Ops to Edit
              </button>
            )}
          </div>
        </div>

        {switches && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {(
              [
                ['negotiationEnabled', 'Automated Negotiation', switches.negotiationEnabled],
                ['signingEnabled', 'Agreement Signing', switches.signingEnabled],
                ['paymentsEnabled', 'Payment Checkout', switches.paymentsEnabled],
              ] as const
            ).map(([key, label, active]) => (
              <div key={key} className="rounded-lg border border-[#E2E8F0] bg-[#FAF9F5] p-3.5 flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold text-[#0F172A]">{label}</div>
                  <div className={`text-xs font-medium ${active ? 'text-[#1B4332]' : 'text-[#991B1B]'}`}>
                    {active ? 'Enabled' : 'Paused'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy || !canModifyOps}
                  onClick={() => handleToggleSwitch(key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    active ? 'border border-[#CBD5E1] bg-white text-[#0F172A]' : 'bg-[#1B4332] text-white'
                  } disabled:opacity-50`}
                >
                  {active ? 'Pause' : 'Enable'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Venue Knowledge Base */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#0F172A]">
                Event Desk Knowledge Documents ({docs.length})
              </h2>
              <p className="text-xs text-[#64748B]">
                Policies, tournament packages, and weather rules cited by the Event Desk Agent when answering organizer questions.
              </p>
            </div>
          </div>
          <select
            aria-label="Knowledge venue"
            value={kbVenueId}
            onChange={(e) => setKbVenueId(e.target.value)}
            className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm text-[#0F172A]"
          >
            {venues.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {docs.map((d) => (
            <div key={d.id} className="rounded-lg border border-[#E2E8F0] bg-[#FAF9F5] p-3.5 flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-[#0F172A]">{d.title}</div>
                <div className="text-[11px] text-[#64748B] mt-0.5">
                  {humanizeKey(d.docType)} · Uploaded {formatDateTime(d.uploadedAt)}
                </div>
                <p className="text-xs text-[#475569] mt-1.5 line-clamp-2">{d.content}</p>
              </div>
              {canModifyOps && (
                <button
                  type="button"
                  onClick={() => handleDeleteDoc(d.id)}
                  className="text-xs text-[#991B1B] hover:underline shrink-0"
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>

        {canManageKnowledge && (
          <form onSubmit={handleUploadDoc} className="pt-3 border-t border-[#E2E8F0] grid grid-cols-1 gap-3 md:grid-cols-12 items-end">
            <div className="md:col-span-3">
              <label htmlFor="kb-title" className="block text-xs font-medium text-[#475569] mb-1">Document Title</label>
              <input
                id="kb-title"
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="e.g., 2027 Tournament Rain Policy"
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="kb-type" className="block text-xs font-medium text-[#475569] mb-1">Category</label>
              <select
                id="kb-type"
                value={docType}
                onChange={(e) => setDocType(e.target.value as typeof docType)}
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-sm"
              >
                <option value="policy">Policy</option>
                <option value="package">Package</option>
                <option value="weather">Weather</option>
                <option value="cancellation">Cancellation</option>
                <option value="faq">FAQ</option>
              </select>
            </div>
            <div className="md:col-span-5">
              <label htmlFor="kb-content" className="block text-xs font-medium text-[#475569] mb-1">Policy Text</label>
              <input
                id="kb-content"
                type="text"
                value={docContent}
                onChange={(e) => setDocContent(e.target.value)}
                placeholder="Enter policy text for the Event Desk to cite..."
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1B4332] px-3 py-2 text-xs font-semibold text-white hover:bg-[#143326]"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Add Document
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Collapsible System Verification & Diagnostics */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setShowDiagnostics((v) => !v)}
          className="w-full px-6 py-4 flex items-center justify-between text-left hover:bg-[#FAF9F5]"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
            <div>
              <div className="font-display text-sm font-semibold text-[#0F172A]">
                System Verification, Audit Log & Simulated Outbox
              </div>
              <div className="text-xs text-[#64748B]">
                Optional technical verification tools, automated test suite runner, privacy erasure, and event audit logs.
              </div>
            </div>
          </div>
          {showDiagnostics ? (
            <ChevronUp className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[#64748B]" aria-hidden="true" />
          )}
        </button>

        {showDiagnostics && (
          <div className="px-6 pb-6 pt-2 border-t border-[#E2E8F0] space-y-6">
            {/* Automated QA Runner */}
            <div className="rounded-lg border border-[#E2E8F0] bg-[#FAF9F5] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-[#0F172A]">Automated Rules & Privacy Test Suite</div>
                  <div className="text-xs text-[#64748B]">
                    Runs 20 deterministic acceptance checks plus 500 simulated organizer-venue negotiations.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRunSuites}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#143326]"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Run Full Verification
                </button>
              </div>
              {qaReport && (
                <div className="space-y-3 pt-2">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
                    <div className="rounded bg-white border border-[#E2E8F0] p-2.5">
                      <div className="text-[#64748B]">Checks Passed</div>
                      <div className="font-mono font-bold text-[#1B4332] text-base tabular-nums">
                        {qaReport.passedChecks} / {qaReport.totalChecks}
                      </div>
                    </div>
                    <div className="rounded bg-white border border-[#E2E8F0] p-2.5">
                      <div className="text-[#64748B]">500-Run Agreement</div>
                      <div className="font-mono font-bold text-[#0F172A] text-base tabular-nums">
                        {qaReport.simulation500.agreementRatePct}%
                      </div>
                    </div>
                    <div className="rounded bg-white border border-[#E2E8F0] p-2.5">
                      <div className="text-[#64748B]">Privacy Leaks</div>
                      <div className="font-mono font-bold text-[#1B4332] text-base tabular-nums">
                        {qaReport.simulation500.privacyLeaks}
                      </div>
                    </div>
                    <div className="rounded bg-white border border-[#E2E8F0] p-2.5">
                      <div className="text-[#64748B]">Floor/Cap Violations</div>
                      <div className="font-mono font-bold text-[#1B4332] text-base tabular-nums">
                        {qaReport.simulation500.floorViolations + qaReport.simulation500.capViolations}
                      </div>
                    </div>
                  </div>
                  <div className="max-h-48 overflow-y-auto grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-xs">
                    {qaReport.checks.map((c) => (
                      <div key={c.id} className="rounded bg-white border border-[#E2E8F0] px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="truncate text-[#334155]">{c.id}: {c.name}</span>
                        <CheckCircle2 className={`h-3.5 w-3.5 shrink-0 ${c.passed ? 'text-[#1B4332]' : 'text-[#991B1B]'}`} />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Outbox + GDPR */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-8 rounded-lg border border-[#E2E8F0] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
                    <Mail className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                    Simulated Transactional Outbox ({outbox.length})
                  </div>
                </div>
                <div className="max-h-48 overflow-y-auto space-y-2">
                  {outbox.length === 0 ? (
                    <p className="text-xs text-[#64748B]">No simulated messages queued yet.</p>
                  ) : (
                    outbox.map((m) => (
                      <div key={m.id} className="rounded bg-[#FAF9F5] p-2.5 text-xs">
                        <div className="flex justify-between font-medium text-[#0F172A]">
                          <span>{humanizeKey(m.channel)} → {m.recipient}</span>
                          <span className="text-[#1B4332]">{humanizeKey(m.status)}</span>
                        </div>
                        <div className="text-[#475569] mt-0.5">{m.body}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="lg:col-span-4 rounded-lg border border-[#E2E8F0] p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
                  <Trash2 className="h-4 w-4 text-[#991B1B]" aria-hidden="true" />
                  Privacy Data Erasure
                </div>
                <select
                  aria-label="Organizer tenant to erase"
                  value={gdprTenant}
                  onChange={(e) => setGdprTenant(e.target.value)}
                  className="w-full rounded-lg border border-[#CBD5E1] px-2.5 py-1.5 text-xs"
                >
                  <option value="org_youth_mentoring">Youth Mentoring Foundation (Dana)</option>
                  <option value="org_apex_corp">Apex Corporation (Marcus)</option>
                  <option value="org_priya_family">Priya Family</option>
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleGdprDelete}
                  className="w-full rounded-lg bg-[#991B1B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#7F1D1D]"
                >
                  Erase Organizer Data
                </button>
              </div>
            </div>

            {/* Audit Trail */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-[#0F172A]">Audit Log ({audit.length} recent events)</div>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      'teetalk-audit.csv',
                      ['Time', 'Type', 'Action', 'Actor', 'Rule'],
                      audit.map((a) => [a.timestamp, a.objectType, a.action, a.actor, a.ruleId]),
                    )
                  }
                  className="text-xs font-semibold text-[#1B4332] hover:underline"
                >
                  Export Audit CSV
                </button>
              </div>
              <div className="max-h-48 overflow-y-auto rounded-lg border border-[#E2E8F0] divide-y divide-[#E2E8F0] text-xs">
                {audit.slice(0, 25).map((ev) => (
                  <div key={ev.id} className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong className="text-[#0F172A]">{humanizeKey(ev.action)}</strong> · {ev.objectType} ({ev.actor})
                    </span>
                    <span className="text-[#64748B] font-mono">{formatDateTime(ev.timestamp)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
