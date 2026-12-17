import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CalendarCheck,
  CreditCard,
  Headphones,
  Home,
  MapPin,
  Menu,
  Mic,
  RotateCcw,
  Scale,
  Settings,
  X,
} from 'lucide-react';
import type { DemoUser } from '../shared/types.ts';
import { ConciergePage } from './components/ConciergePage.tsx';
import { EventDeskPage } from './components/EventDeskPage.tsx';
import { EventsPage } from './components/EventsPage.tsx';
import { HomeDashboard, type NavSection } from './components/HomeDashboard.tsx';
import { PaymentsPage } from './components/PaymentsPage.tsx';
import { ProposalsPage } from './components/ProposalsPage.tsx';
import { ReportsPage } from './components/ReportsPage.tsx';
import { SettingsPage } from './components/SettingsPage.tsx';
import { VenuesPage } from './components/VenuesPage.tsx';
import { api } from './lib/api.ts';
import { humanizeKey } from './lib/format.ts';

const DEFAULT_LOGIN_EMAIL = 'dana@youthmentoring.org';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'home', label: 'Home', subtitle: 'Platform overview & guided demo', icon: Home },
  { id: 'concierge', label: 'Concierge', subtitle: 'Organizer AI voice assistant', icon: Mic },
  { id: 'desk', label: 'Event Desk', subtitle: 'Venue AI voice assistant', icon: Headphones },
  { id: 'events', label: 'Events', subtitle: 'Event requests & timelines', icon: CalendarCheck },
  { id: 'venues', label: 'Venues', subtitle: 'Explore & manage golf venues', icon: MapPin },
  { id: 'proposals', label: 'Proposals', subtitle: 'Compare offers & negotiate', icon: Scale },
  { id: 'payments', label: 'Payments', subtitle: 'Approvals, agreements & billing', icon: CreditCard },
  { id: 'reports', label: 'Reports', subtitle: 'Revenue & conversion insights', icon: BarChart3 },
  { id: 'settings', label: 'Settings', subtitle: 'Accounts, controls & knowledge', icon: Settings },
];

