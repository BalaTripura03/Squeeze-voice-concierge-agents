import React, { useEffect, useState } from 'react';
import { CheckCircle2, ClipboardCheck, XCircle } from 'lucide-react';
import type { ApprovalItem, DemoUser } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatCents, formatDateTime, humanizeKey } from '../lib/format.ts';

interface Props {
  token: string;
  user: DemoUser;
  onQuickSwitchUser: (email: string) => void;
  onRefreshGlobal: () => void;
}

export const ApproverQueue: React.FC<Props> = ({ token, user, onQuickSwitchUser, onRefreshGlobal }) => {
  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadApprovals = async () => {
    try {
      const res = await api.listApprovals(token);
      setApprovals(res.approvals);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load approval queue.');
    }
  };

  useEffect(() => {
    loadApprovals();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user.id]);

  const handleDecide = async (id: string, decision: 'approve' | 'decline') => {
    setErrorMsg(null);
    setStatusMsg(null);
    setBusyId(id);
    try {
      const res = await api.decideApproval(token, id, decision, `${decision} via 1-tap Approver Queue`);
      await loadApprovals();
      onRefreshGlobal();
      setStatusMsg(
        res.order
          ? `Approved & signed! Created Event Order ${res.order.id} (${formatCents(res.order.proposalSnapshot.allInTotalCents)}) with payment schedule and milestones.`
          : `Approval item marked ${humanizeKey(res.approval.status)}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Decision failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && <div role="alert" className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">{errorMsg}</div>}
      {statusMsg && <div role="status" className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-3 text-sm text-[#166534]">{statusMsg}</div>}

      <div className="rounded-lg border border-[#E2E8F0] bg-white px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <ClipboardCheck className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
            <div>
              <h1 className="font-display text-xl font-semibold text-[#0F172A]">
                1-Tap Approval Queue (ED-19 / ED-33)
              </h1>
              <p className="text-xs text-[#64748B]">
                Ranked by request completeness descending, then estimated value. Viewing queue for: <strong>{user.name}</strong> ({humanizeKey(user.role)}).
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onQuickSwitchUser('treasurer@youthmentoring.org')}
              className="rounded-md border border-[#CBD5E1] bg-[#FAF9F5] px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F3F1EA]"
            >
              View as Elena Vance (Organizer Finance · Marcus's $10,813.90)
            </button>
            <button
              type="button"
              onClick={() => onQuickSwitchUser('ray@lantanasprings.com')}
              className="rounded-md border border-[#CBD5E1] bg-[#FAF9F5] px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F3F1EA]"
            >
              View as Ray Morrison (Venue Approver)
            </button>
            <button
              type="button"
              onClick={() => onQuickSwitchUser('ops@squeez.internal')}
              className="rounded-md border border-[#CBD5E1] bg-[#FAF9F5] px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F3F1EA]"
            >
              View All Queues (Ops)
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {approvals.length === 0 ? (
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-8 text-sm text-[#64748B]">
            No approval items pending for {user.name}. Switch to Elena Vance, Ray Morrison, or Ops above, or trigger a cap/weekend/custom-clause escalation first.
          </div>
        ) : (
          approvals.map((item) => (
            <div key={item.id} className="rounded-lg border border-[#E2E8F0] bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5 max-w-3xl">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                    <span className="font-semibold text-[#1B4332]">{humanizeKey(item.party)} Queue</span>
                    <span>·</span>
                    <span className="font-mono">{item.reasonCode}</span>
                    <span>·</span>
                    <span>Completeness: {item.completenessPct}%</span>
                    <span>·</span>
                    <span>Status: <strong className="text-[#0F172A]">{humanizeKey(item.status)}</strong></span>
                    <span>·</span>
                    <span>Due: {formatDateTime(item.dueAt)}</span>
                  </div>
                  <h2 className="font-display text-base font-semibold text-[#0F172A]">{item.summary}</h2>
                  <p className="text-xs text-[#334155]"><strong>Rule Stopping Autonomy:</strong> {item.ruleStoppedAutonomy}</p>
                  <p className="text-xs text-[#1B4332]"><strong>Agent Recommendation:</strong> {item.deskRecommendation}</p>
                </div>

                <div className="flex flex-col items-end gap-2">
                  <div className="font-mono text-xl font-bold text-[#0F172A] tabular-nums">
                    {item.estimatedValueCents > 0 ? formatCents(item.estimatedValueCents) : 'Policy / Review'}
                  </div>
                  {item.status === 'pending' ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleDecide(item.id, 'approve')}
                        className="inline-flex items-center gap-1.5 rounded-md bg-[#1B4332] px-4 py-2 text-xs font-medium text-white hover:bg-[#143326] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Approve & Sign (1-Tap)
                      </button>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleDecide(item.id, 'decline')}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#FCA5A5] bg-white px-3 py-2 text-xs font-medium text-[#991B1B] hover:bg-[#FEF2F2] disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        Decline
                      </button>
                    </div>
                  ) : (
                    <div className="text-xs text-[#64748B]">
                      Decided by {item.decidedBy} · {formatDateTime(item.decidedAt)}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
