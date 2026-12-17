import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  CloudRain,
  CreditCard,
  FileSignature,
  Printer,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type {
  ApprovalItem,
  ChangeOrder,
  DemoUser,
  EventOrder,
  PaymentItem,
} from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatCents, formatDateTime, formatShortDate, humanizeKey } from '../lib/format.ts';

interface Props {
  token: string;
  user: DemoUser;
  users: DemoUser[];
  activeBriefId: string | null;
  onSwitchUser: (email: string) => void;
  onRefreshGlobal: () => void;
}

export const PaymentsPage: React.FC<Props> = ({
  token,
  user,
  users,
  activeBriefId,
  onSwitchUser,
  onRefreshGlobal,
}) => {
  const isOrganizerSide =
    user.role === 'organizer' ||
    user.role === 'organizer_approver' ||
    user.role === 'squeez_ops' ||
    user.role === 'admin';

  const [approvals, setApprovals] = useState<ApprovalItem[]>([]);
  const [orders, setOrders] = useState<EventOrder[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [changeOrders, setChangeOrders] = useState<ChangeOrder[]>([]);

  // Signing consent
  const [consentAccepted, setConsentAccepted] = useState(false);

  // Loyalty points (never display dollar conversion rates!)
  const [loyalty, setLoyalty] = useState<{
    programName: string;
    pointsBalance: number;
    eligibleForDeposit: boolean;
    eligibleForBalance: boolean;
  } | null>(null);
  const [pointsToApply, setPointsToApply] = useState('5000');

  // Change order & Final Count Lock
  const [changeHeadcount, setChangeHeadcount] = useState('112');
  const [changeMealGuests, setChangeMealGuests] = useState('18');
  const [roomsPickedUp, setRoomsPickedUp] = useState('13');
  const [incidentalsDollars, setIncidentalsDollars] = useState('250');

  // Event sheet preview
  const [eventSheet, setEventSheet] = useState<Awaited<ReturnType<typeof api.getEventSheet>>['eventSheet'] | null>(null);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadOrdersAndApprovals = async () => {
    setErrorMsg(null);
    try {
      const [apprRes, ordRes] = await Promise.all([
        api.listApprovals(token).catch(() => ({ approvals: [] as ApprovalItem[] })),
        api.listOrders(token).catch(() => ({ orders: [] as EventOrder[] })),
      ]);
      setApprovals(apprRes.approvals ?? []);
      const list = ordRes.orders ?? [];
      setOrders(list);

      const preferred =
        (activeBriefId ? list.find((o) => o.briefId === activeBriefId) : null) ??
        list[0] ??
        null;
      if (preferred) {
        setSelectedOrderId((prev) => (prev && list.some((o) => o.id === prev) ? prev : preferred.id));
      } else {
        setSelectedOrderId(null);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load payment summary.');
    }
  };

  useEffect(() => {
    void loadOrdersAndApprovals();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user.id, activeBriefId]);

  const activeOrder = orders.find((o) => o.id === selectedOrderId) ?? orders[0] ?? null;

  const loadOrderDetail = async (orderId: string, orgName: string) => {
    try {
      const [detail, loy] = await Promise.all([
        api.getOrderDetail(token, orderId),
        api.getLoyalty(token, orgName).catch(() => null),
      ]);
      setPayments(detail.payments ?? []);
      setChangeOrders(detail.changeOrders ?? []);
      setLoyalty(loy);
      setChangeHeadcount(String(detail.order.lockedHeadcount?.golfers ?? detail.order.proposalSnapshot.headcountRange.expected));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load order payments.');
    }
  };

  useEffect(() => {
    if (activeOrder) {
      void loadOrderDetail(activeOrder.id, activeOrder.organizationName);
    } else {
      setPayments([]);
      setChangeOrders([]);
    }
  }, [activeOrder?.id, token]);

  const handleDecideApproval = async (id: string, decision: 'approve' | 'decline') => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.decideApproval(token, id, decision, `${decision} via Payment & Approval Summary`);
      await loadOrdersAndApprovals();
      onRefreshGlobal();
      setStatusMsg(
        res.order
          ? `Approved & signed! Event Agreement ${res.order.id} is ready for checkout.`
          : `Request marked ${humanizeKey(res.approval.status)}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process decision.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOrder = async () => {
    if (!activeOrder) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.signOrder(token, activeOrder.id, {
        consentAccepted,
        cardVersionSeen: activeOrder.approvalCardVersion,
      });
      await loadOrdersAndApprovals();
      await loadOrderDetail(activeOrder.id, activeOrder.organizationName);
      onRefreshGlobal();
      setStatusMsg('Agreement signed with scheduled-payment consent. You may now complete deposit checkout.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Signing failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckout = async (paymentId: string, outcome: 'success' | 'fail_declined') => {
    if (!activeOrder) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.checkoutPayment(token, paymentId, { simulateOutcome: outcome });
      await loadOrdersAndApprovals();
      await loadOrderDetail(activeOrder.id, activeOrder.organizationName);
      onRefreshGlobal();
      if (res.payment.state === 'captured') {
        setStatusMsg(`${res.payment.label} paid (${formatCents(res.payment.amountCents)}). Hold converted to confirmed booking.`);
      } else {
        setErrorMsg(`Simulated payment declined: ${res.payment.failureReason ?? 'Retry needed'}. Your date hold remains protected while retrying.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Payment processing failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRedeemPoints = async (paymentId: string) => {
    if (!activeOrder) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.redeemLoyalty(token, paymentId, Math.max(100, Number(pointsToApply) || 5000));
      await loadOrderDetail(activeOrder.id, activeOrder.organizationName);
      setStatusMsg(`Applied ${res.pointsRedeemed.toLocaleString()} loyalty points. Remaining cash due: ${formatCents(res.remainingCashDueCents)}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not apply loyalty points.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAndApplyHeadcount = async () => {
    if (!activeOrder) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const co = await api.createChangeOrder(token, {
        orderId: activeOrder.id,
        changeType: 'headcount',
        newPrimaryCount: Number(changeHeadcount) || 112,
        newSecondaryCount: Number(changeMealGuests) || 0,
        description: `Updated count to ${changeHeadcount} golfers and ${changeMealGuests} meal guests`,
      });
      await api.applyChangeOrder(token, co.changeOrder.id);
      await loadOrdersAndApprovals();
      await loadOrderDetail(activeOrder.id, activeOrder.organizationName);
      setStatusMsg(`Change order applied (${co.changeOrder.beforeSummary} -> ${co.changeOrder.afterSummary}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update count.');
    } finally {
      setBusy(false);
    }
  };

  const handleLockFinalCount = async () => {
    if (!activeOrder) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.lockFinalCount(token, activeOrder.id, {
        golfers: Number(changeHeadcount) || 112,
        mealOnlyGuests: Number(changeMealGuests) || 0,
        roomsPickedUp: activeOrder.acceptedTerms.roomBlock ? Number(roomsPickedUp) || 13 : undefined,
      });
      await loadOrdersAndApprovals();
      await loadOrderDetail(activeOrder.id, activeOrder.organizationName);
      onRefreshGlobal();
      setStatusMsg(
        `Final count locked at ${res.order.lockedHeadcount?.golfers} golfers.` +
          (res.attritionResult
            ? ` Room block attrition check: ${res.attritionResult.roomsOwedPerNight} rooms owed/night.`
            : ''),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to lock final count.');
    } finally {
      setBusy(false);
    }
  };

  const handleViewEventSheet = async () => {
    if (!activeOrder) return;
    setBusy(true);
    try {
      const res = await api.getEventSheet(token, activeOrder.id);
      setEventSheet(res.eventSheet);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load event sheet.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteSettlement = async () => {
    if (!activeOrder) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const cents = Math.max(0, Math.round((Number(incidentalsDollars) || 0) * 100));
      await api.completeOrder(token, activeOrder.id, cents);
      await loadOrdersAndApprovals();
      await loadOrderDetail(activeOrder.id, activeOrder.organizationName);
      onRefreshGlobal();
      setStatusMsg('Event settled and final reconciliation receipt recorded.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not complete settlement.');
    } finally {
      setBusy(false);
    }
  };

  const handleWeatherReschedule = async () => {
    if (!activeOrder) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await api.declareWeather(token, activeOrder.id, {
        timing: 'before_start',
        selectedOption: 'reschedule',
      });
      await loadOrdersAndApprovals();
      setStatusMsg(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not apply weather policy.');
    } finally {
      setBusy(false);
    }
  };

  const handleVoidDemo = async () => {
    if (!activeOrder) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.voidTestOrder(token, activeOrder.id);
      await loadOrdersAndApprovals();
      await loadOrderDetail(activeOrder.id, activeOrder.organizationName);
      setStatusMsg('Simulated post-approval price adjustment (+$150). Prior approval voided; re-signing required before payment.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not run term-change check.');
    } finally {
      setBusy(false);
    }
  };

  const financeApprover = users.find((u) => u.role === 'organizer_approver');
  const gmUser = users.find((u) => u.role === 'venue_gm');
  const opsUser = users.find((u) => u.role === 'squeez_ops');

  const organizerSigned = Boolean(activeOrder?.signatures.some((s) => s.party === 'organizer'));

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
          <h1 className="font-display text-2xl font-bold text-[#0F172A]">Payments & Approvals</h1>
          <p className="text-sm text-[#475569] mt-1">
            Review items waiting for sign-off, approve event agreements, and manage deposit and balance payments.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {financeApprover && (
            <button
              type="button"
              onClick={() => onSwitchUser(financeApprover.email)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              View as Finance Approver
            </button>
          )}
          {gmUser && (
            <button
              type="button"
              onClick={() => onSwitchUser(gmUser.email)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              View as Course GM
            </button>
          )}
          {opsUser && (
            <button
              type="button"
              onClick={() => onSwitchUser(opsUser.email)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              View All Queues (Ops)
            </button>
          )}
        </div>
      </div>

      {/* Pending Approvals Section */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#0F172A]">
                Pending Approvals ({approvals.filter((a) => a.status === 'pending').length})
              </h2>
              <p className="text-xs text-[#64748B]">
                Items outside automatic limits route to a designated person for 1-tap approval. Viewing queue for {user.name}.
              </p>
            </div>
          </div>
        </div>

        {approvals.length === 0 ? (
          <div className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-4 text-xs text-[#64748B]">
            No approval items pending for {user.name}.
          </div>
        ) : (
          <div className="space-y-3">
            {approvals.map((item) => (
              <div
                key={item.id}
                className="rounded-lg border border-[#E2E8F0] bg-[#FAF9F5] p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                    <span className="font-semibold text-[#1B4332]">{humanizeKey(item.party)} Approval</span>
                    <span>·</span>
                    <span>{humanizeKey(item.reasonCode)}</span>
                    <span>·</span>
                    <span>Due {formatDateTime(item.dueAt)}</span>
                  </div>
                  <div className="font-display text-sm font-semibold text-[#0F172A]">{item.summary}</div>
                  <div className="text-xs text-[#475569]">Recommendation: {item.deskRecommendation}</div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="font-mono text-base font-bold text-[#0F172A] tabular-nums">
                    {item.estimatedValueCents > 0 ? formatCents(item.estimatedValueCents) : 'Policy Review'}
                  </div>
                  {item.status === 'pending' ? (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDecideApproval(item.id, 'approve')}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Approve & Sign
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDecideApproval(item.id, 'decline')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#FCA5A5] bg-white px-3 py-2 text-xs font-semibold text-[#991B1B] hover:bg-[#FEF2F2] disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        Decline
                      </button>
                    </div>
                  ) : (
                    <span className="rounded bg-[#E2E8F0] px-2.5 py-1 text-xs font-medium text-[#334155]">
                      {humanizeKey(item.status)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Payment Summary & Event Agreement */}
      {activeOrder ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Event Agreement Summary */}
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-[#0F172A]">Event Agreement</h2>
                {orders.length > 1 && (
                  <select
                    aria-label="Select event agreement"
                    value={activeOrder.id}
                    onChange={(e) => setSelectedOrderId(e.target.value)}
                    className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs text-[#0F172A]"
                  >
                    {orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.organizationName} — {o.venueName}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {activeOrder.approvalVoided && (
                <div className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-start gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <strong>New Approval Required:</strong> {activeOrder.approvalVoidReason ?? 'Pricing changed after prior sign-off.'}
                  </div>
                </div>
              )}

              <div className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-display text-base font-bold text-[#0F172A]">{activeOrder.venueName}</div>
                    <div className="text-xs text-[#64748B]">
                      {activeOrder.organizationName} · {formatShortDate(activeOrder.proposalSnapshot.date)} ·{' '}
                      {activeOrder.proposalSnapshot.start.time}
                    </div>
                  </div>
                  <span className="rounded-md bg-[#E6F4EA] px-2 py-0.5 text-[11px] font-semibold text-[#1B4332]">
                    {humanizeKey(activeOrder.status)}
                  </span>
                </div>

                <div className="pt-2 border-t border-[#E2E8F0] flex items-baseline justify-between">
                  <span className="text-xs text-[#475569]">All-In Event Total</span>
                  <span className="font-mono text-xl font-bold text-[#0F172A] tabular-nums">
                    {formatCents(activeOrder.proposalSnapshot.allInTotalCents)}
                  </span>
                </div>
                <div className="text-xs text-[#64748B]">
                  Payment collector: {activeOrder.merchantOfRecord === 'squeez' ? 'TeeTalk / Squeez (Default)' : 'Venue Direct'}
                </div>
              </div>

              <div className="text-xs text-[#475569] space-y-1.5">
                <div><strong>Deposit Schedule:</strong> {activeOrder.acceptedTerms.depositSchedule.value}</div>
                <div><strong>Cancellation Policy:</strong> {activeOrder.acceptedTerms.cancellationLadder.value}</div>
                <div><strong>Weather Policy:</strong> {activeOrder.acceptedTerms.weatherPolicy.value}</div>
              </div>

              {/* Signatures */}
              <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                <div className="text-xs font-semibold text-[#0F172A]">Signatures (Simulated Electronic Sign-Off)</div>
                {activeOrder.signatures.length === 0 ? (
                  <div className="text-xs text-[#64748B]">Awaiting signatures.</div>
                ) : (
                  activeOrder.signatures.map((s, idx) => (
                    <div key={idx} className="rounded bg-[#FAF9F5] px-3 py-2 text-xs text-[#334155]">
                      <strong>{humanizeKey(s.party)}:</strong> {s.signerName} ({humanizeKey(s.method)}) ·{' '}
                      {formatDateTime(s.signedAt)}
                    </div>
                  ))
                )}
              </div>

              {isOrganizerSide && (!organizerSigned || activeOrder.approvalVoided) && (
                <div className="pt-3 border-t border-[#E2E8F0] space-y-3">
                  <label className="flex items-start gap-2 text-xs text-[#334155] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentAccepted}
                      onChange={(e) => setConsentAccepted(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      I agree to the deposit due today and authorize scheduled balance charges on the locked count with 3 days’ advance notice.
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={busy || !consentAccepted}
                    onClick={handleSignOrder}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#143326] disabled:opacity-50"
                  >
                    <FileSignature className="h-4 w-4" aria-hidden="true" />
                    Approve & Sign Agreement
                  </button>
                </div>
              )}

              <div className="pt-2 border-t border-[#E2E8F0] flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleViewEventSheet}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  Event Sheet
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleVoidDemo}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC]"
                >
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  Test Post-Approval Change
                </button>
              </div>
            </div>
          </div>

          {/* Right: Payment Schedule, Loyalty, Final Count & Settlement */}
          <div className="lg:col-span-7 space-y-5">
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-base font-semibold text-[#0F172A]">Payment Summary</h2>
                    <p className="text-xs text-[#64748B]">
                      Hosted payment checkout (simulated for demo — no real card data is entered or stored).
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                {payments.map((p) => {
                  const isPaid = p.state === 'captured' || p.state === 'settled';
                  return (
                    <div
                      key={p.id}
                      className="rounded-lg border border-[#E2E8F0] bg-[#FAF9F5] p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-display text-sm font-semibold text-[#0F172A]">{p.label}</span>
                          <span
                            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                              isPaid
                                ? 'bg-[#E6F4EA] text-[#1B4332]'
                                : p.state === 'retrying' || p.state === 'failed'
                                ? 'bg-[#FEF2F2] text-[#991B1B]'
                                : 'bg-[#F1F5F9] text-[#475569]'
                            }`}
                          >
                            {humanizeKey(p.state)}
                          </span>
                        </div>
                        <div className="text-xs text-[#64748B]">
                          {p.amountRule} · Due {formatShortDate(p.dueAt)}
                          {p.pointsApplied ? ` · ${p.pointsApplied.toLocaleString()} loyalty points applied` : ''}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-base font-bold text-[#0F172A] tabular-nums mr-2">
                          {formatCents(p.amountCents)}
                        </span>
                        {!isPaid && (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleCheckout(p.id, 'success')}
                              className="rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-50"
                            >
                              Pay Now (Simulated)
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleCheckout(p.id, 'fail_declined')}
                              className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-2 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-50"
                            >
                              Test Card Retry
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Loyalty Points Redemption */}
              {loyalty && payments.some((p) => p.state !== 'captured' && p.state !== 'settled') && (
                <div className="rounded-lg border border-[#B48A3E]/35 bg-[#FDF8EE] p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Award className="h-5 w-5 text-[#8C6823]" aria-hidden="true" />
                    <div>
                      <div className="text-xs font-semibold text-[#0F172A]">
                        {loyalty.programName}: {loyalty.pointsBalance.toLocaleString()} Points Available
                      </div>
                      <div className="text-[11px] text-[#64748B]">
                        Apply member points toward your deposit or balance inside your program.
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      aria-label="Loyalty points to apply"
                      value={pointsToApply}
                      onChange={(e) => setPointsToApply(e.target.value)}
                      className="w-24 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const target = payments.find((p) => p.state !== 'captured' && p.state !== 'settled');
                        if (target) void handleRedeemPoints(target.id);
                      }}
                      className="rounded-lg bg-[#8C6823] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                    >
                      Apply Points
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Final Count, Change Orders & Settlement */}
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
              <h3 className="font-display text-base font-semibold text-[#0F172A]">
                Final Count Lock, Weather & Settlement
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="final-golfers" className="block text-xs font-medium text-[#475569] mb-1">
                    Confirmed Golfers
                  </label>
                  <input
                    id="final-golfers"
                    type="number"
                    value={changeHeadcount}
                    onChange={(e) => setChangeHeadcount(e.target.value)}
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="final-guests" className="block text-xs font-medium text-[#475569] mb-1">
                    Meal-Only Guests
                  </label>
                  <input
                    id="final-guests"
                    type="number"
                    value={changeMealGuests}
                    onChange={(e) => setChangeMealGuests(e.target.value)}
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums"
                  />
                </div>
                {activeOrder.acceptedTerms.roomBlock ? (
                  <div>
                    <label htmlFor="final-rooms" className="block text-xs font-medium text-[#475569] mb-1">
                      Rooms Picked Up
                    </label>
                    <input
                      id="final-rooms"
                      type="number"
                      value={roomsPickedUp}
                      onChange={(e) => setRoomsPickedUp(e.target.value)}
                      className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums"
                    />
                  </div>
                ) : (
                  <div>
                    <label htmlFor="day-inc" className="block text-xs font-medium text-[#475569] mb-1">
                      Day-of Incidentals ($)
                    </label>
                    <input
                      id="day-inc"
                      type="number"
                      value={incidentalsDollars}
                      onChange={(e) => setIncidentalsDollars(e.target.value)}
                      className="w-full rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCreateAndApplyHeadcount}
                  className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  Apply Count Change
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleLockFinalCount}
                  className="rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#143326]"
                >
                  Lock Final Count & Update Balance
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleWeatherReschedule}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC]"
                >
                  <CloudRain className="h-3.5 w-3.5" aria-hidden="true" />
                  Weather Reschedule
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCompleteSettlement}
                  className="rounded-lg border border-[#1B4332] bg-white px-3 py-2 text-xs font-semibold text-[#1B4332] hover:bg-[#FAF9F5]"
                >
                  Settle & Close Event
                </button>
              </div>

              {changeOrders.length > 0 && (
                <div className="text-xs text-[#475569] pt-2 border-t border-[#E2E8F0] space-y-1">
                  <div className="font-semibold text-[#0F172A]">Applied Change Orders</div>
                  {changeOrders.map((co) => (
                    <div key={co.id} className="flex justify-between">
                      <span>{co.description}</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {co.priceDifferenceCents >= 0 ? '+' : ''}
                        {formatCents(co.priceDifferenceCents)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {activeOrder.settlement && (
                <div className="rounded-lg bg-[#E6F4EA] border border-[#1B4332]/25 p-3.5 text-xs text-[#1B4332] space-y-1">
                  <div className="font-semibold">Final Settlement Recorded</div>
                  <div className="tabular-nums">
                    Gross Captured: {formatCents(activeOrder.settlement.grossCapturedCents)} · Venue Payout:{' '}
                    {formatCents(activeOrder.settlement.operatorPayoutCents)}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
          No Event Agreements created yet. Accept an offer on the Proposals page to review and pay.
        </div>
      )}

      {/* Printable Event Sheet Drawer */}
      {eventSheet && (
        <div className="rounded-xl border border-[#1B4332] bg-white p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-display text-lg font-bold text-[#0F172A]">
                Day-of Event Sheet — {eventSheet.venueName}
              </h3>
              <p className="text-xs text-[#64748B]">
                {eventSheet.organization} · {formatShortDate(eventSheet.eventDate)} · {eventSheet.start.time} ({humanizeKey(eventSheet.start.type)})
              </p>
            </div>
            <div className="flex gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Print Sheet
              </button>
              <button
                type="button"
                onClick={() => setEventSheet(null)}
                className="rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-xs font-medium text-[#0F172A]"
              >
                Close
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs text-[#334155]">
            <div className="rounded-lg bg-[#FAF9F5] p-3.5 space-y-1">
              <div className="font-semibold text-[#0F172A]">Final Counts & Format</div>
              <div>Golfers: {eventSheet.counts.golfers} · Meal Guests: {eventSheet.counts.mealOnlyGuests}</div>
              <div>Format: {humanizeKey(eventSheet.format)}</div>
              <div>Weather Procedure: {eventSheet.weatherProcedure}</div>
            </div>
            <div className="rounded-lg bg-[#FAF9F5] p-3.5 space-y-1">
              <div className="font-semibold text-[#0F172A]">Operations Checklist</div>
              <ul className="list-disc pl-4 space-y-0.5">
                {eventSheet.checklistItems.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
