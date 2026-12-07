# Relok master plan: what we build, in what order, and how we ship it

This is the single order of work. It joins four earlier pieces:

- **USPs and where the value comes from** (below, §1)
- **Pricing and revenue**: [MONETIZATION_PLAN.md](MONETIZATION_PLAN.md)
- **Roles, payments, verification and e-sign, table by table**: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)
- **Going live and operations**: [DEPLOYMENT.md](DEPLOYMENT.md)

The new work is relocation: furnished monthly stays, company accounts, the relocation tracker, move-in services, support for foreign staff and managed owners.

Where this file and IMPLEMENTATION_PLAN.md disagree on **order or migration numbers**, this file wins. The table contents in IMPLEMENTATION_PLAN.md §4 still apply.

---

## 1. What we are building, in one page

**Positioning:** *Relok: move into Gandhinagar in 7 days. Verified homes, honest brokers, paperwork done online. We get paid when you move in.*

| USP | What it means in the product | Phase |
|---|---|---|
| We earn when the deal closes, not by selling leads | Small listing fee; money comes from agreements, packages and services | 2–3 |
| Privacy by default | Masked contacts; the address is shown only after a booked visit | 1 |
| Built for Gujarat | Gujarat stamp duty, tenant police registration, local agreement clauses | 3 |
| Relocation, not just renting | Monthly furnished stays, distance to the workplace, company accounts, relocation tracker | 1, 2, 4 |
| Brokers as verified partners | Owner OTP consent, capped and visible brokerage, partner tools | 5 |
| We stay after move-in | Photo handover record, renewal reminders, managed owners | 3, 6 |

**Where the money comes from, in the order it starts:**

1. **Day 1, run by hand:**
   - ₹49 listings (already built)
   - agreement service (Leegality dashboard plus UPI)
   - police registration help
   - relocation packages sold to employers by hand
2. **Phase 2:** payments go through a gateway, plus featured listings and furnished stay listings.
3. **Phase 3:** agreement fees inside the app.
4. **Phase 4:** company accounts (B2B packages and a monthly invoice) and move-in service commissions.
5. **Phase 5:** broker plans and owner and PG subscriptions.
6. **Phase 6:** managed owners at 8–10% of rent, and interpreter bookings.

**What makes the company valuable** (track these from Phase 1, §6):
- deals closed through Relok
- rent value of those deals
- Relok's share of that value
- signed company contracts
- renewal rate after 11 months
- density in Gandhinagar

Listing counts are not on that list.

---

## 2. System design

### 2.1 What stays the same

The stack does not change:
- Next.js 16 App Router with Server Actions behind `defineAction`
- Supabase Postgres 17 with row-level security (RLS) as the real security layer
- Storage, Realtime
- Vercel `bom1`, Resend, Sentry, Turnstile

Every new feature follows the same pattern as today:
- a migration with RLS, a test file in `supabase/tests` and regenerated types
- a validator in `lib/validators`
- a repository or service in `lib/`
- an action in `actions/`
- a screen in `app/`

### 2.2 New building blocks

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js pages]
  end
  subgraph Vercel bom1
    SA[Server actions<br/>defineAction]
    WH["api/webhooks<br/>payments · esign · kyc"]
    CR["api/cron<br/>freshness · renewals · cleanup · form-c"]
  end
  subgraph Supabase Mumbai
    DB[(Postgres + RLS<br/>SECURITY DEFINER functions)]
    ST[(Storage<br/>photos public · documents private)]
    RT[Realtime chat]
  end
  subgraph Providers behind interfaces
    PAY[lib/payments<br/>Razorpay]
    ES[lib/esign<br/>Leegality]
    KYC[lib/kyc<br/>DigiLocker]
    MSG[lib/notify<br/>Resend · SMS/WhatsApp]
  end
  UI --> SA --> DB
  UI --> RT
  SA --> PAY & ES & KYC & MSG
  PAY -- signed event --> WH
  ES -- signed event --> WH
  KYC -- signed event --> WH
  WH --> DB
  CR --> DB
  SA --> ST
