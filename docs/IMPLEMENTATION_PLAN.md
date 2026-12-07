# Relok: implementation plan for roles, plans, payments, verification and e-sign

Status: plan, not built. Written 5 Dec 2026.

This turns [MONETIZATION_PLAN.md](MONETIZATION_PLAN.md) (what we charge and why) into changes in this codebase. The plan follows the same rules as the existing code (see [CODEBASE_OVERVIEW.md](CODEBASE_OVERVIEW.md) and [SECURITY.md](SECURITY.md)):

- **Every rule that protects money or privacy is enforced in Postgres**, using RLS, column grants, triggers and `SECURITY DEFINER` functions. The anon key is public, so a rule enforced only in the app can be bypassed.
- **Every server operation goes through `defineAction`**, which validates with Zod, checks access, checks suspension and rate-limits.
- **Prices and feature switches live in the database**, so they can change without a release.
- Before writing Next.js code, read the matching guide in `node_modules/next/dist/docs/` (see AGENTS.md).

---

## 1. Decisions this plan makes

| # | Decision | Why |
|---|---|---|
| D1 | Add one new **role, `broker`**. PG operators stay `owner`s with a PG plan. Staff stay as they are (admin, moderator). | Brokers need their own screens and limits. A PG operator is an owner with more beds. Fewer roles means fewer access checks to get wrong. |
| D2 | Separate four ideas that are easy to mix up: **role** (who you are), **plan** (what you subscribe to), **entitlement** (what you have bought and until when) and **verification** (what Relok has checked). | Each changes for a different reason and at a different time. |
| D3 | **Only a payment webhook, or an admin acting with two-step verification, can grant an entitlement.** The browser can never do it. | Same model as paid listings in migration 025. |
| D4 | Use **one payment provider** (Razorpay or Cashfree) and **one e-sign provider** (Leegality first), each behind a small interface in `lib/`. | Lets us switch provider without touching features. |
| D5 | A broker **cannot switch** to the tenant role. Owners can still switch, as today. | Stops brokers from harvesting addresses as "tenants". |
| D6 | The exact address **moves out of `properties`** into a private table. | Today any signed-in member can read it (SECURITY.md §8, "Exact listing locations"). |
| D7 | Contact details in chat are **filtered by a database trigger, not a server action**. | Chat messages go from the browser straight to Postgres (`features/chats/hooks/useChat.ts`). A server action would never see them. |

---

## 2. Roles and what each person can do

### 2.1 Roles

| Role | How you get it | Can switch to |
|---|---|---|
| `tenant` | Default at sign-up | `owner` |
| `owner` | Chosen at onboarding or in Profile | `tenant` |
| `broker` (new) | Chosen at onboarding, then **identity check required** before any listing goes live | Nothing. Changing it needs staff |
| `admin` / moderator | Set by staff only, as today | – |

Add `broker` to the `user_role` enum (migration 001), to `set_account_type()` (migration 023) and to `Role` in `components/layout/navConfig.ts`. `set_account_type()` refuses `broker` → anything, and refuses anything → `broker` unless the request goes through broker onboarding.

### 2.2 Access matrix

Legend:
- ✓ = included free
- **₹** = paid or plan-gated
- – = not available

"Partner Free / Pro / Business" are the broker plans.

