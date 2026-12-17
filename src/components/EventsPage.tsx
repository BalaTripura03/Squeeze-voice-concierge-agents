import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Bell,
  CalendarCheck,
  CheckCircle2,
  Clock,
  Lock,
  Plus,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { Brief, DemoUser, EventOrder, Milestone } from '../../shared/types.ts';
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

const EVENT_TYPES = [
  { value: 'charity_tournament', label: 'Charity Tournament' },
  { value: 'corporate_outing', label: 'Corporate Outing' },
  { value: 'social_party', label: 'Social Party' },
  { value: 'youth_party', label: 'Youth Bay Party' },
];

export const EventsPage: React.FC<Props> = ({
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
  const [orders, setOrders] = useState<EventOrder[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'planning' | 'proposed' | 'confirmed'>('all');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Inline Create Event Request Form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState('charity_tournament');
  const [newGolfersMin, setNewGolfersMin] = useState('80');
  const [newGolfersMax, setNewGolfersMax] = useState('100');
  const [newMealGuests, setNewMealGuests] = useState('15');
  const [newMaxBudgetDollars, setNewMaxBudgetDollars] = useState('165');
  const [newAge18Plus, setNewAge18Plus] = useState(true);

  const loadData = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [ordersRes, briefsRes] = await Promise.all([
        api.listOrders(token).catch(() => ({ orders: [] as EventOrder[] })),
        isOrganizer ? api.listBriefs(token) : Promise.resolve({ briefs: [] as Brief[] }),
      ]);
      setOrders(ordersRes.orders ?? []);
      setBriefs(briefsRes.briefs ?? []);

      if (briefsRes.briefs.length > 0) {
        const chosen =
          briefsRes.briefs.find((b) => b.id === activeBriefId) ?? briefsRes.briefs[0];
        if (chosen && chosen.id !== activeBriefId) {
          onSelectBriefId(chosen.id);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load events.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user.id]);

  const selectedBrief = briefs.find((b) => b.id === activeBriefId) ?? briefs[0] ?? null;
  const linkedOrder = selectedBrief
    ? orders.find((o) => o.briefId === selectedBrief.id) ?? null
    : orders[0] ?? null;

  useEffect(() => {
    if (!linkedOrder) {
      setMilestones([]);
      return;
    }
    api
      .getOrderDetail(token, linkedOrder.id)
      .then((res) => setMilestones(res.milestones ?? []))
      .catch(() => setMilestones([]));
  }, [token, linkedOrder?.id]);

  const handleCreateEventRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newType === 'youth_party' && !newAge18Plus) {
      setErrorMsg('An adult organizer (18 or older) must confirm before saving a youth event.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const created = await api.createBrief(token, {
        door: 'white_label',
        eventType: newType,
        eventName: newName.trim() || `${user.organization} Golf Event`,
      });
      const minG = Math.max(1, Number(newGolfersMin) || 24);
      const maxG = Math.max(minG, Number(newGolfersMax) || minG);
      const mealG = Math.max(0, Number(newMealGuests) || 0);
      const maxCents = Math.max(2500, Math.round((Number(newMaxBudgetDollars) || 150) * 100));
      const now = new Date().toISOString();

      await api.updateBrief(token, created.brief.id, {
        attendees: {
          value: {
            ...created.brief.attendees.value,
            golfersMin: minG,
            golfersMax: maxG,
            mealOnlyGuests: mealG,
            guestAgeRange: newType === 'youth_party' ? '10 to 12' : undefined,
          },
          source: 'organizer_said',
          status: 'confirmed',
          shareable: true,
          updatedAt: now,
        },
        startType: {
          value: newType === 'youth_party' ? 'bays' : maxG >= 24 ? 'shotgun' : 'tee_times',
          source: 'organizer_said',
          status: 'confirmed',
          shareable: true,
          updatedAt: now,
        },
        budgetCeilingPerPlayerCents: {
          value: maxCents,
          source: 'organizer_said',
          status: 'confirmed',
          shareable: false,
          updatedAt: now,
        },
        organizerAge18Plus:
          newType === 'youth_party'
            ? {
                value: true,
                source: 'organizer_said',
                status: 'confirmed',
                shareable: true,
                updatedAt: now,
              }
            : undefined,
      });

      await loadData();
      onSelectBriefId(created.brief.id);
      setShowCreateForm(false);
      setNewName('');
      setStatusMsg('Event request created. Confirm requirements below or refine with the Concierge Agent.');
      onRefreshGlobal();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create event request.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmBrief = async (briefId: string) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await api.confirmBrief(token, briefId);
      await loadData();
      setStatusMsg('Event requirements confirmed. Ready to match golf venues.');
      onRefreshGlobal();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not confirm requirements.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemindMilestone = async (msId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.remindMilestone(token, msId);
      if (linkedOrder) {
        const detail = await api.getOrderDetail(token, linkedOrder.id);
        setMilestones(detail.milestones ?? []);
      }
      setStatusMsg('Milestone reminder queued for delivery.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send reminder.');
    } finally {
      setBusy(false);
    }
  };

  const filteredBriefs = briefs.filter((b) => {
    const q = searchTerm.trim().toLowerCase();
    const matchesSearch =
      !q ||
      b.eventName.value.toLowerCase().includes(q) ||
      b.organizerContact.organization.toLowerCase().includes(q) ||
      humanizeKey(b.eventType.value).toLowerCase().includes(q);
    if (!matchesSearch) return false;

    if (statusFilter === 'planning') return b.state === 'draft' || b.state === 'ready' || b.state === 'requested';
    if (statusFilter === 'proposed') return b.state === 'proposed' || b.state === 'negotiating' || b.state === 'with_team';
    if (statusFilter === 'confirmed') return ['accepted', 'signed', 'confirmed', 'final', 'completed'].includes(b.state);
    return true;
  });

  const organizerDemo = users.find((u) => u.role === 'organizer') ?? users[0];

  if (!isOrganizer) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0F172A]">Events & Bookings</h1>
            <p className="text-sm text-[#475569] mt-1">
              Viewing confirmed bookings for {user.organization}. Switch to an organizer persona to create or edit private event requests.
            </p>
          </div>
          {organizerDemo && (
            <button
              type="button"
              onClick={() => onSwitchUser(organizerDemo.email)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#143326]"
            >
              Switch to Organizer View ({organizerDemo.firstName})
            </button>
          )}
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#0F172A]">Venue Event Orders ({orders.length})</h2>
          {orders.length === 0 ? (
            <p className="text-sm text-[#64748B]">No active event orders for this venue yet.</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {orders.map((o) => (
                <div key={o.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-[#0F172A]">{o.organizationName} · {o.venueName}</div>
                    <div className="text-xs text-[#64748B] mt-0.5">
                      {formatShortDate(o.proposalSnapshot.date)} · {o.proposalSnapshot.headcountRange.expected} participants · Status: {humanizeKey(o.status)}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                      {formatCents(o.proposalSnapshot.allInTotalCents)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate('payments')}
                      className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                    >
                      Open Payment Summary
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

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
          <h1 className="font-display text-2xl font-bold text-[#0F172A]">Events</h1>
          <p className="text-sm text-[#475569] mt-1">
            Create, review, and track your golf event requests from initial brief through confirmation and event-day readiness.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          className="inline-flex items-center gap-2 rounded-lg bg-[#1B4332] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#143326]"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {showCreateForm ? 'Close Form' : 'Create Event Request'}
        </button>
      </div>

      {/* Inline Create Event Request Form */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateEventRequest}
          className="rounded-xl border border-[#B48A3E]/50 bg-white p-6 space-y-4 shadow-sm"
        >
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">Create Event Request</h2>
            <p className="text-xs text-[#64748B]">
              Enter key event details below. Private budget limits stay strictly with your Concierge and are never shared with venues.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label htmlFor="ev-name" className="block text-xs font-medium text-[#334155] mb-1">
                Event Name
              </label>
              <input
                id="ev-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g., Spring Charity Classic"
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm text-[#0F172A] focus:border-[#1B4332] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="ev-type" className="block text-xs font-medium text-[#334155] mb-1">
                Event Type
              </label>
              <select
                id="ev-type"
                value={newType}
                onChange={(e) => setNewType(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
              >
                {EVENT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ev-max-budget" className="block text-xs font-medium text-[#334155] mb-1">
                Private Max Budget per Player ($)
              </label>
              <input
                id="ev-max-budget"
                type="number"
                min={25}
                value={newMaxBudgetDollars}
                onChange={(e) => setNewMaxBudgetDollars(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="ev-gmin" className="block text-xs font-medium text-[#334155] mb-1">
                Minimum Golfers / Players
              </label>
              <input
                id="ev-gmin"
                type="number"
                min={4}
                value={newGolfersMin}
                onChange={(e) => setNewGolfersMin(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="ev-gmax" className="block text-xs font-medium text-[#334155] mb-1">
                Expected / Max Golfers
              </label>
              <input
                id="ev-gmax"
                type="number"
                min={4}
                value={newGolfersMax}
                onChange={(e) => setNewGolfersMax(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="ev-meal" className="block text-xs font-medium text-[#334155] mb-1">
                Non-Golf Lunch / Dinner Guests
              </label>
              <input
                id="ev-meal"
                type="number"
                min={0}
                value={newMealGuests}
                onChange={(e) => setNewMealGuests(e.target.value)}
                className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm font-mono tabular-nums"
              />
            </div>
          </div>

          {newType === 'youth_party' && (
            <label className="flex items-center gap-2 text-xs text-[#334155] bg-[#FAF9F5] p-3 rounded-lg border border-[#E2E8F0]">
              <input
                type="checkbox"
                checked={newAge18Plus}
                onChange={(e) => setNewAge18Plus(e.target.checked)}
              />
              <span>I confirm I am an adult organizer (18 or older). No personal details of youth guests will be collected.</span>
            </label>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-medium text-[#334155] hover:bg-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-semibold text-white hover:bg-[#143326] disabled:opacity-50"
            >
              Save Event Request
            </button>
          </div>
        </form>
      )}

      {/* Search and filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search events by name, organization, or type..."
            className="w-full rounded-lg border border-[#CBD5E1] pl-9 pr-3 py-1.5 text-sm text-[#0F172A] focus:border-[#1B4332] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['all', 'All Events'],
              ['planning', 'Planning'],
              ['proposed', 'Offers Open'],
              ['confirmed', 'Confirmed'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                statusFilter === key
                  ? 'bg-[#1B4332] text-white'
                  : 'bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split View */}
      {loading ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
          Loading event requests...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Event Requests List */}
          <div className="lg:col-span-5 space-y-3">
            {filteredBriefs.length === 0 ? (
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 text-center space-y-3">
                <CalendarCheck className="h-8 w-8 text-[#94A3B8] mx-auto" aria-hidden="true" />
                <div className="text-sm font-medium text-[#0F172A]">No matching event requests</div>
                <p className="text-xs text-[#64748B]">
                  Start a new conversation with the Concierge Agent or create an event request above.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('concierge')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#143326]"
                >
                  Talk to Concierge
                </button>
              </div>
            ) : (
              filteredBriefs.map((b) => {
                const isSelected = selectedBrief?.id === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onSelectBriefId(b.id)}
                    className={`w-full text-left rounded-xl border p-4 transition-colors ${
                      isSelected
                        ? 'border-[#1B4332] bg-white ring-1 ring-[#1B4332]'
                        : 'border-[#E2E8F0] bg-white hover:border-[#94A3B8]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-display text-sm font-semibold text-[#0F172A]">
                          {b.eventName.value}
                        </div>
                        <div className="text-xs text-[#64748B] mt-0.5">
                          {humanizeKey(b.eventType.value)} · {b.organizerContact.organization}
                        </div>
                      </div>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${
                          ['accepted', 'signed', 'confirmed', 'final', 'completed'].includes(b.state)
                            ? 'bg-[#E6F4EA] text-[#1B4332]'
                            : b.state === 'proposed' || b.state === 'negotiating'
                            ? 'bg-[#FDF8EE] text-[#8C6823]'
                            : 'bg-[#F1F5F9] text-[#475569]'
                        }`}
                      >
                        {humanizeKey(b.state)}
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-[#475569]">
                      <span className="tabular-nums">
                        {b.attendees.value.golfersMin}–{b.attendees.value.golfersMax} players
                        {b.attendees.value.mealOnlyGuests > 0 ? ` + ${b.attendees.value.mealOnlyGuests} guests` : ''}
                      </span>
                      <span>·</span>
                      <span>{b.dates.value.exactDate ? formatShortDate(b.dates.value.exactDate) : 'Flexible window'}</span>
                    </div>
                    <div className="mt-2 text-xs text-[#1B4332] font-medium truncate">
                      Next: {b.nextStep}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Event Detail Card */}
          <div className="lg:col-span-7 space-y-5">
            {selectedBrief ? (
              <>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-[#F1F5F9] px-2 py-0.5 text-xs font-medium text-[#334155]">
                          {humanizeKey(selectedBrief.eventType.value)}
                        </span>
                        <span className="rounded-md bg-[#E6F4EA] px-2 py-0.5 text-xs font-medium text-[#1B4332]">
                          {humanizeKey(selectedBrief.state)}
                        </span>
                      </div>
                      <h2 className="font-display text-xl font-bold text-[#0F172A] mt-2">
                        {selectedBrief.eventName.value}
                      </h2>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        Organizer: {selectedBrief.organizerContact.firstName} ({selectedBrief.organizerContact.organization})
                        {selectedBrief.organizerContact.verified ? ' · Contact Verified' : ' · Verification Pending'}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {selectedBrief.state === 'draft' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleConfirmBrief(selectedBrief.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Confirm Requirements
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onNavigate('venues')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#1B4332] bg-white px-3.5 py-2 text-xs font-semibold text-[#1B4332] hover:bg-[#FAF9F5]"
                      >
                        Find Matching Venues
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('concierge')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC]"
                      >
                        Refine in Concierge
                      </button>
                    </div>
                  </div>

                  {/* Structured Summary Grid */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-3.5">
                      <div className="text-[11px] font-medium uppercase tracking-wide text-[#64748B]">Date & Format</div>
                      <div className="text-sm font-semibold text-[#0F172A] mt-1">
                        {selectedBrief.dates.value.exactDate
                          ? formatShortDate(selectedBrief.dates.value.exactDate)
                          : `${selectedBrief.dates.value.windowStart ?? 'Flexible'} to ${selectedBrief.dates.value.windowEnd ?? 'TBD'}`}
                      </div>
                      <div className="text-xs text-[#475569] mt-0.5">
                        {humanizeKey(selectedBrief.daypart.value)} · {humanizeKey(selectedBrief.startType.value)} · {humanizeKey(selectedBrief.format.value)}
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-3.5">
                      <div className="text-[11px] font-medium uppercase tracking-wide text-[#64748B]">Attendee Groups</div>
                      <div className="text-sm font-semibold text-[#0F172A] mt-1 tabular-nums">
                        {selectedBrief.attendees.value.golfersMin}–{selectedBrief.attendees.value.golfersMax} Golfers / Players
                      </div>
                      <div className="text-xs text-[#475569] mt-0.5 tabular-nums">
                        Meal-only guests: {selectedBrief.attendees.value.mealOnlyGuests} · Reception: {selectedBrief.attendees.value.receptionGuests}
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-3.5">
                      <div className="text-[11px] font-medium uppercase tracking-wide text-[#64748B]">Included Needs</div>
                      <div className="text-sm font-semibold text-[#0F172A] mt-1">
                        {selectedBrief.mealsAndBar.value.length > 0
                          ? selectedBrief.mealsAndBar.value.map(humanizeKey).join(', ')
                          : 'Golf & standard setup'}
                      </div>
                      <div className="text-xs text-[#475569] mt-0.5">
                        Spaces: {selectedBrief.spacesWanted.value.length > 0 ? selectedBrief.spacesWanted.value.map(humanizeKey).join(', ') : 'Standard'}
                      </div>
                    </div>

                    <div className="rounded-lg bg-[#FDF8EE] border border-[#B48A3E]/30 p-3.5">
                      <div className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-[#8C6823]">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        Private Budget Ceiling
                      </div>
                      <div className="font-mono text-sm font-bold text-[#0F172A] mt-1 tabular-nums">
                        {selectedBrief.budgetCeilingPerPlayerCents.value > 0
                          ? `${formatCents(selectedBrief.budgetCeilingPerPlayerCents.value)} / player`
                          : 'Not set'}
                      </div>
                      <div className="text-xs text-[#64748B] mt-0.5">Kept confidential — never sent to venues</div>
                    </div>
                  </div>

                  {/* Charity / Safety Status */}
                  <div className="flex flex-wrap items-center gap-4 text-xs text-[#475569] pt-2 border-t border-[#E2E8F0]">
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                      Contact Verification:{' '}
                      <strong className="text-[#0F172A]">
                        {selectedBrief.organizerContact.verified ? 'Verified' : 'Action needed in Concierge'}
                      </strong>
                    </span>
                    {selectedBrief.charity && selectedBrief.charity.status !== 'not_claimed' && (
                      <span>
                        Nonprofit Status: <strong className="text-[#0F172A]">{humanizeKey(selectedBrief.charity.status)}</strong>
                      </span>
                    )}
                  </div>
                </div>

                {/* Linked Order & Milestones */}
                {linkedOrder && (
                  <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-display text-base font-semibold text-[#0F172A]">
                          Event Countdown & Milestones ({linkedOrder.venueName})
                        </h3>
                        <p className="text-xs text-[#64748B]">
                          Agreement Status: <strong>{humanizeKey(linkedOrder.status)}</strong> · All-In Total:{' '}
                          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                            {formatCents(linkedOrder.proposalSnapshot.allInTotalCents)}
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('payments')}
                        className="rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#143326]"
                      >
                        Go to Payment Summary
                      </button>
                    </div>

                    {milestones.length === 0 ? (
                      <p className="text-xs text-[#64748B]">Milestones will populate once the agreement is signed.</p>
                    ) : (
                      <div className="divide-y divide-[#E2E8F0]">
                        {milestones.map((m) => (
                          <div key={m.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-start gap-2.5">
                              <Clock className="h-4 w-4 text-[#B48A3E] mt-0.5 shrink-0" aria-hidden="true" />
                              <div>
                                <div className="text-sm font-medium text-[#0F172A]">
                                  {m.title}
                                  {m.isMoneyDeadline && (
                                    <span className="ml-2 rounded bg-[#FDF8EE] px-1.5 py-0.5 text-[10px] font-semibold text-[#8C6823]">
                                      Payment Deadline
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-[#64748B]">
                                  Due {formatShortDate(m.dueAt)} · Owner: {humanizeKey(m.owner)} · {m.actionSummary}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="rounded bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#334155]">
                                {humanizeKey(m.state)}
                              </span>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRemindMilestone(m.id)}
                                className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
                              >
                                <Bell className="h-3 w-3" aria-hidden="true" />
                                Remind
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="rounded-xl border border-[#E2E8F0] bg-white p-8 text-center text-sm text-[#64748B]">
                Select an event request on the left to view full details and next steps.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