```

The rules that hold everywhere:
1. **Only a verified webhook, or an admin with two-step verification, unlocks anything paid.** The browser never sends an amount the server trusts. Prices come from the `products` and `plans` tables.
2. **Address, phone and identity documents are never in a table the client can read directly.** They are reached through functions that check access and log each reveal.
3. **Roles are separate from plans, entitlements, verification and company membership.**
   - A user has one role: tenant, owner, broker or staff.
   - A user can belong to companies through `org_members`.
   - What a user may do comes from entitlements and memberships, not from extra roles.
4. **Every new area sits behind a feature switch** (`private.app_settings 'features'`), so it can be merged, deployed and tested on staging while switched off in production.
5. **Providers sit behind interfaces** (`lib/payments`, `lib/esign`, `lib/kyc`, `lib/notify`), so a vendor can change without touching screens.

### 2.3 Feature switches

| Switch | Phase | What it covers |
|---|---|---|
| `brokers` | 1 (role only), 5 (full) | Broker sign-up, consent OTP, partner home |
| `relocate` | 1 | `/relocate` request page and admin leads |
| `billing_gateway` | 2 | Gateway checkout, `/billing`, GST invoices. Named so it is not confused with the existing `billing` setting (₹49 UPI listings, migration 025) |
| `featured` | 2 | Boost and featured placement |
| `stays` | 2 | Furnished monthly stay listings and workplace distance |
| `visits` | 3 | Visit slots and booking |
| `agreements` | 3 | Deal room, e-sign, police help |
| `business` | 4 | Company accounts and the HR dashboard |
| `cases` | 4 | Relocation tracker |
| `movein` | 4 | Move-in services booking |
| `verification` | 5 | DigiLocker and document review |
| `subscriptions` | 5 | Owner, PG, Partner and Priority plans |
| `foreign` | 6 | Support for foreign staff, Form C reminders, interpreters |
| `managed` | 6 | Managed by Relok owner plan |
| `tokens` | 7 | Token money held by the gateway, payouts |

### 2.4 Migrations, in build order

Numbers are given in the order they will be written. They replace the numbers in IMPLEMENTATION_PLAN.md §4, whose table contents still apply. Each migration ships with RLS, column grants and a test file.

| # | Name | Phase | Contents (new relocation tables in detail) |
|---|---|---|---|
| 028 | roles_and_flags | 1 | See IMPLEMENTATION_PLAN 028 |
| 029 | private_location | 1 | See IMPLEMENTATION_PLAN 029 |
| 030 | chat_contact_filter | 1 | See IMPLEMENTATION_PLAN 030 |
| 031 | **relocation_requests** | 1 | See the relocation_requests row below this table |
| 032 | catalogue_orders | 2 | See IMPLEMENTATION_PLAN 031. Adds products `relocation_basic`, `relocation_family`, `relocation_expat` |
| 033 | entitlements | 2 | See IMPLEMENTATION_PLAN 032 |
| 034 | **stay_terms_and_workplaces** | 2 | See the stay_terms_and_workplaces row below this table |
| 035 | visits | 3 | See IMPLEMENTATION_PLAN 033. Adds video visits: a `kind` column of in_person or video |
| 036 | agreements | 3 | See IMPLEMENTATION_PLAN 036. Adds `handover_reports` (agreement, kind move_in/move_out, photos, meter readings, signed by both), which settles deposit fights |
| 037 | police_help | 3 | See IMPLEMENTATION_PLAN 037 |
| 038 | **organizations** | 4 | See the organizations row below this table |
| 039 | **relocation_cases** | 4 | See the relocation_cases row below this table |
| 040 | **vendors_and_bookings** | 4 | See the vendors_and_bookings row below this table |
| 041 | verification | 5 | See IMPLEMENTATION_PLAN 034 |
| 042 | broker_representation | 5 | See IMPLEMENTATION_PLAN 035 |
| 043 | **foreign_guests** | 6 | See the foreign_guests row below this table |
| 044 | **managed_properties** | 6 | See the managed_properties row below this table |
| 045 | credits_referrals | 7 | See IMPLEMENTATION_PLAN 038 |
| 046 | leakage_signals | 7 | See IMPLEMENTATION_PLAN 039 |
| 047 | tokens_payouts | 7 | See IMPLEMENTATION_PLAN 040 |

The new relocation tables, in detail:

| Migration | Tables and columns | Security rules |
|---|---|---|
| **relocation_requests** | `relocation_requests`:<ul><li>contact name, email, phone</li><li>`requester_kind` (employee/hr)</li><li>company name, workplace, arrival date, family size</li><li>budget, stay months, services wanted</li><li>notes, status (new/contacted/quoted/won/lost), `assigned_to`, `source`</li></ul> | <ul><li>Insert through an action with Turnstile and a rate limit; works for signed-out visitors.</li><li>Only staff can read and update.</li></ul> |
| **stay_terms_and_workplaces** | <ul><li>`stay_terms`: property id, furnished level, Wi-Fi Mbps, power backup, housekeeping, kitchen, minimum and maximum months, all-inclusive monthly price, `gst_invoice`, `foreign_guests_ok`, `event_stays_opt_in`.</li><li>`workplaces`: name, kind (office park/plant/campus), lat, lng, city. Seeded with GIFT City, Infocity, Sanand GIDC, Dholera, SG Highway.</li><li>`listing_commutes`: property, workplace, minutes, km. Filled by a job from the approximate location only.</li></ul> | <ul><li>Owner writes stay terms only for their own listing.</li><li>Commutes are computed from `approx_lat`/`approx_lng`, so the exact address is never exposed.</li></ul> |
| **organizations** | <ul><li>`organizations`: name, GSTIN, billing address, `credit_terms_days`, status.</li><li>`org_members`: org, user, role (org_admin/hr/employee), invited_by, status.</li><li>`org_budgets`: org, per-employee cap, stay months.</li><li>`org_invoices`: monthly, with lines from orders.</li></ul> | <ul><li>A member sees only their own organization.</li><li>HR sees employees and cases of their own organization only.</li><li>Employees see only themselves.</li><li>Invites by email link, which expires.</li><li>Only staff can create an organization in Phase 4.</li></ul> |
| **relocation_cases** | <ul><li>`relocation_cases`: org (nullable for self-paying people), employee user, package product, arrival date, status (open/searching/booked/moved_in/closed), coordinator.</li><li>`case_tasks`: case, kind (airport_pickup, temp_stay, visits, agreement, police_registration, form_c, frro, bank, sim, school, driver, custom), status, due date, assignee, notes, document paths.</li><li>`case_events`: append-only.</li></ul> | <ul><li>Readable by: the employee, HR of the same organization, the assigned coordinator, and admins.</li><li>Tasks change only through functions that write `case_events`.</li><li>Documents go in the private bucket, read through short-lived signed URLs.</li></ul> |
| **vendors_and_bookings** | <ul><li>`vendors`: name, category (movers, furniture, cleaning, pickup, interpreter, driver, broadband), areas, `commission_pct`, status, contact (staff only).</li><li>`service_bookings`: user, case (optional), vendor, date, quoted amount, commission, status.</li></ul> | <ul><li>Only staff can manage vendors.</li><li>The user sees only their own bookings.</li><li>The vendor's contact is shown after the booking is confirmed, using the same masking rule as chat.</li></ul> |
| **foreign_guests** | <ul><li>`foreign_guest_stays`: case or agreement, nationality, arrival, `form_c_due_at`, `form_c_filed_at`, `frro_due_at`, `frro_done_at`, document paths.</li><li>No passport numbers in columns.</li><li>A languages column on users and vendors.</li></ul> | <ul><li>Only the guest, the host for that stay, the coordinator and admins can read.</li><li>Documents are deleted 90 days after the stay ends.</li><li>The reminder job (`/api/cron/form-c`) sends notices only, with no personal data in the message body.</li></ul> |
| **managed_properties** | <ul><li>`managed_properties`: property, owner, fee %, start date, status.</li><li>`maintenance_tickets`: property, raised_by, category, status, vendor, cost.</li><li>`inspections`: property, date, photos, notes.</li><li>`rent_ledger`: property, month, due, received, fee, paid out.</li></ul> | <ul><li>Owner sees their own records.</li><li>Tenant can raise and see tickets for their own home.</li><li>Ledger writes go only through functions.</li></ul> |

### 2.5 New code by area

| Area | Library | Actions | Screens |
|---|---|---|---|
| Foundation (Phase 1) | `lib/features.ts` (switches), `lib/contact-filter.ts` | `staff.actions.ts` (switches) | Nav for brokers; listing page shows approximate area only |
| Relocation leads | `lib/validators/relocation.ts` | `relocation.actions.ts`: `submitRelocationRequest`, `updateRequestStatus` | `/relocate` (public, signed-out allowed), Admin → Leads |
| Payments | `lib/payments/`, `lib/pricing.ts`, `lib/entitlements.ts` | `billing.actions.ts` (extended) | `/billing`, checkout sheet |
| Stays | `lib/stays.ts`, `lib/commute.ts` | `property.actions.ts` (stay terms), `marketplace.actions.ts` (filters) | Post flow step "Monthly stay", Explore filters "Furnished stay" and "Near my workplace", badge and travel time on cards |
| Deal closing | `lib/esign/`, `lib/agreements.ts` | `visits.actions.ts`, `agreements.actions.ts` | `/visits`, `/deals/[id]` (deal room), handover report |
| Business | `lib/org.ts` | `org.actions.ts`, `cases.actions.ts`, `movein.actions.ts` | `/business` (sales page plus HR dashboard), `/cases/[id]`, `/move-in` (vendor services). **`/services` is already taken** by the existing app route, so the new one is `/move-in` |
| Trust and brokers | `lib/kyc/`, `lib/notify/` | `verify.actions.ts`, `partner.actions.ts` | `/verify`, `/partner` |
| Foreign and managed | `lib/foreign.ts` | `foreign.actions.ts`, `managed.actions.ts` | Case tasks for Form C and FRRO, interpreter booking, owner "Managed" tab, tickets |
| Admin | – | – | New admin tabs: Leads, Orders, Cases, Vendors, Verifications, Organizations, Managed |

New jobs, added to `vercel.json`:
- `renewals`: 30 and 7 days before an agreement ends
- `documents-cleanup`
- `form-c`: due within 24 hours
- `commutes`: fill the travel times for new listings

---

## 3. The flow, step by step

Each phase follows the same loop, described in §4: build behind a switch, test on staging, deploy, switch on, then measure. The **sales track** runs alongside each phase from day one; most of it needs no code.

### Phase 0: this week. Sell by hand and get the paperwork moving (no code)

| # | Task | Done when |
|---|---|---|
| 0.1 | Set up the production Supabase project, rotate the exposed keys, go live on Gandhinagar ([DEPLOYMENT.md](DEPLOYMENT.md) §0–6) | `npm run smoke` passes on relok.co |
| 0.2 | Create a **staging** Supabase project (Mumbai, Free plan is fine) and point Vercel's Preview environment variables at it | Preview deploys use staging data |
| 0.3 | Switch on ₹49 listing billing (UPI and UTR, already built) | First paid listing |
| 0.4 | Start the slow items: company and GST, Razorpay, Leegality, DigiLocker provider, SMS DLT, lawyer (agreement template, stamp duty, Form C/FRRO steps, terms), CA (GST, TDS) | Applications submitted |
| 0.5 | Sales track: <ul><li>message 30 GIFT City HR and admin teams and 10 Sanand plant admin teams</li><li>sign up 10–15 furnished flats near GIFT City and Infocity</li><li>sell the first relocation packages, agreements and police help by hand (UPI, WhatsApp)</li></ul> | 3 paid relocations or agreements |

### Phase 1: weeks 1–2. Foundation, privacy and lead capture

| # | Task | Effort |
|---|---|---|
| 1.1 | Migration 028 roles and switches, `lib/features.ts`, broker role in nav (sign-up still switched off) | 3 days |
| 1.2 | Migration 029 private location: column privileges hide `address`, `latitude` and `longitude` from members; approximate position 150–400 m away; the exact address only through `listing_location()` (owner and staff now, confirmed visit in Phase 3), staff reads logged | 3 days |
| 1.3 | Migration 030 chat contact filter: a database trigger hides mobile numbers (digits or words), emails and WhatsApp/Telegram links in chats about a listing or with an owner or broker, until the chat is unlocked; roommate chats between tenants are not filtered; warning in the chat box before sending | 2 days |
| 1.4 | Migration 031 relocation requests, the "Request a place" page at `/relocate` (behind the `relocate` switch, signed-in members only, linked from Explore and the sidebar, form filled in from the profile and the area being explored, rate limits), Admin → Leads for admins and moderators, an email to staff for each new lead (`RELOCATION_LEADS_EMAIL`), leads deleted 18 months after the last update unless won | 2 days |
| 1.5 | Landing page: add a "Relocating to Gandhinagar?" section linking to `/relocate` | 0.5 day |

**Exit:** address and phone leaks are closed, and company leads arrive in the admin panel instead of WhatsApp.

### Phase 2: weeks 3–5. Payments and furnished stays

| # | Task | Effort |
|---|---|---|
| 2.1 | Migrations 032–033: products, orders, entitlements; Razorpay checkout and webhook; GST invoices; `/billing`; ₹49 listings moved onto entitlements. Needs the CSP and `Permissions-Policy` changes in `next.config.ts` | 8–10 days |
| 2.2 | Featured listings (migration 035): ₹99 / 7 days, ₹299 / 30 days; `featured_until` kept by a trigger from entitlements; Explore sorts featured first (also inside each area group) with a badge; Boost in My places; admins can feature free (launch offers); daily job clears ended periods | 2–3 days |
| 2.3 | Migration 036 `stay_terms` (owner-only writes behind the `stays` switch, monthly stays of 1+ months only); stay section on the edit page; workplaces and travel times computed in `lib/commute.ts` from area centres (no job, no addresses); Explore filters "Furnished monthly stays" and "Near my workplace" with a time limit; stay terms and "Getting to work" on the listing page | 4 days |

**Exit:** money comes in through the gateway with automatic unlocks, and furnished stays are searchable by workplace.

### Phase 3: weeks 6–9. Closing the deal inside Relok

| # | Task | Effort |
|---|---|---|
| 3.1 | Migration 035: visits, in person and by video, with the address window opening after a confirmed visit | 4–5 days |
| 3.2 | Migrations 036–037: deal room, agreement terms locked by hash, Leegality e-sign and e-stamp, police help, handover reports | 10–12 days |
| 3.3 | Renewals job, and "renew on Relok" for an agreement that is ending | 1 day |

**Exit:** a tenant can go from visit to signed agreement to handover without leaving the app. This is the main USP running in the product.

### Phase 4: weeks 10–14. Companies and relocation (the biggest money)

| # | Task | Effort |
|---|---|---|
| 4.1 | Migration 038: organizations, staff-created company accounts, HR invites, budgets, `/business` dashboard | 5 days |
| 4.2 | Migration 039: relocation cases and tasks, `/cases/[id]` shared by employee, HR and coordinator, Admin → Cases | 6 days |
| 4.3 | Migration 040: vendors and `/move-in` bookings, with commission recorded on each booking | 4 days |
| 4.4 | Monthly company invoice: one GST invoice per organization, built from orders | 2 days |

**Exit:** the first paying company tracks its employees' moves in Relok and pays one invoice.

### Phase 5: weeks 15–19. Trust and brokers

| # | Task | Effort |
|---|---|---|
| 5.1 | Migration 041: identity verification through DigiLocker, ownership document review, deletion schedule | 5–6 days |
| 5.2 | Migration 042: broker onboarding, owner consent OTP, duplicate-listing check, `/partner` home, Partner plans | 8–10 days |
| 5.3 | Subscriptions: Owner Plus, PG, Partner and Priority plans, coupons | 5–6 days |

**Exit:** verified brokers list with owner consent, and subscriptions renew automatically.

### Phase 6: weeks 20–24. Foreign staff and managed owners

| # | Task | Effort |
|---|---|---|
| 6.1 | Migration 043: Form C and FRRO tasks, the form-c reminder job, interpreter vendors, language preferences, prices shown in other currencies | 5 days |
| 6.2 | Migration 044: Managed by Relok, with rent ledger, maintenance tickets, inspections and the owner tab | 7 days |
| 6.3 | Open selected Ahmedabad areas (Shela, South Bopal, SG Highway) for furnished stays only, once the first Sanand client needs them | 1 day |

### Phase 7: 2027 and later

- Credits, referrals and risk signals (migrations 045–046).
- Token money held by the gateway, and broker payouts (migration 047).
- Serviced flats Relok runs itself (Business 1), once corporate demand is proven.
- Nightly and event stays for the 2029 Games and CWG 2030, after confirming the homestay rules, and a channel-manager integration.

**Total:** about 24 weeks of build for one developer working with Claude. Revenue starts in Phase 0 and grows at each exit.

---

## 4. How each change ships (deployment flow)

### 4.1 Environments

| Environment | App | Database | Used for |
|---|---|---|---|
| Local | `npm run dev` | Local Postgres for `npm run test:db`; the dev Supabase project for the app | Building |
| Staging | Vercel **Preview** deploys | **Staging** Supabase project (new, step 0.2) | Testing a change with real flows: payment test mode, Leegality sandbox |
| Production | Vercel Production, relok.co | Production Supabase project | Real users |

Provider keys follow the same split. Test-mode keys (Razorpay test, Leegality sandbox, KYC sandbox) go in Preview; live keys go in Production only.

### 4.2 The loop for every step

```mermaid
flowchart TD
  A["Build locally: migration + RLS + tests, code, behind a switch"] --> B["npm run check · npm run test:db · npm run build"]
  B --> C["Apply migration to STAGING: supabase db push"]
  C --> D["Vercel Preview deploy · npm run e2e against it"]
  D --> E{"All green?"}
  E -- no --> A
  E -- yes --> F["Apply migration to PRODUCTION first"]
  F --> G["Commit and push to main → CI → Vercel production deploy"]
  G --> H["npm run smoke -- https://relok.co"]
  H --> I["Switch the feature on for staff only, then everyone"]
  I --> J["Watch Sentry and metrics for 24 hours"]