| Feature | Tenant | Owner | Broker | Staff |
|---|---|---|---|---|
| Explore, Matches, Messages | ✓ | Explore only after switching to tenant | ✓ (Explore, to find listings for clients; no Matches) | ✓ |
| See approximate location (area, sector, ~500 m circle) | ✓ | ✓ | ✓ | ✓ |
| See exact address | After a **confirmed visit** | Own listings | Own or represented listings; others after a confirmed visit | ✓ (logged) |
| Book visits | 3 open requests (10 with **₹ Priority**) | – | 10 (Free), 30 (Pro), 100 (Business) | – |
| Post listings | 1 room share | 1 free for 30 days, then **₹49**/30 days; up to 5 with **₹ Owner Plus**; PG plans for PG/hostel/co-living | 3 (Free), 25 (**₹ Pro**), 100 (**₹ Business**). Each needs the **owner's OTP consent** | – |
| Featured listing | – | **₹99 / 7 days**, **₹299 / 30 days** | Same prices; Pro gets 1 week a month, Business gets 4 | Grant or revoke (admin) |
| Verified badge | **₹99** (identity) | **₹149** (identity + ownership) | Included in Pro and Business; **₹149** on Free | Review queue |
| Rental agreement (e-stamp + e-sign) | **₹249** share | **₹249** share (₹199 on Owner Plus) | **₹349** (Pro) / **₹299** (Business) for the whole agreement | Status only |
| Police registration help | ✓ with a Relok agreement | ✓ with a Relok agreement, **₹149** on its own | ✓ for represented deals | – |
| Token booking (Phase 3) | Pays the token plus **₹199** | Pays the **success fee** (6%, min ₹300, max ₹1,000) | Receives a **payout** | Refunds (admin) |
| Rent reminders and receipts | ✓ | ✓ | – | – |
| Sector spotlight | – | – | **₹999** a month | Slot management |
| Relok Credits and referrals | ✓ | ✓ | ✓ | Adjust (admin, audited) |
| Partner dashboard (leads, payouts) | – | – | ✓ | ✓ |
| Price catalogue, refunds, payouts | – | – | – | **Admin only**, with two-step verification |
| Verification review, leakage review | – | – | – | Admin and moderator |

### 2.3 Navigation per role (`navConfig.ts`)

| Role | Sidebar |
|---|---|
| Tenant | Explore · Matches · **Visits** · **Deals** · Messages · Profile · Services |
| Owner | My places · **Visits** · **Deals** · Messages · **Plan & billing** · Profile · Services |
| Broker | **Partner home** · **Listings** · Explore · **Visits** · **Deals** · Messages · **Plan & billing** · Profile |
| Staff | As today, plus the new admin tabs in §5.4 |

`lib/home.ts` sends brokers to `/partner` after sign-in, the same way owners go to `/places`.

---

## 3. Plans and prices: stored as data

All prices include GST and are stored in paise. Seed these in the migration; admins change them later from Admin → Pricing.

### 3.1 `products`: one-time purchases

| code | Price | Grants |
|---|---|---|
| `listing_30d` | ₹49 | Listing live for 30 days. The existing migration 025 rule moves here |
| `featured_7d` / `featured_30d` | ₹99 / ₹299 | `featured` entitlement on one listing |
| `verify_tenant` | ₹99 | Starts the identity check |
| `verify_owner` | ₹149 | Starts the identity and ownership check |
| `agreement_share` | ₹249 | One party's half of an agreement |
| `agreement_full` | ₹499 | Whole agreement paid by one party |
| `agreement_partner_pro` / `agreement_partner_biz` | ₹349 / ₹299 | Whole agreement, broker price |
| `police_help` | ₹149 | Police registration help without a Relok agreement |
| `tenant_priority_30d` | ₹299 | Priority entitlement for 30 days |
| `booking_fee` | ₹199 | Tenant fee on a token booking (Phase 3) |
| `spotlight_30d` | ₹999 | Sector spotlight slot |
| `photo_shoot` | ₹399 | Photographer booking (Phase 2) |

Stamp duty is never a product. It is a **pass-through line** on the order, calculated by `stamp_duty()` from a rate table that a lawyer confirms. Users pay it at cost.

### 3.2 `plans`: subscriptions

