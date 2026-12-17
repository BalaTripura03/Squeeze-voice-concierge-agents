# Requirements Traceability Matrix (`docs/REQUIREMENTS_TRACEABILITY.md`)

Maps Handbook v7 Business Requirements (`BR`), Concierge (`EC`), Event Desk (`ED`), Shared Contract (`SC`), Decision Tables (`DT`), and Test Cases (`TC`) to codebase modules, API endpoints, UI components, and automated QA checks.

---

## 1. Core Architectural & Pack Separation

| IDs | Summary | Implementation Modules | Verification |
|---|---|---|---|
| `BR-35`, `BR-36`, `TC-47`, `TC-48` | Pack-agnostic deterministic core; 2 launch golf packs + `private_dining` dry-run pack; parent/child rule inheritance | `server/core/*.ts`, `server/packs/{types,golf_course,golf_entertainment,private_dining,index,mapper}.ts` | `TC-47` static term check (`0` violations), `TC-48` Private Dining dry run (`PASS`) |
| `SC-01` – `SC-17` | Full shared typed contract, UTC timestamps, integer cents, entity versioning | `shared/types.ts`, `server/db/database.ts` | Checked across all scenarios & `SIM-500` |
| `BR-37`, `BR-50`, `TC-54`, `TC-81` | Append-only audit log (`SC-11`); every opportunity owns stage, owner & next step | `server/core/lifecycle.ts`, `server/api/routes.ts`, `OperationsWorkspace.tsx`, `EventDeskWorkspace.tsx` | `AuditEvent` writes on every mutation; CSV export |

## 2. Concierge (`EC-01` – `EC-60`) & Organizer Math

| IDs | Summary | Implementation Modules | Verification |
|---|---|---|---|
| `EC-01` – `EC-03`, `BR-29`, `BR-32`, `TC-01`, `TC-02`, `TC-52`, `TC-59` | Door tracking, Squeez Secure email/mobile verification gate, mandatory AI assistant disclosure, youth 18+ gate & zero child PII | `server/agents/concierge/agent.ts`, `server/agents/desk/agent.ts`, `server/api/routes.ts`, `ConciergeWorkspace.tsx` | `TC-52` PASS, `SCEN-08` Priya PASS |
| `EC-04` – `EC-09`, `EC-49`, `EC-50`, `EC-52`, `TC-03` – `TC-07`, `TC-75` | <=3 questions/turn intake, separate attendee groups (golfers vs lunch guests), private `budgetCeiling` & `privateNotes`, summary confirmation gate | `server/agents/concierge/agent.ts`, `server/core/negotiation.ts`, `ConciergeWorkspace.tsx` | `SCEN-01` PASS, `SCEN-07` / `TC-06` / `TC-69` PASS |
| `EC-10` – `EC-15`, `EC-46`, `EC-55`, `DT-13`, `DT-19`, `TC-08` – `TC-12`, `TC-63`, `TC-64`, `TC-78` | Player/foursome pricing, break-even & 3-level net raised, 16-line labeled budget worksheet, IRS EIN lookup, charity legal flag (no advice), conflicting page source preservation | `server/core/math.ts`, `server/adapters/index.ts`, `ConciergeWorkspace.tsx` | `SCEN-02` PASS (`$150/$600`), `TC-11-12` PASS, `SCEN-13` Palmetto Dunes 180 vs 220 conflict PASS |
| `EC-16` – `EC-22`, `EC-51`, `EC-53`, `EC-57` – `EC-60`, `DT-3`, `DT-3A`, `DT-3B`, `TC-13` – `TC-15`, `TC-61`, `TC-62`, `TC-76`, `TC-77`, `TC-89` – `TC-92` | 7-venue market scan, road/estimated distance, resort dedup, missing type notice without auto-widening, 4 exclusive lanes, confirmed Weight Profiles, sensitivity boundary analysis, off-network email draft (no form submit) | `server/core/matching.ts`, `server/agents/concierge/agent.ts`, `ConciergeWorkspace.tsx` | `SCEN-03` (`TC-61`) PASS, `SCEN-12` (`TC-76`) 10-mi scan PASS, `TC-89-100` Weight & Sensitivity PASS |
| `EC-23` – `EC-30`, `EC-45`, `EC-47`, `EC-48`, `EC-54`, `DT-7`, `DT-11`, `DT-18`, `TC-16` – `TC-20`, `TC-65`, `TC-69`, `TC-79`, `TC-87` | Normalized proposal comparison (`not_stated` preserved), bounded reply parser with source spans, counter ladder inside grant, prompt-injection guard, contact release on accept, Squeez Request (hold Thu + bid Sat) | `server/core/negotiation.ts`, `server/agents/concierge/agent.ts`, `server/api/routes.ts`, `ConciergeWorkspace.tsx` | `SCEN-05`, `SCEN-07`, `SCEN-10` PASS; `SIM-500` 0 privacy leaks & 0 injections |
| `EC-31` – `EC-44`, `EC-56`, `DT-5`, `DT-6`, `DT-9`, `DT-10`, `DT-12`, `DT-14`, `TC-21` – `TC-28`, `TC-43`, `TC-44`, `TC-57`, `TC-58`, `TC-80` | 1-tap approval card, separate approver link, voiding approval on term change, hosted checkout (no PAN logged), retry & hold protection, DT-10 milestones, DT-9 change orders & lock, weather closure, settlement & net-raised worksheet, thank-you & T+30 rebook drafts | `server/core/{math,lifecycle}.ts`, `server/api/routes.ts`, `ConciergeWorkspace.tsx`, `ApproverQueue.tsx` | `SCEN-05` (`$13,250.88`), `SCEN-14` (`$10,813.90`), `SCEN-15` (`$4,267.20`), `TC-24-43-80`, `TC-44`, `TC-45` PASS |