```

The rules:
1. **Migrations are additive.** Add columns and tables first, and switch code over in the same deploy or the next. Remove old columns only in a later migration, once nothing reads them. This way the database can go first and the old app keeps working, so there is no downtime.
2. **Never edit an applied migration.** Fix a mistake with a new numbered file.
3. **A new feature is switched off when it is deployed.** Turning it on is a separate, reversible step.
4. **Rollback:**
   - app: Vercel → promote the previous deployment (seconds)
   - feature: switch it off
   - database: a forward-fix migration, or point-in-time restore for data loss (Pro plan)
5. **Secrets** live only in Vercel environment variables, never in `NEXT_PUBLIC_*`. Every new variable goes in `.env.example` and is added to the startup check in `lib/env.ts` when it is required.
6. **Webhooks:**
   - Register the staging URL in sandbox mode and the production URL in live mode.
   - Every handler checks the signature, stores the event id and is idempotent.
7. **CI** (`.github/workflows/ci.yml`, already running): types, lint, unit tests, build, every migration with policy tests, and a dependency audit. Add the new `supabase/tests/*_test.sql` files to `run.sh` as each migration is added.

### 4.3 Things to add to the deployment setup

| When | Add |
|---|---|
| Phase 0 | Staging Supabase project and Preview environment variables; enable point-in-time recovery on production |
| Phase 2 | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`; CSP adds `checkout.razorpay.com` (script and frame) and `api.razorpay.com` (connect); `Permissions-Policy` allows `payment=(self "https://checkout.razorpay.com")` |
| Phase 3 | `LEEGALITY_*` keys and webhook secret; private `documents` bucket |
| Phase 4 | Cron entries for `renewals` and `commutes` |
| Phase 5 | `KYC_*` keys, SMS DLT templates, `documents-cleanup` cron |
| Phase 6 | `form-c` cron |

New cron jobs may need a paid Vercel plan, which runs crons more often and allows more of them. Check the current limits on the plan in use before Phase 4.

---

## 5. Security checklist for every phase

- RLS on every new table, a deny-by-default test, and a test for each role that should have access.
- Prices are read from the database, and paid unlocks come only from webhooks.
- Personal and document data stays in private buckets, read through short-lived signed URLs, with deletion dates.
- HR can never see another company's data. Write a test that tries it.
- Staff actions are logged in `admin_audit`. Admins need two-step verification: set `REQUIRE_STAFF_MFA=on` before real users arrive.
- Rate limits on every public form (`/relocate`, OTP, visit requests).
- Follow India's data protection law (DPDP Act): consent text on forms that collect identity or travel details, and a privacy notice updated for each new kind of data.

---

## 6. What to measure (from Phase 1)

| Number | Why it matters | Where it comes from |
|---|---|---|
| Relocation leads to won | Sales pipeline | `relocation_requests.status` |
| Deals closed in Relok each month | The main USP and the main value driver | `agreements` signed |
| Rent value of those deals, and Relok's revenue as a share of it | Shows the business earns from outcomes | `orders`, agreement terms |
| Paying companies, and revenue per company | Recurring B2B revenue | `organizations`, `org_invoices` |
| Days from relocation request to move-in | Proves the 7-day promise | `relocation_cases` |
| Renewal rate after 11 months | Repeat revenue | renewals |
| Contact-leak attempts caught | Whether deals are leaving the app | `messages.masked`, risk signals |

Add an admin "Numbers" tab in Phase 2 that reads these through staff-only functions.

---

## 7. Open questions to settle before the phase that needs them

| Question | Who answers | Needed by |
|---|---|---|
| Gujarat stamp duty for 11-month agreements | Lawyer | Phase 3 |
| Current Form C and FRRO steps under the Immigration and Foreigners Act, 2025 | Lawyer | Phase 6, before selling "paperwork handled" to foreign teams |
| GST on packages, commissions and managed fees; TDS on broker payouts | CA | Phase 2 |
| Relocation package prices (currently estimates: ₹40,000–1.5 lakh per family) | First 3 clients, quoted by hand | Phase 4 |
| Do society rules allow furnished monthly stays in each building | Owner, checked per listing | Phase 2 |