| code | Monthly | Yearly | Limits stored as data in `plans.limits` |
|---|---|---|---|
| `owner_free` | ₹0 | – | `{listings:1, featured_weeks:0}` |
| `owner_plus` | ₹499 | ₹4,999 | `{listings:5, featured_weeks:1, verified:true, agreement_share_paise:19900}` |
| `pg_basic` / `pg_pro` / `pg_plus` | ₹499 / ₹999 / ₹1,999 | 10× monthly | `{beds:…, success_fee_pct:6/4/3, featured_weeks:0/1/4}` |
| `partner_free` | ₹0 | – | `{listings:3, open_visits:10}` |
| `partner_pro` | ₹499 | ₹4,999 | `{listings:25, open_visits:30, featured_weeks:1, verified:true, agreement_paise:34900}` |
| `partner_business` | ₹1,499 | ₹14,999 | `{listings:100, open_visits:100, featured_weeks:4, seats:2, verified:true, agreement_paise:29900}` |

Rules for every plan:
- **Cancel any time.** The plan keeps working until the end of the paid period.
- **Failed renewal:** 3 days' grace, then the account drops to the free plan.
- **Downgrade:** the user picks which listings stay live. If they don't choose, the oldest extra listings are paused, never deleted.
- **Launch offers** are coupon rows, so they need no code: first 500 tenant verifications free, first 20 PGs on Pro free for 3 months.

---

## 4. Database changes (new migrations from 028)

Each migration comes with RLS, column grants, and a test file in `supabase/tests`. Regenerate types after each one (`npm run db:types`).

