import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CalendarCheck,
  CheckCircle2,
  Compass,
  CreditCard,
  FileText,
  Headphones,
  MessageSquare,
  Mic,
  ShieldCheck,
} from 'lucide-react';
import type { Brief, DemoUser, EventOrder, Proposal } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

export type NavSection =
  | 'home'
  | 'concierge'
  | 'desk'
  | 'events'
  | 'venues'
  | 'proposals'
  | 'payments'
  | 'reports'
  | 'settings';

interface Props {
  token: string;
  user: DemoUser;
  pendingApprovalsCount: number;
  onNavigate: (section: NavSection) => void;
  onSwitchUser: (email: string, targetSection?: NavSection) => void;
}

const HERO_FALLBACK =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540"><rect width="960" height="540" fill="#1B4332"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#FAF9F5" font-family="sans-serif" font-size="28" font-weight="600">TeeTalk AI</text></svg>',
  );

export const HomeDashboard: React.FC<Props> = ({
  token,
  user,
  pendingApprovalsCount,
  onNavigate,
  onSwitchUser,
}) => {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [stats, setStats] = useState({
    totalEvents: 0,
    activeRequests: 0,
    pendingProposals: 0,
    confirmedBookings: 0,
  });

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const [briefsRes, proposalsRes, ordersRes] = await Promise.all([
          api.listBriefs(token).catch(() => ({ briefs: [] as Brief[] })),
          api.listProposals(token).catch(() => ({ proposals: [] as Proposal[] })),
          api.listOrders(token).catch(() => ({ orders: [] as EventOrder[] })),
        ]);
        if (!active) return;

        const briefs = briefsRes.briefs ?? [];
        const proposals = proposalsRes.proposals ?? [];
        const orders = ordersRes.orders ?? [];

        const activeBriefs = briefs.filter(
          (b) => b.state !== 'completed' && b.state !== 'canceled' && b.state !== 'lost',
        );
        const pendingProps = proposals.filter(
          (p) => p.status === 'issued' || p.status === 'countered' || p.status === 'forecast_quoted',
        );
        const confirmedOrders = orders.filter(
          (o) => o.status === 'confirmed' || o.status === 'final' || o.status === 'completed' || o.status === 'signed',
        );

        setStats({
          totalEvents: Math.max(briefs.length, orders.length),
          activeRequests: activeBriefs.length,
          pendingProposals: pendingProps.length,
          confirmedBookings: confirmedOrders.length,
        });
      } catch (err) {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load dashboard overview.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token, user.id]);

  const journeySteps: Array<{
    step: string;
    title: string;
    detail: string;
    target: NavSection;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      step: '01',
      title: 'Speak with Concierge',
      detail: 'Organizer shares event date, group size, and goals by voice or text.',
      target: 'concierge',
      icon: Mic,
    },
    {
      step: '02',
      title: 'Capture Event Brief',
      detail: 'Agent structures golfer counts, meal guests, and keeps budget ceiling private.',
      target: 'events',
      icon: FileText,
    },
    {
      step: '03',
      title: 'Match Golf Venues',
      detail: 'Scans nearby courses and bay venues with clear reasons for fit.',
      target: 'venues',
      icon: Compass,
    },
    {
      step: '04',
      title: 'Event Desk Receives Request',
      detail: 'Partner club Event Desk Agent reviews package fit, rules, and dates.',
      target: 'desk',
      icon: Headphones,
    },
    {
      step: '05',
      title: 'Structured Venue Offer',
      detail: 'Venue responds with transparent all-in pricing, inclusions, and date hold.',
      target: 'proposals',
      icon: Building2,
    },
    {
      step: '06',
      title: 'Review & Agree on Terms',
      detail: 'Organizer compares offers side-by-side and requests adjustments cleanly.',
      target: 'proposals',
      icon: MessageSquare,
    },
    {
      step: '07',
      title: 'Approve & Pay Deposit',
      detail: 'Approver confirms agreement in one tap and deposit schedule runs cleanly.',
      target: 'payments',
      icon: CreditCard,
    },
  ];

  return (
    <div className="space-y-8">
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          {errorMsg}
        </div>
      )}

      {/* Hero Welcome Split */}
      <section className="grid grid-cols-1 items-stretch overflow-hidden rounded-xl border border-[#E2E8F0] bg-white lg:grid-cols-12">
        <div className="flex flex-col justify-between p-8 lg:col-span-7 lg:p-10">
          <div className="space-y-4">
            <p className="text-xs font-semibold tracking-wider text-[#B48A3E] uppercase">
              TeeTalk AI · Version 1 Preview
            </p>
            <h1 className="font-display text-3xl font-bold tracking-tight text-[#0F172A] sm:text-4xl">
              Your AI Partner for Smarter Golf Events.
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-[#475569]">
              TeeTalk AI pairs two specialized AI voice agents—the <strong className="text-[#0F172A]">Concierge Agent</strong> for event organizers and the <strong className="text-[#0F172A]">Event Desk Agent</strong> for golf venues—so tournaments, corporate outings, and group parties move from first conversation to confirmed booking without back-and-forth chaos.
            </p>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onSwitchUser('dana@youthmentoring.org', 'concierge')}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-[#1B4332] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#143326]"
            >
              <Mic className="h-4 w-4" aria-hidden="true" />
              <span>Start Demo as Dana (Organizer)</span>
            </button>
            <button
              type="button"
              onClick={() => onSwitchUser('ray@lantanasprings.com', 'desk')}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg border border-[#CBD5E1] bg-white px-5 py-3 text-sm font-semibold text-[#0F172A] transition-colors hover:bg-[#FAF9F5]"
            >
              <Headphones className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
              <span>View Venue Event Desk (Ray)</span>
            </button>
          </div>
        </div>

        <div className="relative min-h-[260px] bg-[#1B4332] lg:col-span-5">
          <img
            src="/src/assets/images/golf_course_hero_1797524382056.jpg"
            alt="Sunlit championship golf course fairway prepared for a tournament event"
            referrerPolicy="no-referrer"
            onError={(e) => {
              e.currentTarget.src = HERO_FALLBACK;
            }}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A]/75 via-[#0F172A]/20 to-transparent" />
          <div className="absolute right-6 bottom-6 left-6 text-white">
            <div className="text-xs font-medium text-[#FDE68A]">Active Demo Session</div>
            <div className="mt-1 font-display text-lg font-semibold">
              {user.name} · {user.organization}
            </div>
            <div className="mt-0.5 text-xs text-[#E2E8F0]">
              {pendingApprovalsCount > 0
                ? `${pendingApprovalsCount} pending approval waiting in Payments`
                : 'Ready to explore live agents, venues, and offers'}
            </div>
          </div>
        </div>
      </section>

      {/* Two Core Agent Cards */}
      <section aria-label="TeeTalk AI Agents" className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <article className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-6">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#1B4332] text-white">
                  <Mic className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#0F172A]">Concierge Agent</h2>
                  <p className="text-xs text-[#64748B]">For Event Organizers</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B4332]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Available · Ready
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[#475569]">
              Your personal assistant for planning golf events. Discuss event dates, guest counts, budget targets, and charity fundraising goals—while matching nearby golf venues and comparing offers clearly.
            </p>
          </div>
          <div className="mt-6 flex items-center justify-between border-t border-[#F1F5F9] pt-4">
            <span className="text-xs text-[#64748B]">Voice & Text Assistant</span>
            <button
              type="button"
              onClick={() => onNavigate('concierge')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#143326]"
            >
              <span>Talk to Concierge</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </article>

        <article className="flex flex-col justify-between rounded-xl border border-[#E2E8F0] bg-white p-6">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0F172A] text-white">
                  <Headphones className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#0F172A]">Event Desk Agent</h2>
                  <p className="text-xs text-[#64748B]">For Golf Clubs & Venues</p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B4332]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                Available · Ready
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[#475569]">
              Your virtual assistant for managing venue enquiries and event requests. Responds with club-approved packages, checks availability, answers policy questions, and protects prime tee-sheet dates.
            </p>
          </div>
          <div className="mt-6 flex items-center justify-between border-t border-[#F1F5F9] pt-4">
            <span className="text-xs text-[#64748B]">Venue Front-Door & Desk</span>
            <button
              type="button"
              onClick={() => onNavigate('desk')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-[#1B4332] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#143326]"
            >
              <span>Talk to Event Desk</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </article>
      </section>

      {/* Quick Overview Strip */}
      <section aria-label="Quick overview">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">Quick Overview</h2>
            <p className="text-xs text-[#64748B]">Live activity across your current TeeTalk AI workspace</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('events')}
            className="text-xs font-semibold text-[#1B4332] hover:underline"
          >
            View all events
          </button>
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[
            { label: 'Total Events', value: stats.totalEvents, helper: 'Tracked event briefs & bookings', nav: 'events' as NavSection },
            { label: 'Active Requests', value: stats.activeRequests, helper: 'In planning or awaiting response', nav: 'events' as NavSection },
            { label: 'Pending Proposals', value: stats.pendingProposals, helper: 'Offers ready to compare', nav: 'proposals' as NavSection },
            { label: 'Confirmed Bookings', value: stats.confirmedBookings, helper: 'Signed or deposit captured', nav: 'payments' as NavSection },
          ].map((kpi) => (
            <button
              key={kpi.label}
              type="button"
              onClick={() => onNavigate(kpi.nav)}
              className="rounded-xl border border-[#E2E8F0] bg-white p-5 text-left transition-colors hover:border-[#1B4332]"
            >
              <div className="text-xs font-medium text-[#64748B]">{kpi.label}</div>
              <div className="mt-2 font-mono text-3xl font-bold text-[#0F172A] tabular-nums">
                {loading ? '—' : kpi.value}
              </div>
              <div className="mt-1 text-xs text-[#475569]">{kpi.helper}</div>
            </button>
          ))}
        </div>
      </section>

      {/* 7-Step CEO Demonstration Flow */}
      <section className="rounded-xl border border-[#E2E8F0] bg-white p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">
              How TeeTalk AI Works: From First Conversation to Confirmed Event
            </h2>
            <p className="mt-0.5 text-sm text-[#475569]">
              Click any step below to jump directly into the live workflow during a demonstration.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('concierge')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-[#1B4332] bg-white px-4 py-2 text-xs font-semibold text-[#1B4332] hover:bg-[#FAF9F5]"
          >
            <CalendarCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Try Step 1 Now</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
          {journeySteps.map((s) => {
            const Icon = s.icon;
            return (
              <button
                key={s.step}
                type="button"
                onClick={() => onNavigate(s.target)}
                className="flex flex-col justify-between rounded-lg border border-[#E2E8F0] bg-[#FAF9F5] p-4 text-left transition-colors hover:border-[#1B4332] hover:bg-white"
              >
                <div>
                  <div className="flex items-center justify-between text-xs font-semibold text-[#B48A3E]">
                    <span className="font-mono">{s.step}</span>
                    <Icon className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                  </div>
                  <h3 className="mt-2 font-display text-sm font-semibold text-[#0F172A]">
                    {s.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#475569]">{s.detail}</p>
                </div>
                <span className="mt-3 text-xs font-medium text-[#1B4332]">Open step →</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Transparency Strip: Working vs Simulated */}
      <section className="grid grid-cols-1 gap-4 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 md:grid-cols-2">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1B4332]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Live Working Capabilities</span>
          </div>
          <p className="text-xs leading-relaxed text-[#475569]">
            Browser voice recognition & speech readout, AI conversation intake, structured event briefs, private budget isolation, 7-venue market matching, player & fundraising math, Event Desk package quoting, proposal comparisons, counter offers, and approval routing all execute live against the backend database.
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#92400E]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Simulated External Integrations (Safe Preview)</span>
          </div>
          <p className="text-xs leading-relaxed text-[#475569]">
            Card checkout, loyalty points redemption, click-to-sign E-SIGN certificates, outbound email/SMS delivery, road-distance API fallback, and IRS charity tax-exempt verification run as local simulators so live demos never trigger real charges or external messages.
          </p>
        </div>
      </section>
    </div>
  );
};
