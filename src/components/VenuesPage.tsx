import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Compass,
  MapPin,
  Shield,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type {
  AuthorityGrant,
  Brief,
  DemoUser,
  MarketScan,
  Resource,
  VenueConfig,
  WeightProfile,
} from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { formatCents, humanizeKey } from '../lib/format.ts';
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

const VENUE_IMAGE_MAP: Record<string, string> = {
  lantana_springs: '/src/assets/images/golf_course_hero_1797524382056.jpg',
  cypress_ridge: '/src/assets/images/golf_course_hero_1797524382056.jpg',
  sunset_lakes: '/src/assets/images/golf_course_hero_1797524382056.jpg',
  bayside_links: '/src/assets/images/golf_course_hero_1797524382056.jpg',
  driftwood_range: '/src/assets/images/golf_entertainment_bays_1797524382799.jpg',
  magnolia_preserve: '/src/assets/images/private_club_fairway_1797524384857.jpg',
  palmetto_dunes: '/src/assets/images/resort_clubhouse_patio_1797524382670.jpg',
};

const FALLBACK_VENUE_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="320" viewBox="0 0 600 320"><rect width="600" height="320" fill="#1B4332"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#FAF9F5" font-family="sans-serif" font-size="20" font-weight="600">Golf Venue</text></svg>',
  );