| Migration | Contents | Key security rules |
|---|---|---|
| **028_roles_and_flags** | Add `broker` to `user_role`. Update `set_account_type()` for the D5 rules. `private.app_settings 'features'` JSON for on/off switches (`visits`, `featured`, `agreements`, `brokers`, `tokens`). Helper `feature_on(name)` | Role change only through the function. Switches are readable through a function and writable by the service role only |
| **029_private_location** | New table `property_locations (property_id, address, latitude, longitude)`, moved out of `properties`. `properties` keeps `approx_lat`, `approx_lng` (a fixed random offset of up to about 400 m, set by a trigger). New `address_reveals (property_id, viewer_id, reason, at)`. Function `listing_address(property_id)` returns the address only to the owner, a confirmed representing broker, staff, or a viewer with a confirmed visit in the window, and logs every reveal | RLS denies select on `property_locations` for everyone. Access only through the function. Search and Explore queries read approximate columns only. **Closes the gap at `app/(app)/rooms/[id]/page.tsx:143`** |
| **030_chat_contact_filter** | `BEFORE INSERT` trigger on `messages`: replace phone numbers (including spelled-out digits and digits split by spaces), emails, `wa.me` links and "whatsapp me" with `[contact shared after booking]`, unless the conversation has `contact_unlocked_at` set. `contact_unlocked_at` is set by the booking and agreement functions only. A `masked` flag on the message lets the sender see why | Runs for direct API inserts too. Pattern list kept in one SQL function, with a unit test copy in TS for the warning shown before sending |
| **031_catalogue_orders** | Tables `products`, `plans`, `coupons`, `orders (id, user_id, kind, product_code, subject_id, amount_paise, gst_paise, passthrough_paise, status, provider, provider_order_id, created_at, paid_at)`, `payment_events (provider_event_id unique, payload_hash, received_at)`, `invoices (number sequence, order_id, gstin, pdf_path)` | Users can read their own orders. Inserts go only through `create_order()` (`SECURITY DEFINER`), **which reads the price from `products` and ignores any amount the client sends**. Status changes only through `mark_order_paid(order_id, provider_payment_id, amount)` (service role), which checks the amount and is idempotent |
| **032_entitlements** | `entitlements (id, user_id, subject_type, subject_id, kind, source_order_id, valid_from, valid_until, revoked_at)`; `subscriptions (user_id, plan_code, status, current_period_end, provider_sub_id)`. Functions `has_entitlement(kind, subject)` and `plan_limit(user, key)` | Written only by `mark_order_paid` and admin functions (two-step verification, audited in `admin_audit`). Triggers on `properties` enforce listing limits, and featured placement, from these tables, **never from client input**. Migration 025's listing-payment rules move onto entitlements, keeping the existing tests passing |
| **033_visits** | `visit_slots (owner_or_broker, property_id, starts_at, ends_at)`; `visits (property_id, tenant_id, slot_id, status requested/confirmed/done/cancelled/no_show, confirmed_at)`. Open-request limit per plan. A confirmed visit opens the address window from 3 hours before the slot until 24 hours after | Only the host confirms. A tenant cannot confirm their own visit. Limits enforced by trigger |
| **034_verification** | `verifications (user_id, kind identity/ownership/broker, status pending/approved/rejected/expired, provider, provider_ref, name_match, masked_id_last4, reviewed_by, decided_at)`; `verification_documents (verification_id, storage_path, doc_type, delete_after)` | **No Aadhaar numbers stored**, only the provider reference and the last 4 digits. Documents go in the private `documents` bucket. Read through short-lived signed URLs created server-side after an access check. Staff review is audited. A daily job deletes documents after `delete_after` (decision + 90 days) |
| **035_broker_representation** | `listing_representations (property_id, broker_id, owner_name, owner_phone, status pending/confirmed/revoked, otp_hash, confirmed_at)`; `properties.source` (`owner` / `broker` / `relok`) and `sourced_by`, frozen after insert. Duplicate check: same normalised address or same photo hash → the first listing wins and the second is flagged | A broker's listing cannot become active without a confirmed representation (trigger). OTP stored hashed, 10-minute expiry, 5 attempts. The owner can revoke from a link at any time |
| **036_agreements** | `agreements (id, property_id, tenant_id, owner_id, broker_id, status, terms jsonb, terms_hash, template_version, stamp_duty_paise, pdf_path, signed_pdf_path, signed_pdf_sha256, provider_doc_id, created_at)`; `agreement_parties (agreement_id, role owner/tenant/witness1/witness2, name, phone, accepted_hash, signed_at)`; `agreement_events` (append-only) | Readable only by the parties, the representing broker and staff. **Terms are locked once both sides accept the same `terms_hash`. Any edit clears both acceptances.** Status moves only through functions (§6.3). Signed PDFs are never overwritten |
| **037_police_help** | `police_registrations (agreement_id, status todo/submitted/acknowledged, ack_path, submitted_at)` | Owner and staff only |
| **038_credits_referrals** | `credit_ledger (user_id, delta_paise, reason, ref)`, append-only; `referrals (referrer, referee, status, rewarded_at)`. Credits can only be spent through `create_order()` | No updates or deletes. Balance = sum of the ledger. A reward is paid only after the referee's paid action |
| **039_leakage_signals** | Daily job writes `risk_signals (user_id, kind, score, details)`: many reveals, many visit requests, many listings viewed across sectors, the same message repeated, a listing paused soon after visits. Plus `rental_outcome_checks` | Staff only |
| **040_tokens_payouts** (Phase 3) | `bookings (token_paise, provider_transfer_ids, status held/released/refunded)`, `payouts (broker_id, amount, tds_paise, status)` | Only webhook functions change money states. Refund rules live in a function, not in UI code |

---

## 5. App changes

### 5.1 New and changed library code