export default function App() {
  const [users, setUsers] = useState<DemoUser[]>([]);
  const [currentUser, setCurrentUser] = useState<DemoUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<NavSection>('home');
  const [activeBriefId, setActiveBriefId] = useState<string | null>(null);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState<number>(0);
  const [bootLoading, setBootLoading] = useState<boolean>(true);
  const [switching, setSwitching] = useState<boolean>(false);
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState<number>(0);

  const fetchApprovalsCount = useCallback(async (authToken: string) => {
    try {
      const res = await api.listApprovals(authToken);
      const pending = res.approvals.filter((item) => item.status === 'pending').length;
      setPendingApprovalsCount(pending);
    } catch {
      setPendingApprovalsCount(0);
    }
  }, []);

  const performLogin = useCallback(
    async (email: string) => {
      const { user, token: jwt } = await api.login(email, 'demo-password');
      setCurrentUser(user);
      setToken(jwt);
      await fetchApprovalsCount(jwt);
      return { user, token: jwt };
    },
    [fetchApprovalsCount],
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const usersRes = await api.getDemoUsers();
        if (!mounted) return;
        setUsers(usersRes.users);
        const preferred =
          usersRes.users.find((u) => u.email === DEFAULT_LOGIN_EMAIL)?.email ??
          usersRes.users[0]?.email ??
          DEFAULT_LOGIN_EMAIL;
        await performLogin(preferred);
      } catch (err) {
        if (!mounted) return;
        setGlobalError(err instanceof Error ? err.message : 'Unable to initialize TeeTalk AI.');
      } finally {
        if (mounted) setBootLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [performLogin]);

  const handleSwitchUser = useCallback(
    async (email: string, targetSection?: NavSection) => {
      setGlobalError(null);
      setGlobalNotice(null);
      setSwitching(true);
      try {
        const { user } = await performLogin(email);
        const isVenueRole =
          user.role === 'venue_sales' ||
          user.role === 'venue_gm' ||
          user.role === 'venue_coordinator' ||
          user.role === 'venue_finance' ||
          user.role === 'parent_operator';

        if (targetSection) {
          setActiveSection(targetSection);
        } else if (isVenueRole && activeSection === 'concierge') {
          setActiveSection('desk');
        } else if (!isVenueRole && activeSection === 'desk') {
          setActiveSection('concierge');
        }
        setGlobalNotice(`Signed in as ${user.name} (${humanizeKey(user.role)}).`);
      } catch (err) {
        setGlobalError(err instanceof Error ? err.message : 'Unable to switch persona.');
      } finally {
        setSwitching(false);
      }
    },
    [performLogin, activeSection],
  );

  const handleResetDemo = useCallback(async () => {
    if (!token) return;
    setGlobalError(null);
    setGlobalNotice(null);
    setSwitching(true);
    try {
      await api.resetDemo(token);
      const usersRes = await api.getDemoUsers();
      setUsers(usersRes.users);
      const currentEmail = currentUser?.email ?? DEFAULT_LOGIN_EMAIL;
      await performLogin(currentEmail);
      setActiveBriefId(null);
      setRefreshKey((prev) => prev + 1);
      setGlobalNotice('Demo data restored to starting state.');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to reset demo.');
    } finally {
      setSwitching(false);
    }
  }, [token, currentUser, performLogin]);

  const handleRefreshGlobal = useCallback(() => {
    if (token) {
      void fetchApprovalsCount(token);
    }
  }, [token, fetchApprovalsCount]);

  const handleNavigate = useCallback((section: NavSection) => {
    setActiveSection(section);
    setMobileNavOpen(false);
    setGlobalError(null);
  }, []);

  if (bootLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF9F5] px-4 text-sm text-[#475569]">
        Loading TeeTalk AI...
      </div>
    );
  }

  const currentNav = NAV_ITEMS.find((item) => item.id === activeSection) ?? NAV_ITEMS[0];

  const SidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="border-b border-[#E2E8F0] px-5 py-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1B4332]">
              <svg
                aria-hidden="true"
                viewBox="0 0 28 28"
                className="h-5 w-5 text-[#FAF9F5]"
                fill="none"
              >
                <path
                  d="M10 22V6l10 4.5-10 4.5"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path d="M6 22h16" stroke="#B48A3E" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
            </div>
            <div>
              <span className="font-display block text-base font-bold tracking-tight text-[#0F172A]">
                TeeTalk AI
              </span>
              <span className="block text-[11px] font-medium text-[#64748B]">
                Smarter Golf Events
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-md p-1.5 text-[#475569] hover:bg-[#F1F5F9] lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <nav aria-label="Main navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B4332] ${
                isActive
                  ? 'bg-[#1B4332] text-white'
                  : 'text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon
                  className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#FAF9F5]' : 'text-[#64748B]'}`}
                />
                <span>{item.label}</span>
              </span>
              {item.id === 'payments' && pendingApprovalsCount > 0 && (
                <span
                  className={`rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
                    isActive
                      ? 'bg-[#FAF9F5] text-[#1B4332]'
                      : 'bg-[#FEF3C7] text-[#92400E]'
                  }`}
                >
                  {pendingApprovalsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {currentUser && (
        <div className="border-t border-[#E2E8F0] p-4">
          <div className="rounded-lg border border-[#E2E8F0] bg-[#FAF9F5] px-3 py-2.5">
            <div className="text-xs font-medium text-[#64748B]">Signed in as</div>
            <div className="mt-0.5 truncate text-sm font-semibold text-[#0F172A]">
              {currentUser.name}
            </div>
            <div className="mt-0.5 truncate text-xs text-[#475569]">
              {humanizeKey(currentUser.role)}
              {currentUser.organization ? ` · ${currentUser.organization}` : ''}
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#FAF9F5] text-[#0F172A]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-[#1B4332] focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white focus:outline-none"
      >
        Skip to main content
      </a>

      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 border-r border-[#E2E8F0] bg-white lg:block">
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-[#0F172A]/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 w-64 max-w-[80vw] border-r border-[#E2E8F0] bg-white">
            {SidebarContent}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 border-b border-[#E2E8F0] bg-white">
          <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-md border border-[#CBD5E1] p-2 text-[#334155] hover:bg-[#F8FAFC] lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#0F172A]">
                  <span className="hidden text-[#64748B] sm:inline">TeeTalk AI</span>
                  <span className="hidden text-[#CBD5E1] sm:inline">/</span>
                  <span className="truncate">{currentNav.label}</span>
                </div>
                <p className="hidden truncate text-xs text-[#64748B] sm:block">
                  {currentNav.subtitle}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2.5">
              <label htmlFor="persona-select" className="sr-only">
                Switch Demo Account
              </label>
              <select
                id="persona-select"
                aria-label="Switch Demo Account"
                disabled={switching || users.length === 0}
                value={currentUser?.email ?? ''}
                onChange={(e) => void handleSwitchUser(e.target.value)}
                className="max-w-[190px] rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-sm text-[#0F172A] focus:border-[#1B4332] focus:outline-none sm:max-w-[240px]"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.email}>
                    {u.name} — {humanizeKey(u.role)}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={switching || !token}
                onClick={() => void handleResetDemo()}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-sm font-medium text-[#334155] transition-colors hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Reset Demo</span>
              </button>
            </div>
          </div>
        </header>

        <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          {globalError && (
            <div
              role="alert"
              className="no-print mb-5 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
            >
              {globalError}
            </div>
          )}
          {globalNotice && (
            <div
              role="status"
              className="no-print mb-5 flex items-center justify-between gap-3 rounded-lg border border-[#CBD5E1] bg-white px-4 py-2.5 text-sm text-[#334155]"
            >
              <span>{globalNotice}</span>
              <button
                type="button"
                onClick={() => setGlobalNotice(null)}
                className="shrink-0 text-xs font-medium text-[#475569] hover:text-[#0F172A]"
              >
                Dismiss
              </button>
            </div>
          )}

          {token && currentUser ? (
            <div key={`${refreshKey}-${currentUser.id}`}>
              {activeSection === 'home' && (
                <HomeDashboard
                  token={token}
                  user={currentUser}
                  pendingApprovalsCount={pendingApprovalsCount}
                  onNavigate={handleNavigate}
                  onSwitchUser={(email, target) => void handleSwitchUser(email, target)}
                />
              )}
              {activeSection === 'concierge' && (
                <ConciergePage
                  token={token}
                  user={currentUser}
                  activeBriefId={activeBriefId}
                  onSelectBriefId={setActiveBriefId}
                  onSwitchUser={(email) => void handleSwitchUser(email)}
                  onNavigate={handleNavigate}
                  onRefreshGlobal={handleRefreshGlobal}
                />
              )}
              {activeSection === 'desk' && (
                <EventDeskPage
                  token={token}
                  user={currentUser}
                  onSwitchUser={(email) => void handleSwitchUser(email)}
                  onNavigate={handleNavigate}
                />
              )}
              {activeSection === 'events' && (
                <EventsPage
                  token={token}
                  user={currentUser}
                  users={users}
                  activeBriefId={activeBriefId}
                  onSelectBriefId={setActiveBriefId}
                  onNavigate={handleNavigate}
                  onSwitchUser={(email) => void handleSwitchUser(email)}
                  onRefreshGlobal={handleRefreshGlobal}
                />
              )}
              {activeSection === 'venues' && (
                <VenuesPage
                  token={token}
                  user={currentUser}
                  users={users}
                  activeBriefId={activeBriefId}
                  onSelectBriefId={setActiveBriefId}
                  onNavigate={handleNavigate}
                  onSwitchUser={(email) => void handleSwitchUser(email)}
                  onRefreshGlobal={handleRefreshGlobal}
                />
              )}
              {activeSection === 'proposals' && (
                <ProposalsPage
                  token={token}
                  user={currentUser}
                  users={users}
                  activeBriefId={activeBriefId}
                  onSelectBriefId={setActiveBriefId}
                  onNavigate={handleNavigate}
                  onSwitchUser={(email) => void handleSwitchUser(email)}
                  onRefreshGlobal={handleRefreshGlobal}
                />
              )}
              {activeSection === 'payments' && (
                <PaymentsPage
                  token={token}
                  user={currentUser}
                  users={users}
                  activeBriefId={activeBriefId}
                  onSwitchUser={(email) => void handleSwitchUser(email)}
                  onRefreshGlobal={handleRefreshGlobal}
                />
              )}
              {activeSection === 'reports' && (
                <ReportsPage
                  token={token}
                  user={currentUser}
                  users={users}
                  onSwitchUser={(email) => void handleSwitchUser(email)}
                />
              )}
              {activeSection === 'settings' && (
                <SettingsPage
                  token={token}
                  user={currentUser}
                  users={users}
                  onSwitchUser={(email) => void handleSwitchUser(email)}
                  onResetDemo={handleResetDemo}
                />
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-[#E2E8F0] bg-white p-6 text-sm text-[#475569]">
              Unable to start a session. Click Reset Demo or reload the page.
            </div>
          )}
        </main>

        <footer className="no-print border-t border-[#E2E8F0] bg-white py-3.5 text-xs text-[#64748B]">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
            <span>
              TeeTalk AI · Simulation Environment: payments, signatures, outbox emails, and IRS
              charity verification run locally for demonstration with no live external charges.
            </span>
            <span className="font-medium text-[#475569]">Your AI Partner for Smarter Golf Events</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