export const VenuesPage: React.FC<Props> = ({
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
  const isVenueOrOps =
    user.role === 'venue_sales' ||
    user.role === 'venue_gm' ||
    user.role === 'venue_coordinator' ||
    user.role === 'parent_operator' ||
    user.role === 'squeez_ops' ||
    user.role === 'admin';

  const [activeTab, setActiveTab] = useState<'explore' | 'manage'>(isVenueOrOps && !isOrganizer ? 'manage' : 'explore');
  const [venues, setVenues] = useState<Partial<VenueConfig>[]>([]);
  const [briefs, setBriefs] = useState<Brief[]>([]);
  const [scan, setScan] = useState<MarketScan | null>(null);
  const [weightProfile, setWeightProfile] = useState<WeightProfile | null>(null);
  const [radiusMiles, setRadiusMiles] = useState<number>(25);
  const [useMapsFallback, setUseMapsFallback] = useState<boolean>(false);
  const [showPriorities, setShowPriorities] = useState(false);
  const [selectedVenueIds, setSelectedVenueIds] = useState<string[]>([
    'lantana_springs',
    'cypress_ridge',
    'palmetto_dunes',
  ]);
  const [includeSponsorApproval, setIncludeSponsorApproval] = useState(false);

  // Manage Venue tab state
  const [manageVenueId, setManageVenueId] = useState<string>(user.venueId ?? 'palmetto_dunes');
  const [resources, setResources] = useState<Resource[]>([]);
  const [grants, setGrants] = useState<AuthorityGrant[]>([]);
  const [newCapDollars, setNewCapDollars] = useState('20000');

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadInitial = async () => {
    setErrorMsg(null);
    try {
      const vRes = await api.listVenues(token);
      setVenues(vRes.venues ?? []);

      if (isOrganizer) {
        const [bRes, wpRes] = await Promise.all([
          api.listBriefs(token),
          api.listWeightProfiles(token, 'organizer'),
        ]);
        setBriefs(bRes.briefs ?? []);
        if (wpRes.profiles.length > 0) setWeightProfile(wpRes.profiles[0]);

        const chosenBrief =
          bRes.briefs.find((b) => b.id === activeBriefId) ?? bRes.briefs[0] ?? null;
        if (chosenBrief) {
          if (chosenBrief.id !== activeBriefId) onSelectBriefId(chosenBrief.id);
          const scansRes = await api.listMarketScans(token, chosenBrief.id);
          if (scansRes.scans.length > 0) {
            setScan(scansRes.scans[scansRes.scans.length - 1]);
          } else {
            const fresh = await api.runMarketScan(token, {
              briefId: chosenBrief.id,
              radiusMilesOverride: radiusMiles,
              useMapsFallback,
            });
            setScan(fresh.scan);
          }
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load venues.');
    }
  };

  useEffect(() => {
    void loadInitial();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user.id]);

  const loadManageVenueData = async (vid: string) => {
    try {
      const rRes = await api.listVenueResources(token, vid);
      setResources(rRes.resources ?? []);
      if (isVenueOrOps) {
        const gRes = await api.listAuthorityGrants(token, vid);
        setGrants(gRes.grants ?? []);
        const active = gRes.grants.find((g) => !g.revokedAt);
        if (active?.perEventCapCents) {
          setNewCapDollars(String(Math.round(active.perEventCapCents / 100)));
        }
      } else {
        setGrants([]);
      }
    } catch {
      // Ignore permission notice on grants for organizer role
    }
  };

  useEffect(() => {
    if (activeTab === 'manage' && manageVenueId) {
      void loadManageVenueData(manageVenueId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, manageVenueId, token, user.id]);

  const selectedBrief = briefs.find((b) => b.id === activeBriefId) ?? briefs[0] ?? null;

  const handleRunScan = async (overrideRadius?: number) => {
    if (!selectedBrief) return;
    const rad = overrideRadius ?? radiusMiles;
    setRadiusMiles(rad);
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await api.runMarketScan(token, {
        briefId: selectedBrief.id,
        radiusMilesOverride: rad,
        useMapsFallback,
        weightProfileId: weightProfile?.id,
      });
      setScan(res.scan);
      setStatusMsg(`Found ${res.scan.venues.length} venues within ${rad} miles of ${res.scan.searchCenter}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to scan venues.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateCriterionWeight = async (key: string, weightVal: number) => {
    if (!weightProfile) return;
    const updated = weightProfile.criteria.map((c) =>
      c.key === key ? { ...c, weight: Math.max(0, weightVal) } : c,
    );
    setBusy(true);
    try {
      const res = await api.updateWeightProfile(token, weightProfile.id, {
        criteria: updated,
        confirm: true,
      });
      setWeightProfile(res.profile);
      await handleRunScan();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update priorities.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleVenueSelection = (vid: string) => {
    setSelectedVenueIds((prev) =>
      prev.includes(vid) ? prev.filter((id) => id !== vid) : [...prev, vid].slice(0, 5),
    );
  };

  const handleSendRequests = async () => {
    if (!selectedBrief) return;
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      if (selectedBrief.state === 'draft') {
        await api.confirmBrief(token, selectedBrief.id);
      }
      const res = await api.dispatchBrief(token, selectedBrief.id, {
        venueIds: selectedVenueIds,
        includeMemberSponsorApproval: includeSponsorApproval,
      });
      onRefreshGlobal();
      setStatusMsg(
        `Sent event request to ${res.dispatched.length} venue(s). Contact details remain private until you accept an offer.`,
      );
      onNavigate('proposals');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not send event requests.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleResource = async (resId: string, available: boolean) => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const out = await api.updateVenueResource(token, manageVenueId, resId, available);
      await loadManageVenueData(manageVenueId);
      const depNames = out.dependentResourcesAffected.map((d) => d.name).join(', ');
      setStatusMsg(
        `${out.resource.name} marked ${out.resource.available ? 'Available' : 'Unavailable'}.` +
          (depNames ? ` Linked items updated: ${depNames}.` : ''),
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update resource availability.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCap = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      const capCents = Math.max(0, Math.round((Number(newCapDollars) || 20000) * 100));
      await api.saveAuthorityGrant(token, {
        venueId: manageVenueId,
        perEventCapCents: capCents,
      });
      await loadManageVenueData(manageVenueId);
      setStatusMsg(`Event Desk auto-signing limit updated to ${formatCents(capCents)}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save venue authority settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeGrant = async (grantId: string) => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await api.revokeAuthorityGrant(token, grantId);
      await loadManageVenueData(manageVenueId);
      setStatusMsg('Event Desk auto-signing paused immediately. Existing open proposals remain active.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not pause auto-signing.');
    } finally {
      setBusy(false);
    }
  };

  const managedVenue = venues.find((v) => v.id === manageVenueId) ?? venues[0];
  const activeGrant = grants.find((g) => !g.revokedAt) ?? null;
  const organizerDemo = users.find((u) => u.role === 'organizer') ?? users[0];
  const gmDemo = users.find((u) => u.role === 'venue_gm') ?? users[0];

  const laneLabel = (lane: string) => {
    if (lane === 'best_overall_fit') return 'Best Overall Fit';
    if (lane === 'best_value') return 'Best Value';
    if (lane === 'least_back_and_forth') return 'Least Back-and-Forth';
    return 'Elevated Experience';
  };

  const fitBadge = (label: string) => {
    if (label === 'fits') return { text: 'Fits', cls: 'bg-[#E6F4EA] text-[#1B4332]' };
    if (label === 'fits_with_conditions') return { text: 'Fits with Conditions', cls: 'bg-[#FDF8EE] text-[#8C6823]' };
    if (label === 'fits_with_unknowns') return { text: 'Needs Direct Email', cls: 'bg-[#F1F5F9] text-[#334155]' };
    return { text: 'Not a Match', cls: 'bg-[#FEF2F2] text-[#991B1B]' };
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

      {/* Header + Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#0F172A]">Venues</h1>
          <p className="text-sm text-[#475569] mt-1">
            Explore golf courses and entertainment venues matched to your event, or manage venue facilities and booking rules.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-1">
          <button
            type="button"
            onClick={() => setActiveTab('explore')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'explore' ? 'bg-[#1B4332] text-white' : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            Explore & Match Venues
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('manage')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'manage' ? 'bg-[#1B4332] text-white' : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            Manage Venue
          </button>
        </div>
      </div>

      {activeTab === 'explore' ? (
        <div className="space-y-6">
          {/* Controls bar */}
          {isOrganizer && selectedBrief ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label htmlFor="scan-brief" className="block text-xs font-medium text-[#475569] mb-1">
                      Event Request
                    </label>
                    <select
                      id="scan-brief"
                      value={selectedBrief.id}
                      onChange={(e) => onSelectBriefId(e.target.value)}
                      className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
                    >
                      {briefs.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.eventName.value} ({b.attendees.value.golfersMax} players)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="scan-radius" className="block text-xs font-medium text-[#475569] mb-1">
                      Search Radius
                    </label>
                    <select
                      id="scan-radius"
                      value={radiusMiles}
                      onChange={(e) => setRadiusMiles(Number(e.target.value))}
                      className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
                    >
                      <option value={10}>Within 10 miles</option>
                      <option value={25}>Within 25 miles (Default)</option>
                      <option value={40}>Within 40 miles</option>
                    </select>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs text-[#475569] pb-2">
                    <input
                      type="checkbox"
                      checked={useMapsFallback}
                      onChange={(e) => setUseMapsFallback(e.target.checked)}
                    />
                    Estimated distance mode
                  </label>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPriorities((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3.5 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    {showPriorities ? 'Hide Priorities' : 'Adjust Priorities'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRunScan()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-50"
                  >
                    <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                    Find Matching Venues
                  </button>
                </div>
              </div>

              {/* Weight Profile Priorities Drawer */}
              {showPriorities && weightProfile && (
                <div className="pt-4 border-t border-[#E2E8F0] space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-semibold text-[#0F172A]">
                      Ranking Priorities: {weightProfile.name}
                    </div>
                    <span className="text-xs text-[#64748B]">Active weights automatically balance to 100%</span>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {weightProfile.criteria.slice(0, 6).map((c) => (
                      <div key={c.key} className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-3">
                        <div className="flex items-center justify-between text-xs font-medium text-[#0F172A]">
                          <span>{c.label}</span>
                          <span className="font-mono font-bold text-[#1B4332] tabular-nums">{c.weight}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={50}
                          value={c.weight}
                          onChange={(e) => void handleUpdateCriterionWeight(c.key, Number(e.target.value))}
                          className="w-full mt-2 accent-[#1B4332]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="font-display text-base font-semibold text-[#0F172A]">
                  Browse Partner Golf Courses & Venues
                </div>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Switch to an organizer persona to run personalized distance and budget matching for an event.
                </p>
              </div>
              {organizerDemo && (
                <button
                  type="button"
                  onClick={() => onSwitchUser(organizerDemo.email)}
                  className="rounded-lg bg-[#1B4332] px-4 py-2 text-xs font-semibold text-white hover:bg-[#143326]"
                >
                  Switch to Organizer ({organizerDemo.firstName})
                </button>
              )}
            </div>
          )}

          {/* Recommendation Lanes */}
          {scan && scan.lanes.length > 0 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {scan.lanes.map((lane) => (
                <div key={lane.lane} className="rounded-xl border border-[#E2E8F0] bg-white p-4 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8C6823]">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    {laneLabel(lane.lane)}
                  </div>
                  <div className="font-display text-sm font-bold text-[#0F172A]">{lane.venueName}</div>
                  <p className="text-xs text-[#475569] leading-relaxed">{lane.tradeOff}</p>
                </div>
              ))}
            </div>
          )}

          {/* Wider radius offer if < 7 venues */}
          {scan?.offerWiderRadiusMiles && (
            <div className="rounded-xl border border-[#B48A3E]/40 bg-[#FDF8EE] p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-[#0F172A]">
                Only {scan.venues.length} venues found within {scan.radiusMiles} miles.
                {scan.missingVenueTypes.length > 0 && ` Missing types: ${scan.missingVenueTypes.join(', ')}.`}
              </div>
              <button
                type="button"
                onClick={() => handleRunScan(scan.offerWiderRadiusMiles)}
                className="rounded-lg bg-[#1B4332] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#143326]"
              >
                Expand Search to {scan.offerWiderRadiusMiles} Miles
              </button>
            </div>
          )}

          {/* Venue Cards Grid */}
          {scan ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {scan.venues.map((v) => {
                  const badge = fitBadge(v.label);
                  const isDesk = v.networkStatus === 'desk';
                  const canSelect = isDesk && (v.label === 'fits' || v.label === 'fits_with_conditions');
                  const checked = selectedVenueIds.includes(v.venueId);
                  const imgSrc = VENUE_IMAGE_MAP[v.venueId] ?? FALLBACK_VENUE_SVG;

                  return (
                    <div
                      key={v.venueId}
                      className={`rounded-xl border bg-white overflow-hidden flex flex-col justify-between transition-colors ${
                        checked ? 'border-[#1B4332] ring-1 ring-[#1B4332]' : 'border-[#E2E8F0]'
                      }`}
                    >
                      <div>
                        <div className="relative h-40 w-full bg-[#1B4332] overflow-hidden">
                          <img
                            src={imgSrc}
                            alt={v.venueName}
                            onError={(e) => {
                              e.currentTarget.src = FALLBACK_VENUE_SVG;
                            }}
                            className="h-full w-full object-cover"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A]/75 via-transparent to-transparent" />
                          <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2">
                            <span className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                              {badge.text}
                            </span>
                            <span className="rounded-md bg-white/95 px-2 py-0.5 text-[11px] font-medium text-[#0F172A] tabular-nums">
                              {v.distanceMiles} mi ({v.distanceBasis === 'estimated' ? 'est.' : 'road'})
                            </span>
                          </div>
                        </div>

                        <div className="p-4 space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h3 className="font-display text-base font-semibold text-[#0F172A]">{v.venueName}</h3>
                              <div className="text-xs text-[#64748B] mt-0.5">
                                {humanizeKey(v.venueType)} · {isDesk ? 'TeeTalk Event Desk' : 'Direct Email Only'}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                                {v.estimatedAllInPerPlayerCents ? formatCents(v.estimatedAllInPerPlayerCents) : 'Not stated'}
                              </div>
                              <div className="text-[11px] text-[#64748B]">est. / golfer</div>
                            </div>
                          </div>

                          <p className="text-xs text-[#334155] leading-relaxed">{v.reason}</p>

                          {v.conditions.length > 0 && (
                            <div className="rounded-lg bg-[#FDF8EE] border border-[#B48A3E]/30 px-2.5 py-2 text-[11px] text-[#8C6823]">
                              Conditions: {v.conditions.map(humanizeKey).join(', ')}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="px-4 py-3 border-t border-[#E2E8F0] bg-[#FAF9F5] flex items-center justify-between">
                        {canSelect ? (
                          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F172A] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleVenueSelection(v.venueId)}
                              className="h-4 w-4 accent-[#1B4332]"
                            />
                            Select for Event Request
                          </label>
                        ) : (
                          <span className="text-xs text-[#64748B]">
                            {v.networkStatus === 'profile_only' ? 'Use email draft on Proposals' : 'Outside current fit filters'}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setManageVenueId(v.venueId);
                            setActiveTab('manage');
                          }}
                          className="text-xs font-semibold text-[#1B4332] hover:underline"
                        >
                          Details
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Dispatch Bar */}
              {isOrganizer && selectedBrief && (
                <div className="rounded-xl border border-[#1B4332]/25 bg-white p-5 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="font-display text-sm font-semibold text-[#0F172A]">
                      Ready to request proposals from {selectedVenueIds.length} selected venue(s)
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs text-[#475569]">
                      <input
                        type="checkbox"
                        checked={includeSponsorApproval}
                        onChange={(e) => setIncludeSponsorApproval(e.target.checked)}
                      />
                      Include member sponsor / club approval (needed for private clubs)
                    </label>
                  </div>
                  <button
                    type="button"
                    disabled={busy || selectedVenueIds.length === 0}
                    onClick={handleSendRequests}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#1B4332] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#143326] disabled:opacity-50"
                  >
                    Send Event Request to Selected Venues
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {venues.map((v) => (
                <div key={v.id} className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
                  <img
                    src={VENUE_IMAGE_MAP[v.id ?? ''] ?? FALLBACK_VENUE_SVG}
                    alt={v.name ?? 'Golf venue'}
                    onError={(e) => {
                      e.currentTarget.src = FALLBACK_VENUE_SVG;
                    }}
                    className="h-40 w-full object-cover"
                  />
                  <div className="p-4 space-y-2">
                    <h3 className="font-display text-base font-semibold text-[#0F172A]">{v.name}</h3>
                    <div className="text-xs text-[#64748B]">
                      {humanizeKey(v.venueType ?? '')} · Max capacity {v.capacityMax ?? 'N/A'}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (v.id) setManageVenueId(v.id);
                        setActiveTab('manage');
                      }}
                      className="text-xs font-semibold text-[#1B4332] hover:underline"
                    >
                      Manage Venue Details
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* MANAGE VENUE TAB */
        <div className="space-y-6">
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Building2 className="h-5 w-5 text-[#1B4332]" aria-hidden="true" />
              <div>
                <h2 className="font-display text-lg font-semibold text-[#0F172A]">Manage Venue</h2>
                <p className="text-xs text-[#64748B]">
                  Review packages, live facility availability, and Event Desk auto-signing rules.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                aria-label="Select venue to manage"
                value={manageVenueId}
                onChange={(e) => setManageVenueId(e.target.value)}
                className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A]"
              >
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
              {!isVenueOrOps && gmDemo && (
                <button
                  type="button"
                  onClick={() => onSwitchUser(gmDemo.email)}
                  className="rounded-lg border border-[#1B4332] px-3 py-2 text-xs font-semibold text-[#1B4332] hover:bg-[#FAF9F5]"
                >
                  Switch to Course GM to Edit
                </button>
              )}
            </div>
          </div>

          {managedVenue && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Overview & Packages */}
              <div className="lg:col-span-6 space-y-5">
                <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
                  <img
                    src={VENUE_IMAGE_MAP[managedVenue.id ?? ''] ?? FALLBACK_VENUE_SVG}
                    alt={managedVenue.name ?? 'Venue'}
                    onError={(e) => {
                      e.currentTarget.src = FALLBACK_VENUE_SVG;
                    }}
                    className="h-44 w-full object-cover"
                  />
                  <div className="p-5 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-lg font-bold text-[#0F172A]">{managedVenue.name}</h3>
                        <p className="text-xs text-[#64748B]">
                          {humanizeKey(managedVenue.venueType ?? '')} · Max {managedVenue.capacityMax} guests ·{' '}
                          {managedVenue.networkStatus === 'desk' ? 'TeeTalk Event Desk Active' : 'Direct Email Venue'}
                        </p>
                      </div>
                      <span className="rounded-md bg-[#F1F5F9] px-2.5 py-1 text-xs font-medium text-[#334155]">
                        {managedVenue.roadMilesFromCenter} mi
                      </span>
                    </div>
                    {managedVenue.terms && (
                      <div className="grid grid-cols-1 gap-2 text-xs text-[#475569] bg-[#FAF9F5] p-3.5 rounded-lg border border-[#E2E8F0]">
                        <div><strong>Deposit Policy:</strong> {managedVenue.terms.depositSchedule}</div>
                        <div><strong>Cancellation:</strong> {managedVenue.terms.cancellationLadder}</div>
                        <div><strong>Weather Plan:</strong> {managedVenue.terms.weatherPolicy}</div>
                      </div>
                    )}
                    {managedVenue.publicPageConflicts && managedVenue.publicPageConflicts.length > 0 && (
                      <div className="rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] p-3 text-xs text-[#92400E] flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <strong>Public Listing Mismatch Detected:</strong> {managedVenue.publicPageConflicts[0].field} — website says{' '}
                          {managedVenue.publicPageConflicts[0].publicValue}, while Event Desk configuration says{' '}
                          {managedVenue.publicPageConflicts[0].deskValue}.
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
                  <h3 className="font-display text-base font-semibold text-[#0F172A]">Published Packages</h3>
                  {(managedVenue.packages ?? []).map((pkg) => (
                    <div key={pkg.key} className="rounded-lg border border-[#E2E8F0] bg-[#FAF9F5] p-3.5 space-y-1">
                      <div className="flex items-center justify-between">
                        <div className="text-sm font-semibold text-[#0F172A]">{pkg.name}</div>
                        <div className="font-mono text-sm font-bold text-[#1B4332] tabular-nums">
                          {formatCents(pkg.priceCents)} <span className="text-[11px] font-normal text-[#64748B]">/{humanizeKey(pkg.priceUnit)}</span>
                        </div>
                      </div>
                      <div className="text-xs text-[#64748B]">
                        Band: {pkg.minHeadcount}–{pkg.maxHeadcount} guests · Includes: {pkg.inclusions.join(', ')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Facilities/Resources & Authority Grant */}
              <div className="lg:col-span-6 space-y-5">
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-display text-base font-semibold text-[#0F172A]">
                        Courses, Spaces & Linked Resources ({resources.length})
                      </h3>
                      <p className="text-xs text-[#64748B]">
                        Toggle availability to test live itinerary dependency updates (e.g., resort ballroom + dinner).
                      </p>
                    </div>
                  </div>
                  {resources.length === 0 ? (
                    <p className="text-xs text-[#64748B]">Standard single-course or bay inventory active.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {resources.map((r) => (
                        <div
                          key={r.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#E2E8F0] bg-[#FAF9F5] p-3"
                        >
                          <div>
                            <div className="text-sm font-semibold text-[#0F172A]">
                              {r.name}
                              <span className="ml-2 text-xs font-normal text-[#64748B]">({humanizeKey(r.type)})</span>
                            </div>
                            <div className="text-xs text-[#475569]">
                              {r.schedule} · {r.priceCents > 0 ? formatCents(r.priceCents) : 'Included / per layout'}
                              {r.dependsOnResourceId ? ' · Linked to parent space' : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                                r.available ? 'bg-[#E6F4EA] text-[#1B4332]' : 'bg-[#FEF2F2] text-[#991B1B]'
                              }`}
                            >
                              {r.available ? 'Available' : 'Unavailable'}
                            </span>
                            {isVenueOrOps && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleToggleResource(r.id, !r.available)}
                                className="rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
                              >
                                {r.available ? 'Mark Unavailable' : 'Restore'}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Authority Cap Controls */}
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-[#1B4332]" aria-hidden="true" />
                    <h3 className="font-display text-base font-semibold text-[#0F172A]">
                      Event Desk Auto-Signing Authority
                    </h3>
                  </div>
                  {!isVenueOrOps ? (
                    <p className="text-xs text-[#64748B]">
                      Venue pricing floors, caps, and auto-signing rules are private to the golf club operator. Switch to a venue role to configure.
                    </p>
                  ) : activeGrant ? (
                    <div className="space-y-3">
                      <div className="rounded-lg bg-[#FAF9F5] border border-[#E2E8F0] p-3.5 text-xs space-y-1 text-[#334155]">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#0F172A]">Active Authority Grant</span>
                          <span className="inline-flex items-center gap-1 text-[#1B4332] font-semibold">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Signed by {activeGrant.grantedBy}
                          </span>
                        </div>
                        <div>
                          Auto-sign limit per event:{' '}
                          <strong className="font-mono tabular-nums">
                            {activeGrant.perEventCapCents !== null ? formatCents(activeGrant.perEventCapCents) : 'Person approval always required'}
                          </strong>
                        </div>
                        <div>Excluded times: {activeGrant.excludedDayparts.join(', ') || 'None'}</div>
                        <div>Concession allowance: Up to {activeGrant.concessionBudgetPct}%</div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          aria-label="Per-event auto-sign cap in dollars"
                          value={newCapDollars}
                          onChange={(e) => setNewCapDollars(e.target.value)}
                          className="w-36 rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleSaveCap}
                          className="rounded-lg bg-[#1B4332] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#143326]"
                        >
                          Update Cap
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRevokeGrant(activeGrant.id)}
                          className="rounded-lg border border-[#FCA5A5] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#991B1B] hover:bg-[#FEF2F2]"
                        >
                          Pause Auto-Signing
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-xs text-[#64748B]">
                        Auto-signing is currently paused or unconfigured for this venue. The Event Desk can prepare quotes but requires a person to sign.
                      </p>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          value={newCapDollars}
                          onChange={(e) => setNewCapDollars(e.target.value)}
                          className="w-36 rounded-lg border border-[#CBD5E1] px-3 py-1.5 text-sm font-mono tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleSaveCap}
                          className="rounded-lg bg-[#1B4332] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#143326]"
                        >
                          Enable Auto-Sign Up to Cap
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