| Path | Purpose |
|---|---|
| `lib/payments/provider.ts` | Interface `createOrder`, `createSubscription`, `verifyWebhook(rawBody, signature)`, `refund`. `lib/payments/razorpay.ts` implements it. Keys are server-only (`import 'server-only'`) |
| `lib/esign/provider.ts` | Interface `createStampedDocument(pdf, stamp)`, `inviteSigners`, `verifyWebhook`, `downloadSigned`. `lib/esign/leegality.ts` implements it |
| `lib/kyc/provider.ts` | Interface `startDigiLocker(userId)`, `fetchResult(ref)` |
| `lib/entitlements.ts` | Server helpers `can(viewer, 'feature.x')` and `limit(viewer, 'listings')`. These **mirror** the database rules so the UI can show and hide things, but the database is the real check |
| `lib/pricing.ts` | Display helpers: split GST out of a GST-inclusive price, apply percentage caps (6% of rent, min ₹300, max ₹1,000), format amounts. Unit tested |
| `lib/agreements/template.ts` | Versioned leave-and-licence template (lawyer-approved) and `renderAgreementPdf(terms)`, server-side |
| `lib/contact-filter.ts` | The same patterns as the SQL trigger, used to warn before sending |
| `lib/env.ts` | New required variables when their feature switch is on: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `LEEGALITY_API_KEY`, `LEEGALITY_WEBHOOK_SECRET`, `KYC_*`, `RELOK_GSTIN`, `SMS_*` |
| `lib/server/action.ts` | Add `access: 'broker'` and an optional `requires: 'feature-name'` option, which refuses when the switch is off or the viewer lacks the entitlement |
| `next.config.ts` | CSP: add the payment provider's script, frame and connect origins (for example `checkout.razorpay.com`, `api.razorpay.com`). Review `Permissions-Policy: payment=()`. E-sign and DigiLocker open on the provider's own page, so they need no CSP change |

### 5.2 New server actions (`actions/`)

| File | Actions | Access |
|---|---|---|
| `checkout.actions.ts` | `startCheckout(productCode, subjectId, coupon?)`, `startSubscription(planCode, yearly)`, `cancelSubscription`, `listMyOrders`, `getInvoice` | user |
| `visits.actions.ts` | `setSlots`, `requestVisit`, `confirmVisit`, `cancelVisit`, `markVisitDone`, `revealAddress` | user / host |
| `verification.actions.ts` | `startIdentityCheck`, `uploadOwnershipProof`, `getMyVerifications` | user |
| `partner.actions.ts` | `getPartnerHome`, `requestOwnerConsent(listingId, ownerPhone)`, `confirmOwnerConsent(token, otp)` (public, rate-limited, CAPTCHA), `revokeRepresentation`, `listPayouts` | broker / public for consent |
| `agreements.actions.ts` | `startAgreement`, `updateTerms`, `acceptTerms(hash)`, `addWitness`, `sendForSigning`, `getAgreement`, `downloadAgreement` (signed URL, 60 s) | parties |
| `police.actions.ts` | `getPoliceSheet`, `markSubmitted`, `uploadAcknowledgement` | owner |
| `credits.actions.ts` | `getMyCredits`, `getReferralLink` | user |
| `admin` additions | `reviewVerification`, `setPrice`, `grantEntitlement`, `refundOrder`, `listRiskSignals`, `resolveDuplicate`, `approvePayout` | admin (pricing, refunds, payouts) or staff (reviews), always with two-step verification and audited |

### 5.3 New routes (webhooks and jobs)

| Route | Notes |
|---|---|
| `POST /api/webhooks/payments` | Read the raw body, verify the HMAC with the webhook secret in constant time, store `provider_event_id` (replays are ignored), then call `mark_order_paid` through the service client. **Never trust the browser's "payment success" callback**; it only shows a "confirming…" screen |
| `POST /api/webhooks/esign` | Verify the signature. Update `agreement_parties.signed_at` and the agreement status. On "completed", download the signed PDF, store it with its SHA-256, and unlock contacts for the deal |
| `POST /api/webhooks/kyc` | Verify the signature, then update `verifications` |
| `GET /api/cron/daily` (extend the existing cron pattern) | Expire entitlements and subscriptions, delete documents past `delete_after`, write risk signals, send renewal and rent reminders |

Add all of these to the `proxy.ts` allow-list for `/api/webhooks/*`; webhooks already match that path.

### 5.4 Screens

**Shared (every role)**
- `/billing`: current plan, usage meters ("3 of 5 listings"), upgrade or cancel, orders and GST invoices, credits.
- `/visits`: upcoming and past visits. Hosts also set their time slots here.
- `/deals` and `/deals/[id]`, the deal room:
  - Terms form with a diff when the other side edits.
  - "Accept these terms" button.
  - Payment split.
  - Witness details.
  - Signing status for each person.
  - Download of the signed PDF.
  - Police registration checklist.
  - Move-in photos (Phase 3).
