# Shared Typed Contract (`SC-01` – `SC-17`) & Lifecycle Specification

All monetary amounts use **integer cents** (`*Cents`) with single half-up rounding at tax/total boundaries. All machine timestamps use **UTC ISO 8601** strings (`createdAt`, `updatedAt`, `dueAt`, `expiresAt`, `signedAt`). Every shared object carries `id`, `version`, `tenantId`, `createdAt`, `updatedAt`, and `actor`. Source of truth in code: `shared/types.ts`.

---

## 1. Shared Contract Objects

| ID | Object | Primary Owner | Privacy & Governance Boundary |
|---|---|---|---|
| **SC-01** | `Brief` | Concierge / Desk Intake | Every field carries `{ value, source, status, shareable, supportingSpan?, updatedAt }`. `budgetTargetPerPlayerCents`, `budgetCeilingPerPlayerCents`, and `privateNotes` carry `shareable: false`. Youth briefs capture `organizerAge18Plus` + `attendees.guestAgeRange` only (never child PII). |
| **SC-02** | `VenueRequest` | Concierge / Door | Filtered snapshot constructed via `buildShareableRequest()`. Excludes `budgetCeilingPerPlayerCents`, `privateNotes`, `email`, and `phone`. Contact details attach in `releasedContact` **only** upon proposal acceptance (`EC-47`, `TC-69`). Signed with HMAC-SHA256 + idempotency key. |
| **SC-03** | `Proposal` | Event Desk / Off-Network Parser | Typed line items split into `golf`, `food_and_beverage`, `space`, `lodging`, `other`. Separate `serviceCharge`, `taxEstimateCents`, `allInTotalCents`, `perPlayerAllInCents`, `minAttendanceAllInCents`, `maxAttendanceAllInCents`, `inclusions`, `exclusions`, `notStated`, `evidence`, `sourceConflicts`, and `terms` (`DT-18` term statuses). |
| **SC-04** | `Counter` | Concierge / Event Desk | Typed `asks[]` (`date`, `daypart`, `start`, `format`, `inclusion`, `tier`, `deposit_timing`, `price_per_unit`, `custom_clause`). Free-text `note` is untrusted data (`EC-29`); injection patterns set `outcome: 'injection_blocked'` with zero state change. |
| **SC-05** | `Hold` | Event Desk | `optionNumber: 1 \| 2`, `inventoryRefs`, `expiresAt` (`DT-4`), `extensionsUsed` (max 1), `protectedByPaymentRetry` (`DT-14`), `isForecastHold` (`ED-50`), `state: active \| extended \| released \| converted \| expired`. Two overlapping 1st-option holds on identical venue/date/daypart cannot exist (`TC-37`). |
| **SC-06** | `EventOrder` | Event Engine | Immutable snapshot of accepted `Proposal`, `acceptedTerms`, `approvalCardVersion`, `approvalVoided`, `documentHash` (SHA-256), `merchantOfRecord`, `lockedHeadcount`, dual `signatures[]` (`electronic_agent` under `authorityGrantId` or `click_to_sign` human), and optional `weatherDeclared` / `settlement`. |
| **SC-07** | `PaymentItem` | Event Engine | Schedule items (`deposit`, `scheduled_installment`, `balance`, `incidental`, `attrition`) with stored-credential `consentCapturedAt`, `consentRuleText`, `noticeSentAt` (3-day notice `DT-5`), `retryCount`, `idempotencyKey`, and `refunds[]`. Never accepts or logs PAN/CVV (`TC-23`). |
| **SC-08** | `ChangeOrder` | Event Engine | Types `headcount \| menu \| start_time \| add_on \| date \| resource \| lodging` capturing `beforeSummary`, `afterSummary`, `beforeTotalCents`, `afterTotalCents`, `priceDifferenceCents`, `ruleApplied`, and mutual approvals (`DT-9`). Reissues Event Sheet upon apply (`ED-29`). |
| **SC-09** | `AuthorityGrant` | Operator Settings | Defines `perEventCapCents` (`null` until explicitly set—no default cap), `openTotalCapCents`, `concessionBudgetPct`, `floorsPerPackageCents`, `excludedDates`, `excludedDayparts`, `namedApprovers`, `responseWindowHours`, `revokedAt`, and person signature (`DT-8`). |
| **SC-10** | `Milestone` | Event Engine | Scheduled from `T` and order deadlines (`DT-10`). Past milestones at signing are marked `skipped` rather than compressed. Includes `owner`, `dueAt`, `isMoneyDeadline`, `remindersSent`, and `actionSummary`. |
| **SC-11** | `AuditEvent` | Event Engine | Append-only ledger (`objectType`, `objectId`, `action`, `actor`, `beforeJson`, `afterJson`, `ruleId`, `promptVersion`, `timestamp`). Survives GDPR organizer erasure while organizer PII is scrubbed (`TC-56`). |
| **SC-12** | `MarketScan` | Event Engine | Up to 7 distinct venues within radius (`DT-3`: straight-line prefilter + road distance or `1.3×` estimated), labeled `fits`, `fits_with_conditions`, `fits_with_unknowns`, or `excluded`. Resorts deduplicated (`TC-77`). Includes `missingVenueTypes`, optional wider radius offer, up to 4 exclusive `lanes`, and `sensitivityBoundary`. |
| **SC-13** | `Opportunity` | Event Desk | Desk pipeline item (`stage: new \| incomplete \| qualified \| proposed \| negotiating \| with_team \| won \| lost`), `completenessPct`, `estimatedValueCents`, `owner`, `nextStep`, `dueAt`, optional `lossReason` (`ED-41`). |
| **SC-14** | `Resource` | Venue Intelligence / Desk | Resort & venue sub-assets (`course`, `tee_time_block`, `bay`, `room_type`, `function_space`, `meal`, `av`, `transport`, `activity`) with `capacityByLayout`, `dependsOnResourceId`, `available`, and `evidence`. Unavailability recomputes dependent itinerary variants (`ED-44`). |
| **SC-15** | `WeightProfile` | Organizer / Operator | Versioned preference criteria (`key`, `weight`, `hardOrSoft`, `target`, `threshold`, `direction`, `visibility`, `supportingSpan`). Active soft criteria normalize deterministically to sum `100` (`DT-3A`, `BR-54`). Supports organizer/org/event and operator/venue inheritance. |
| **SC-16** | `DemandForecast` | Forward Yield Engine | Dated `lowRounds`, `baseRounds`, `highRounds`, `realizedGreenFeeCents`, `ancillaryRegularDayCents`, `regularVariableCostsCents`, `displacedRegularDayContributionCents`, `comparableDates`, `excludedDates`, `confidence`, `bookingCurveVersion`, `calibrationVersion`, `assumptions`, `expiresAt`. Never represents live availability (`DT-20`). |
| **SC-17** | `QuoteDecision` | Event Engine |Deterministic evaluation reconciling `eventContributionCents` vs. `displacedRegularDayContributionCents`, `opportunityCostGapCents`, `marginOfSafetyPct`, `weightedUtilityOperator`, `weightedUtilityOrganizer`, multi-structure `scenarioComparisons`, `ruleOutcomes`, `topDrivers`, and `recommendation`. |

