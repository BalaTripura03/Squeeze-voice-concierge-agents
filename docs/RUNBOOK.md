# Operations & Incident Runbook (`docs/RUNBOOK.md`)

Operational procedures for running, resetting, pausing, recovering, and validating the Squeez Golf Event Concierge & Event Desk POC.

---

## 1. Local Startup & Build Verification

### Development Mode
1. Ensure Node.js `v22+` and dependencies (`npm install`) are installed.
2. Optional: configure `GEMINI_API_KEY` in the runtime environment to enable live `@google/genai` (`ai.interactions.create`, `gemini-4-hydrogen`) phrasing alongside the deterministic engine. When absent, the deterministic adapter runs seamlessly with zero errors.
3. Start the combined Express + Vite server on **port 3000**:
   ```bash
   npm run dev
   ```

### Production Build & Start
```bash
npm run lint    # TypeScript check (tsc --noEmit)
npm run build   # Build SPA assets into dist/
npm run start   # Serves dist/ and /api/* via node server.ts on port 3000
```

### Automated Verification & Static Boundary Check (`TC-47`)
```bash
npx tsx server/tests/run_tests.ts
```
- Confirms `0` pack/vertical terms inside `server/core/`.
- Executes all 20 end-to-end scenario, compliance, and math assertions plus the 500-run Agent-vs-Agent negotiation simulator.

---

## 2. Demo Personas & Fixture World Reset

### Pre-Seeded Demo Accounts (`password: demo-password`)
| User | Role | Primary Workspace |
|---|---|---|
| `dana@youthmentoring.org` | `organizer` | Concierge (Dana's Youth Mentoring Tournament) |
| `elena@youthmentoring.org` | `organizer_approver` | Approvals (`$10,813.90` Marcus approval pre-seeded) |
| `marcus@apexcorp.com` | `organizer` | Concierge (Marcus's Client Day & Resort Overnight) |
| `priya@familyevents.org` | `organizer` | Concierge / Venue Widget (10-kid Birthday Party) |
| `ray@lantanasprings.com` | `venue_gm` | Event Desk (`Lantana Springs`, grant, yield, pipeline) |
| `director@palmettodunes.com` | `venue_sales` | Event Desk (`Palmetto Dunes` resort blocks & conflicts) |
| `ops@trysqueez.com` | `squeez_ops` | Operations & QA (`ED-35` switches, audit, outbox, GDPR) |

### Resetting the Fixture World
- **UI**: Click **Reset Demo** in the top-right header bar.
- **API**: `POST /api/demo/reset` (requires authenticated bearer token).
- Re-seeds Part 15's 7 venues, RAG venue policy documents, Authority Grants, Weight Profiles, Marcus's pending approver card, and audit ledger in `./data/app.db`.

---

## 3. Emergency Controls & Capability Switches (`ED-35`)

Operators (`venue_gm`, `parent_operator`) and Squeez Operations (`squeez_ops`) can halt autonomous or transactional actions immediately—effective on the **next API call** (`TC-66`):
1. Open **Operations → Capability Switches**.
2. Select target scope (`global` or specific `venueId`).
3. Toggle **Negotiation**, **Signing**, or **Payments** off.
4. **Effect**: Active holds and already-issued proposals remain valid (`protectedByPaymentRetry` holds stay protected); any new counter, signature, or checkout attempt returns `switched_off` and logs an `AuditEvent`.

---

## 4. Handling Common Operational Incidents

### Degraded AI Model or Maps Service Outage
- **Model Unavailable**: Deterministic concierge/desk orchestrators handle all intake, slot parsing, quote generation, and counter ladder logic; typed rules and math never fail.
- **Maps Unavailable**: Market Scan automatically falls back to `straight_line_miles × 1.3` and sets `distanceBasis: 'estimated'` (`TC-61`, `DT-3`).

### Conflicting Venue Terms or Stale Published Pages (`EC-48`, `ED-38`)
- Triggered when a venue's public page disagrees with Desk configuration (`Palmetto Dunes` 180 vs 220 ballroom capacity) or a term is >90 days old (`DT-15`).
- Check **Event Desk → Pipeline & Insights** or trigger `POST /api/venues/:id/terms-changed`. Open proposals are flagged and signing stays blocked until the affected term is explicitly confirmed.

### Stuck Approvals or Revoked Authority Grants (`TC-31`, `TC-40`)
- To revoke autonomous signing immediately: `DELETE /api/venues/:id/grant` (or click **Revoke Grant** in **Event Desk → Grant & Resources**). Open proposals stay valid, while all new signing attempts create a human `ApprovalItem` in **Approvals**.

### Failed Payment & Protected Hold Recovery (`DT-14`, `TC-24`)
- On a failed deposit/scheduled payment via `POST /api/orders/:id/payments/:itemId/fail`, the order's `Hold` switches to `protectedByPaymentRetry: true` so expiry sweeps do not release the date. Retry payment or escalate from **Approvals / Operations**.

### Refunds & Disputes (`ED-24`, `SC-07`, `TC-57`)
- Cancellation (`POST /api/orders/:id/cancel`) computes the exact refund and retained fee strictly from the signed Event Order's `cancellationLadder` (`DT-6`) and logs the refund back to the original `PaymentItem`.
- Weather closures (`POST /api/orders/:id/weather`) apply `DT-12` (`reschedule` within 12 months or `refund_golf` if before start; prepared food remains chargeable).
- Full dispute evidence packs are downloadable from **Operations → Append-Only Audit Trail → Export Audit CSV** (or `GET /api/orders/:id/audit`).

### GDPR / Organizer Erasure (`TC-56`)
- Navigate to **Operations → GDPR Deletion Request (`TC-56`)**, supply `tenantId`, and execute. Scrubs personal contact info from briefs while retaining statutory `EventOrder`, `PaymentItem`, and `AuditEvent` records with a deletion audit row.