- `/verify`: start DigiLocker; owners and brokers also upload ownership or business proof here. Shows the status.

**Tenant**
- Explore cards show "Featured", "Verified owner" and "Relok Partner" badges, and approximate location only.
- The listing page replaces the address block with "Exact address shown after your visit is confirmed" and a **Book a visit** button.
- Chat shows a notice when contact details are hidden.
- Profile gets a "Get verified" card and a "Relok Priority" card.

**Owner**
- My places: per-listing **Boost** (featured), **Verify** and **Make agreement** buttons, plan usage, and owner consent requests from brokers ("Broker X wants to represent your flat: Approve / Decline").
- Plan & billing offers Owner Plus and, for PG, hostel and co-living listings, the PG plans.

**Broker (new `features/partner/`)**
- `/partner` (Partner home): new leads, visits today, deals in progress, this month's payouts, plan usage.
- `/partner/listings`: add a listing on behalf of an owner. The owner's phone gets an OTP or link, and the listing shows "Waiting for owner" until confirmed.
- `/partner/profile` and `/partners/[slug]`: branded page with badge, rating and listings. Signed-in members only, by the existing default-deny rule.
- `/partner/payouts`: payouts with TDS shown (Phase 3).

**Admin (`features/admin`)**: new tabs, each a panel like `PaymentsPanel.tsx`.

| Tab | What it does |
|---|---|
| Verifications | Review queue. Moderators can use it |
| Brokers | Brokers list and strikes |
| Orders & refunds | Admin only |
| Subscriptions | Admin only |
| Pricing | Edit `products`, `plans` and coupons. Admin only, audited |
| Agreements | Status only. Documents open only when a dispute is opened, and that access is logged |
| Risk signals | Accounts flagged by the leakage checks, plus duplicate listings |
| Payouts | Approve broker payouts (Phase 3) |

---

## 6. Verification, documents and e-sign

### 6.1 Identity (tenants, owners, brokers)
1. The user taps "Get verified" on `/verify` and pays ₹99 or ₹149 (or ₹0 with a coupon or plan).
2. `startIdentityCheck` creates a DigiLocker session with the KYC provider and redirects the user there.
3. The user approves sharing in DigiLocker. The provider sends the result to `/api/webhooks/kyc`.
4. Relok stores **only** the name, the result of matching it against the profile name, the year of birth and the last 4 digits. It never stores the Aadhaar number or the XML.
5. If the name matches, the check is approved automatically. Otherwise it goes to staff review.
6. The badge appears through `has_entitlement('verified_identity')`.

### 6.2 Ownership (owners) and business (brokers)
- **Owner:** uploads a property tax bill, electricity bill or index copy (PDF or image, 10 MB cap) to the `documents` bucket, at `/{user_id}/{uuid}`.
- **Broker:** uploads PAN, plus GST or RERA agent registration if they have one.
- Staff open each file through a 60-second signed URL. Every opening is logged, and staff approve or reject with a reason.
- Files are deleted 90 days after the decision. Only the decision is kept.

### 6.3 Agreement lifecycle

```
draft ──both accept same terms_hash──▶ terms_locked ──all payments done──▶ ready
ready ──Relok renders PDF, provider adds e-stamp──▶ stamped ──signers invited──▶ signing
signing ──each Aadhaar OTP sign (webhook)──▶ signing … ──last signature──▶ signed
any state before "signed" ──▶ cancelled (refund rules apply after "stamped")
signed ──month 10──▶ renewal reminder ──▶ new agreement linked to the old one
```