---

## 2. Event Lifecycle State Machine

```text
draft ──(all P0 confirmed)──▶ ready ──(dispatch SC-02)──▶ requested
  │                                                            │
  ▼ (decline/cancel/expire)                                    ▼ (proposal issued)
 lost ◀──────────────────── negotiating ◀──────────────▶ proposed
                                 │                          │
                          (outside grant /           (organizer approves)
                           approver needed)                 ▼
                                 ▼                      accepted
                             with_team                      │
                                 │                   (both signatures)
                          (approved)                        ▼
                                 └──────────────────────▶ signed
                                                            │
                                                    (deposit captured)
                                                            ▼
                                                        confirmed ──(cancel after signing)──▶ canceled
                                                            │
                                                    (count locked & balance)
                                                            ▼
                                                          final
                                                            │
                                                    (incidentals & settlement)
                                                            ▼
                                                        completed
```

### Key State Invariants
- **`accepted` / `signed` Guard (`EC-56`, `TC-80`)**: Any price or term modification after organizer approval sets `approvalVoided = true`, voids open hosted payment sessions, and requires re-approval of the incremented `approvalCardVersion`.
- **`confirmed` Guard (`ED-21`)**: Transition from `signed` to `confirmed` occurs only when the deposit `PaymentItem` reaches `captured` (or explicitly configured exception).
- **`Hold` Expiry & Retry Protection (`DT-4`, `DT-14`, `TC-24`)**: A `Hold` with `protectedByPaymentRetry: true` cannot expire or be released by automated expiry sweeps.
- **Capability Switches (`ED-35`, `TC-66`)**: Toggling `negotiationEnabled`, `signingEnabled`, or `paymentsEnabled` to `false` blocks subsequent actions at API/engine entry with `switched_off` while leaving existing holds and open proposals intact.
