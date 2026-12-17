# Architecture & Product Decision Log (`docs/DECISIONS.md`)

Records settled handbook calls, open Part 16 decisions adopted for this POC, and runtime environment adaptations.

---

## D-001 · Persistence Engine (`node:sqlite` Embedded Database)
- **Context**: The handbook defaults to MongoDB in production, while the AI Studio runtime runs Node.js `v22` on a single host without external database provisioning.
- **Decision**: Use Node 22 built-in `node:sqlite` (`DatabaseSync` at `./data/app.db`) for zero-external-dependency, ACID persistence across restarts (`server/db/database.ts`), exposing typed repositories per domain record.
- **Reversibility**: Repository helpers isolate storage from `server/core/`, allowing migration to MongoDB or PostgreSQL behind the same typed contracts.

## D-002 · Model Orchestration & Deterministic Authority
- **Context**: Handbook Part 6/10 requires that models extract and phrase while the engine performs all math, ranking, terms, holds, and signatures.
- **Decision**: Integrate `@google/genai` (`ai.interactions.create` with `gemini-4-hydrogen`) behind `server/adapters/` with automatic deterministic fallback when `GEMINI_API_KEY` is absent, unavailable, or toggle-disabled (`Use Live AI`). All outbound monetary totals, breakdowns, and dates flow from typed core engine objects.

## D-003 · Squeez Event Fee & Organizer-Side White-Label Fee (Part 16 #1)
- **Decision**: Ship POC default `squeezFeePct: 5` on `merchantOfRecord: 'squeez'` settlements (applied in `EventOrder.settlement` and tested in `EC-40` / `ED-25`), with `0%` additional organizer-side fee on white-label doors (`squeez_concierge`, `white_label`, `perfect_access`).
- **Status**: Default configurable per `VenueConfig`.

## D-004 · Default Deposit & Cancellation Norms (`DT-5`, `DT-6`, Part 16 #2)
- **Decision**: Ship handbook `DT-5` (`90+ days: 25% + 25% at T-60 + balance`, `30–89 days: 50% + balance`, `<30 days: 100%`) and `DT-6` (`<=72h & >=30d: full refund`, `90+ days: keep deposit`, `30–89 days: keep 50%`, `<30 days: keep 100%`) as venue defaults, overridable per `VenueConfig.terms` and `VenueConfig.concessionLadder`.

## D-005 · Event Desk Standalone Website Front Door (`BR-10`, Part 16 #3)
- **Decision**: The Event Desk serves both network Concierge `SC-02` dispatches and standalone venue-site visitors via `POST /api/desk/:venueId/widget/chat` (`EventDeskWorkspace.tsx` Front-Door Widget tab), answering policy questions from the SQLite RAG knowledge base and quoting/booking self-service packages (`7–24` band at `Driftwood Range`) end-to-end.

## D-006 · Off-Network Outreach Draft-Only Policy (Part 16 #4)
- **Decision**: Strictly enforce `EC-21` and `EC-22`: zero outbound email sends and zero third-party web form POSTs (`Bayside Links`). The Concierge generates copy-ready email drafts answering the target venue's published `inquiryFormFields` first, and parses pasted venue replies into `Proposal` with source spans (`EC-23`).

## D-007 · E-Signature & Consent Mechanism (Part 16 #5)
- **Decision**: Use native click-to-sign (`method: 'click_to_sign'` / `'electronic_agent'`) storing signer, timestamp, device, `orderVersion`, `cardVersionSeen`, `authorityGrantId`, SHA-256 `documentHash`, and explicit POC simulation notice.

## D-008 · Tax Calculation Source (Part 16 #6)
- **Decision**: Use venue-level tax settings (`VenueConfig.taxPct`, `roomBlockTerms.lodgingTaxPct`, and `taxExemptEligible`), preserving explicit `null` (`not_stated` for `Driftwood Range`) rather than inventing tax rates (`TC-87`).

## D-009 · Loyalty Points Hybrid Payment Display (Part 16 #7)
- **Decision**: Implement P2 simulated loyalty points payment in `POST /api/orders/:id/payments/:itemId/pay` (`chargeMethod: 'loyalty_hybrid'`). Organizer UI records `pointsApplied` inside the program ecosystem without exposing dollar-per-point conversion rates alongside points (`BR-22`).

## D-010 · Resort Room Blocks vs. Resort Billing (`ED-36`, Part 16 #9)
- **Decision**: Palmetto Dunes quotes rooms as a standalone `lodging` component with nightly rate, cutoff, `80%` attrition calculation (`ceil(block * 0.8)` vs pickup), `$25` resort fee, and `12%` lodging tax, clearly indicating reservations/rooming list remain in the resort's own system.

## D-011 · Weight Profiles & Explicit Confirmation (`BR-54`, `BR-55`, Part 16 #11)
- **Decision**: Ship 5 Organizer default profiles (`Charity Yield`, `Corporate Convenience`, `Premium Client Experience`, `Weather Certainty`, `Lowest Friction`) and 5 Operator default profiles (`Protect Prime Tee Sheet`, `Fill Shoulder Inventory`, `Maximize Total Account Value`, `Community/Charity Strategy`, `New-Venue Utilization`). Inferred conversational preferences stay `unconfirmed` until explicitly accepted (`TC-90`).

## D-012 · Forward Demand, Holds & Margin of Safety (`DT-3C`, Part 16 #12–15)
- **Decision**:
  - Dates beyond `teeSheetHorizonDays` never return live tee-sheet availability; `buildDemandForecast()` creates dated `SC-16` records (`forecast_available` / `forecast_constrained`).
  - Forecast holds (`isForecastHold`) are disabled by default unless explicitly permitted on an authorized date class (`ED-50`, `TC-98`).
  - Margin-of-safety checks evaluate `opportunityCostGapCents / max(displacedRegularDayContributionCents, 1)` against operator thresholds and compare multiple structures (`full_shotgun`, `consecutive_tee_time_block`, `thursday_alternate`, `alternate_daypart`).
  - Actuals ingestion (`POST /api/venues/:id/actuals`) logs component variance and increments `calibrationVersion` without mutating historical decisions (`TC-100`).

## D-013 · Simulated POC Boundary Adapters
- **Decision**: Local POC simulators power Hosted Payment Checkout, Click-to-Sign E-SIGN/UETA, Transactional Email/SMS Outbox, Maps Road Distance (`straight_line × 1.3` fallback when unavailable), IRS Tax-Exempt EIN Registry, and Loyalty Points, each clearly marked as simulated across API payloads and UI notices.