**What happens at each step**
- **Draft.** Either party starts the agreement from a chat, a visit or the listing. Terms are filled in from the listing (rent, deposit) and both profiles. Both parties can edit; each edit bumps `terms_hash`, and both must accept the same hash.
- **Payment.** Each party pays their share through `create_order('agreement_share', agreement_id)`, or one party pays `agreement_full`, or a broker pays their plan price. The stamp duty pass-through is added to the order. The agreement moves on only when every required order is `paid` (checked in SQL).
- **PDF.** Rendered server-side from the versioned template with both parties' names. A Gujarati summary page is added.
- **Stamping and invitations.** `lib/esign` calls the provider: attach the Gujarat e-stamp for the duty paid, then invite 4 signers (owner, tenant, 2 witnesses) with Aadhaar OTP signing.
- **Signed.** The webhook stores the signed PDF and its SHA-256, marks the agreement signed, unlocks contacts in the chat (D7), credits the tenant ₹100, creates a police registration task, and schedules the renewal reminder.

**Rules**
- **Access.** Only the parties, the representing broker and staff (only with an open dispute) can download, through 60-second signed URLs. Every download is logged in `agreement_events`.
- **Cancellations.** Cancel freely before stamping. After stamping, the stamp duty is spent and cannot be refunded; the rules are shown before paying.
- **Leases over 11 months** must be registered at a sub-registrar, so they are **not offered online**. The app shows "Needs registration: we'll prepare the papers" and starts a manual staff task.

### 6.4 Police registration help
There is no Gujarat Police API, so Relok cannot submit for the owner.
1. Relok fills a sheet and a copy-ready page from the agreement data.
2. A step-by-step guide links to the Gujarat Police Citizen Portal.
3. The owner submits on the portal and uploads the acknowledgement.
4. Reminders are sent until the status is `acknowledged`.

### 6.5 Owner consent OTP for broker listings
- The owner may not have a Relok account, so the OTP is sent through an SMS or WhatsApp provider. **Indian SMS needs TRAI DLT registration of the sender ID and templates**, which takes about 1–2 weeks. Start it early, or use a WhatsApp Business API template with a link.
- The consent page `/consent/[token]` is public:
  - CAPTCHA protected.
  - Rate-limited per IP and per token.
  - Gives the same response whether or not the token exists.
  - Shows the listing summary and the broker's name.
- The owner can approve or decline. They can revoke later from a link included in every reminder.

---

## 7. Security checklist for this work

| Threat | Protection |
|---|---|
| A user grants themselves a feature (for example `featured = true`) | Entitlement and featured columns are not writable by `authenticated`. Only `mark_order_paid` and audited admin functions write them. Tests try direct PATCH and INSERT |
| Tampered price (client sends ₹1) | `create_order()` reads the price from `products`. The webhook checks the paid amount equals the order amount |
| Fake or replayed payment webhook | HMAC verified in constant time on the raw body. `payment_events.provider_event_id` is unique. Order status changes are idempotent |
| "Payment success" faked in the browser | Ignored. Only the webhook marks an order paid. The success screen polls the order status |
| Address scraping | Address only through `listing_address()` with a confirmed visit. Reveals are logged and limited per day. Approximate coordinates are offset by a fixed random amount, not a new one each time, so averaging many requests doesn't reveal the real point. `getMarketplaceData` never selects the private table |
| Contacts swapped in chat | Database trigger (D7). Pattern tests cover spaces, dots, words for digits and +91 forms |
| Broker posing as a tenant | D5 role lock. One verified phone per account (already enforced). Risk signals. Visit-request limits |
| Broker lists a property without the owner's consent | The listing can't go active without a confirmed representation. The owner can revoke. Duplicate detection |
| Leaked documents | Private bucket, no public URLs, 60-second signed URLs, access log, deletion after 90 days, no Aadhaar numbers |
| A party denies signing | The e-sign provider's audit trail plus the stored SHA-256 of the signed PDF and `agreement_events` |
| Staff abuse | Pricing, refunds, payouts and entitlement grants are admin-only with two-step verification and written to `admin_audit`. Moderators get review queues only |
| Leaked secrets | Provider keys server-only, never `NEXT_PUBLIC_`. `lib/env.ts` refuses to start if they are missing while their feature is on |
| Abuse of the public consent page | CAPTCHA, rate limits, hashed OTP, 5 attempts, 10-minute expiry |
| Privacy law (DPDP Act 2023) | Consent text before each verification and agreement. Account export includes orders, agreements and verifications. Account deletion keeps only what the law requires (invoices; agreements while they are in force) and says so |