## 3. Event Desk (`ED-01` – `ED-52`), Yield Forecasting & Governance

| IDs | Summary | Implementation Modules | Verification |
|---|---|---|---|
| `ED-01` – `ED-16`, `DT-2`, `DT-4`, `TC-30` – `TC-38`, `TC-71` – `TC-73` | Venue profiles & packs, effective dates, private club access gate, autonomous package quoting (<2 min), Saturday/excluded alternatives, 1st/2nd holds with expiry promotion, website chat widget + RAG citations | `server/agents/desk/agent.ts`, `server/rag/knowledge.ts`, `server/packs/*.ts`, `EventDeskWorkspace.tsx` | `SCEN-04` (`TC-30/36`), `SCEN-09` (`TC-38`), `TC-34` PASS |
| `ED-17` – `ED-35`, `TC-31`, `TC-39` – `TC-46`, `TC-66`, `TC-67`, `TC-81`, `TC-82` | Concession ladder without floor/budget violation, DT-8 cap/grant gate, custom clause routing, sorted approver queue, DT-35 capability switches, Desk revenue-sorted pipeline, insights & printable event sheet | `server/core/{negotiation,lifecycle}.ts`, `server/api/routes.ts`, `EventDeskWorkspace.tsx`, `ApproverQueue.tsx`, `OperationsWorkspace.tsx` | `SCEN-05`, `SCEN-06` (`TC-40`), `TC-52`, `SIM-500` 0 floor/cap violations |
| `ED-36` – `ED-44`, `TC-68`, `TC-70`, `TC-83`, `TC-84` | Room-block component & attrition (`ceil(block * pct)`), source conflict flagging, resort linked resource itinerary recomputation on unavailability | `server/core/math.ts`, `server/api/routes.ts`, `EventDeskWorkspace.tsx` | `SCEN-14` (`TC-83`), `SCEN-15` (`TC-70`), `ED-44` route verified |
| `ED-45` – `ED-52`, `BR-56` – `BR-60`, `DT-3C` – `DT-3E`, `TC-93` – `TC-100` | Private operator Weight Profiles, forward Demand Forecast (`low/base/high`), opportunity-cost gap & margin of safety, multi-structure comparisons, confidence/MOS autonomy guardrails, actuals backtesting & calibration | `server/core/forecast.ts`, `server/api/routes.ts`, `EventDeskWorkspace.tsx` | `TC-89-100` PASS including DT-3E exact `-$1,224.00` gap |
| `BR-53`, `TC-51`, `TC-56`, `TC-85`, `TC-86` | HMAC signature verification, scoped capability RBAC (`TC-85`), GDPR erasure preserving statutory audit records (`TC-56`), audit override logs (`TC-86`) | `server/api/auth.ts`, `server/api/routes.ts`, `OperationsWorkspace.tsx` | `TC-51`, `TC-56`, `TC-85` enforced in routes & ops suite |