---

## 8. Tests

- **Database (`supabase/tests`)**: one new suite per migration. Each must prove:
  - A tenant cannot read `property_locations` or call `listing_address()` without a confirmed visit.
  - Nobody can insert into `orders`, `entitlements`, `credit_ledger` or `payment_events` directly.
  - `mark_order_paid` refuses the wrong amount and is idempotent.
  - A broker listing stays inactive without consent.
  - Agreement status cannot be jumped (for example from draft to signed).
  - The other party's documents cannot be read.
  - The contact filter masks numbers on direct inserts.
  - Plan limits hold when listings are added directly through the API.
- **Unit (`tests/`)**: `lib/pricing.ts` (GST split, caps, coupons), `lib/contact-filter.ts`, webhook signature verification with fixtures, the agreement template.
- **Browser (`e2e/`)**: one run per role.
  - Tenant: book a visit → address revealed → agreement.
  - Owner: boost a listing → Owner Plus → approve a broker.
  - Broker: sign up → identity check → listing waiting for consent → deal.
  - Admin: review verification → refund.
  - Run against the **sandbox** modes of the payment and e-sign providers.

---

## 9. Order of work and rough effort

Estimates are for one developer working with Claude, and include tests.

| Step | Contents | Effort | Feature switch |
|---|---|---|---|
| 1 | 028 roles and switches, `defineAction` additions, nav for brokers | 3–4 days | – |
| 2 | **029 private location** and **030 chat filter**, plus UI changes | 4–5 days | on at launch |
| 3 | 031–032 catalogue, orders, entitlements, Razorpay checkout and webhook, GST invoices, `/billing`. Move ₹49 listings onto entitlements | 8–10 days | `billing` |
| 4 | Featured listings (search ordering, badge, Boost button) | 2–3 days | `featured` |
| 5 | 033 visits | 4–5 days | `visits` |
| 6 | 036–037 agreements with Leegality sandbox, deal room, police help | 10–12 days | `agreements` |
| 7 | 034 verification (DigiLocker and document review) | 5–6 days | `verification` |
| 8 | 035 brokers: onboarding, consent OTP, partner home, plans | 8–10 days | `brokers` |
| 9 | Subscriptions (Owner Plus, PG plans, Partner plans, Priority), coupons | 5–6 days | `subscriptions` |
| 10 | 038–039 credits, referrals, risk signals, admin tabs | 5–6 days | – |
| 11 | 040 tokens and payouts (Phase 3) | 15–20 days | `tokens` |

Steps 1–6 are about 6–7 weeks and cover all early revenue. Each step ships behind its switch, so it can be merged and tested on staging before users see it.

---

## 10. Things to start now that are not code (they take time)

| Item | Lead time | Needed for |
|---|---|---|
| Company registration and GST number | 1–3 weeks | Payment gateway account, invoices |
| Payment gateway account (Razorpay or Cashfree), including the Route or split-payment approval | 1–2 weeks after company documents | Step 3, step 11 |
| E-sign and e-stamp provider contract (compare Leegality, Digio and SignDesk prices at your volume) | 1–2 weeks | Step 6 |
| KYC / DigiLocker provider | 1–2 weeks | Step 7 |
| TRAI DLT registration for SMS (sender ID and templates), or WhatsApp Business API templates | 1–2 weeks | Step 8 |
| Lawyer review: agreement template, stamp duty table, terms, refund policy, partner agreement, privacy notice | 2–4 weeks | Steps 3, 6, 8 |
| CA review: GST on each product, TDS on broker payouts (section 194H) | 1 week | Steps 3, 11 |
