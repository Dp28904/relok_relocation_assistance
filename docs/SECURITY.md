# Relok Security

How sign-in, sign-up, site access and every API endpoint are protected; what was found missing and fixed in the 2 December 2026 review; and the Supabase settings that **must** be turned on before launch.

Code and database rules are verified by `supabase/tests/run.sh` (286 checks) and by the unit tests (`npm test`, 169 tests); both run in CI. `npm run e2e` repeats the most important attacks against a running server through the public API (`e2e/suites/06-security.mjs`). The Supabase dashboard settings in §5 cannot be checked from the repo. Until they are on, part of this protection is missing.

---

## 1. The threat model in one paragraph

The Supabase **anon key is public**: it ships in the browser bundle. Anyone can use it to call Supabase Auth (sign up, sign in, reset password) and the database API (PostgREST) directly, skipping this app's server actions entirely. So every important rule exists in two places:

1. **In the app**: validation, rate limits and friendly errors in `defineAction`.
2. **In Supabase itself**: Auth settings, Row Level Security, column permissions, CHECK constraints and triggers. These hold even when the app is bypassed.

---

## 2. Layers

| Layer | Where | What it does |
|---|---|---|
| Security headers | `next.config.ts` | CSP (scripts only from this site and Turnstile; data only to this site and our Supabase), HSTS (2 years), no framing (`frame-ancestors 'none'`, `X-Frame-Options: DENY`), `nosniff`, strict referrer, camera/mic/payment disabled. |
| Session cookies | `lib/supabase/cookie-options.ts` | `Secure` in production, `SameSite=Lax`, 30-day lifetime (library default was 400 days). |
| Route guard | `proxy.ts` → `lib/supabase/middleware.ts` | Default deny: every page except an explicit allow-list (`/`, auth pages, `/terms`, `/privacy`, `/contact`, `/safety`, `/offline`, `/auth/*`, `/api/health`, `/api/webhooks/*`) needs a session. No listing or profile is public. Signed-out visitors are sent to `/login?next=…`; `next` is accepted only as a same-site path. Suspended accounts are signed out. `/admin` is refused early for non-admins. Refreshed session cookies are kept on redirects (they used to be dropped, causing random sign-outs). |
| CSRF | Next.js server actions | Actions only run for same-origin `Origin` headers. Cookies are `SameSite=Lax`. OAuth uses PKCE, binding the returned code to the browser that started the login. |
| Request size | `next.config.ts` | Server-action bodies capped at 200 KB (default 1 MB). Files go straight to Storage. |
| Action guard | `lib/server/action.ts` (`defineAction`) | Zod validation first. Then access level (`public`, `user` by default, or `admin`); suspended accounts are refused; then rate limits; then the handler. Errors are mapped to safe messages and DB internals are logged server-side only. |
| Rate limits | `lib/security/rate-limit.ts` + `private.rate_limits` (migration 014) | Postgres-backed, so they hold across all server instances. Only the service role can touch the counters. Emails are SHA-256 hashed in keys. |
| Token claims | Custom Access Token Hook (migration 014) | Adds `user_role` and `user_active` from `public.users` to the JWT, so admin and suspension checks need no query. Never read from `user_metadata`, which users can edit. |
| Row Level Security | migrations 006, 011, 013, 014 | Which rows each user can read or write. |
| Column privileges | migration 014 | Which columns each user can read or write (e.g. phone numbers are private; message text can't be edited; owners can't transfer a listing). |
| Data limits | CHECK constraints (013, 014) | Field lengths, URL formats and number ranges are enforced by the database, not only by Zod. |
| Abuse limits | Triggers (014) | Messages 30/min, reports 20/day, new chats 30/hour, listings 10/day per user. These hold for direct API calls too. |
| Storage | migrations 007, 021 + `lib/storage/upload.ts` | Users write only to their own folder (or their listing's folder). MIME types and sizes are enforced by the bucket; file names are random. Only signed-in members can list or read through the API (an anonymous caller gets an empty list). Files are served by direct URL, which holds a listing UUID plus a random name and cannot be guessed. |
| Dependencies | `package.json` | `npm audit`: 0 vulnerabilities. Next.js upgraded 16.2.11 → 16.4.6 (fixes a critical advisory and several remote-code-execution advisories); Zod 3 → 4.6 (memory-exhaustion DoS). |

---

## 3. Sign-up, sign-in and account access

### What was wrong, and what it is now

| Area | Before | Now |
|---|---|---|
| Brute force / credential stuffing | No limits in the app. Supabase limits saw only the **server's** IP, so all users shared one budget. | 20 sign-in attempts / 5 min per client IP. **5 failed attempts / 15 min per account → locked** for the rest of the window; a successful sign-in clears it. Optional CAPTCHA. |
| Email bombing | Unlimited sign-up and reset emails to any address. | Sign-up: 5/hour per IP, 3/hour per email. Reset: 5/hour per IP, 3/hour per email. |
| Account enumeration | Sign-up returned "User already registered" (when confirmation was off), and the success message differed. | The same response and the same message whether or not the email exists. Sign-in says "Incorrect email or password" for both cases. Password reset always gives the same answer. |
| Password policy | 8+ characters only. | 8–72 characters (bcrypt silently ignores anything past 72 bytes), at least one letter and one number, must not contain the email name. Same rule in the browser and on the server. Set the same minimum in Supabase (§5). |
| Email handling | `A@B.com ` and `a@b.com` could become two accounts. | Trimmed, lower-cased, ≤ 254 characters. |
| Name field | Any characters. | Control characters and `<` `>` rejected. The DB caps length at 100; the signup trigger truncates oversized metadata, so a hostile 10 KB name can't break signup. |
| Password change | Anyone holding a session could set a new password. | From a reset link (recovery session ≤ 15 min): allowed. Otherwise the **current password is required**. Afterwards **all other devices are signed out**. 5 changes/hour per user. |
| Sign-out | Signed the user out on every device. | This device only. |
| Suspended accounts | `users.is_active = false` did nothing. | Refused by every action, signed out by middleware, shown "This account is suspended…". |
| Admin access | One DB query per check; `/admin` page only. | The role comes from the verified JWT claim (no query) when the hook is on, with a DB fallback. Checked in middleware, on the page, and in every admin action. |
| Redirects | Open-redirect risk via `next` and `x-forwarded-host`. | `next` must be a same-site path; the redirect host comes from `NEXT_PUBLIC_SITE_URL`. |
| Session lifetime | Cookies lived 400 days. | 30 days. Pair with Supabase time-boxed sessions (§5). |
| Service-role key | Could be imported into client code by mistake. | `import 'server-only'` makes that a build error. |

### Sign-in flow
```
Browser ──(email, password, captcha?)──▶ signInWithEmail (server action, same-origin only)
  1. Zod: normalise email, cap sizes                                     → 400 if invalid
  2. IP limit: 20 / 5 min                                                → 429
  3. Account lock check (peek): ≥ 5 failures in 15 min?                  → 429 "Too many failed…"
  4. Supabase Auth signInWithPassword (+ captcha token; Supabase limits) → generic error on failure,
                                                                           failure counter +1
  5. Success → clear failure counter, read onboarded_at, set Secure/Lax cookies
```

---

## 4. Every endpoint

"Rate limit" lists app-side limits (A) and database-side limits (DB). All inputs are Zod-validated. "Guard" is the database protection that holds even if the app is bypassed.

| Endpoint | Access | Rate limit | Guard if the app is bypassed |
|---|---|---|---|
| `signUpWithEmail` | public | A: 5/h IP, 3/h email | Supabase Auth limits + CAPTCHA + password policy (§5); signup trigger truncates metadata |
| `signInWithEmail` | public | A: 20/5 min IP; 5 failures/15 min per account | Supabase Auth limits + CAPTCHA |
| `signInWithProvider` | public | A: 30/5 min IP | PKCE; provider checked against a fixed list; redirect URL allowlist in Supabase |
| `signOut` | public | — | — |
| `requestPasswordReset` | public | A: 5/h IP, 3/h email | Supabase email limits + CAPTCHA |
| `updatePassword` | user | A: 5/h user; current password unless recovery | Supabase "secure password change" (§5) |
| `GET /auth/callback` | public | — | One-time PKCE code; `next` validated |
| `getProfileOverview` | user | A: 60/min per member (alongside) | RLS + column grants (phone hidden); only the caller's own rows |
| `saveProfileBundle` | user | — | RLS own row; column grants; CHECK lengths/URL formats |
| `searchRoommates`, `getMarketplaceData` | user | A: 60/min per member each (alongside; paged, max 50) | Anonymous reads denied; RLS shows paused/deleted/hidden listings to owners only |
| `createProperty` | user | DB: 10 listings/day | RLS owner = caller; CHECK limits |
| `updateProperty` (incl. pause/resume), `deleteProperty` | user | — | RLS owner; column grants (no owner/created_at changes) |
| `addPropertyImages`, `reorderPropertyImages`, `deletePropertyImage` | user | 100 photos per call, no per-listing cap; 10 listings/day bounds abuse | Owner check in SQL; URL must be in this listing's bucket folder |
| `setListingSaved` | user | — (idempotent) | RLS own rows |
| `startConversation` | user | DB: 30 new chats/hour | Blocks, inactive users and self-messaging refused in SQL; direct inserts denied |
| Send message (browser → DB) | user | DB: 30/min | RLS participant + not blocked; 1–2000 characters; text can't be edited later |
| Mark read (browser → DB) | user | — | Only `read_at` is writable |
| `reportContent` | user | DB: 20/day; 1 open report per target | Can't pre-set status or moderator fields |
| `blockUser` / `unblockUser` | user | — | RLS own rows; no self-block |
| `getAdminDashboard`, `listUsers`, `listListings`, `listReports`, `updateReportStatus`, `setUserSuspended`, `setListingHidden` | admin | — | Role re-checked on the server; the SQL functions `admin_dashboard`, `admin_list_users` and `admin_list_listings` refuse non-admins themselves (tested), and are not callable by anonymous visitors. Admins cannot suspend themselves or other admins. Every change is written to the append-only `admin_audit` log. Search text is matched literally (no `%` or `_` wildcards). |
| `setNotificationSettings` | user | — | RLS own row |
| `setAccountType` | user | — | Only `tenant` / `owner`; goes through `set_account_type`. Editing the role directly, or switching an admin, is refused (tested). |
| `getMyPlaces`, `saveResident`, `setResidentStatus` | user (owner of the place) | A: 60/min on the read | The register is readable and writable only by the owner of the place (RLS). Owners cannot link another member, create pending requests, or force someone onto the public listing (column grants, tested). |
| `requestResidency`, `updateMyResidency` | user | ≤ 5 pending requests | A member can only link and unlink themselves. Public "who lives here" shows only confirmed members who chose to be shown: first name and job. Phone, rent, deposit and notes never leave the owner's view (tested). |
| `exportMyData` | user | A: 5/h per user | Reads only the caller's own rows |
| `deleteMyAccount` | user | A: 3/h per user | Must type `DELETE`; admins refused; deletes the auth user, everything cascades |
| `POST /api/webhooks/message` | shared secret | A: 1 email per 15 min per recipient and conversation | `x-webhook-secret` compared in constant time; wrong secret → 401; unreachable table `private.app_settings` |
| `GET /api/health` | public | — | Returns status only, no data or versions |

Rate limits run in one of two modes (`rateLimitMode` in `defineAction`):
- **before** (default, anything that writes): the hit is counted first and the request refused before the handler runs. Costs one round trip.
- **alongside** (read-only endpoints): the hit is counted in parallel with the queries and the result is thrown away if the limit is exceeded. Costs no latency. This is what protects the member lists and listing feeds from scraping by a signed-in account.

Writes without an app-side limit (profile save, listing edit, saving a room, block) only touch the caller's own rows. The writes that can hurt other people or cost money are limited by database triggers (messages 30/min, reports 20/day, new chats 30/h, listings 10/day), which also hold for direct API calls. For bulk scraping from many accounts, add edge rate rules (Vercel Firewall / Cloudflare, §8).

---

## 5. Supabase settings that MUST be on before launch

These can't be set from code. Without them, the direct-API path (§1) is weaker than the app path.

**Authentication → Sign In / Providers**
- [ ] **Confirm email: ON.** Otherwise anyone can register any address and is signed in at once.
- [ ] **Secure email change: ON** (confirm on both old and new address).
- [ ] **Secure password change: ON** (requires a recent login to change the password).
- [ ] **Minimum password length: 8**, **required characters: letters + digits** (matches the app).
- [ ] **Leaked password protection: ON** (Pro plan; rejects passwords found in breaches via HaveIBeenPwned).

**Authentication → Attack Protection**
- [ ] **CAPTCHA: ON (Cloudflare Turnstile)**, then set `NEXT_PUBLIC_TURNSTILE_SITE_KEY`. Turn both on together: CAPTCHA on in Supabase without the key in the app blocks every sign-in.
- [ ] **Rate limits**: review the defaults (emails per hour, sign-ins/sign-ups, token refreshes, OTPs). Set up custom SMTP: the built-in sender is limited to a few emails per hour.

**Authentication → Sessions**
- [ ] **Refresh token rotation + reuse detection: ON** (on by default; leave it).
- [ ] **Access token (JWT) expiry: 3600 s or less.**
- [ ] **Time-box sessions / inactivity timeout** (Pro): e.g. 30 days / 7 days.

**Authentication → JWT Keys**
- [ ] **Asymmetric signing keys (ES256/RS256).** Needed for local JWT verification (`getClaims`); also lets you rotate keys without signing everyone out.

**Authentication → Hooks**
- [ ] **Custom Access Token hook → `public.custom_access_token_hook`.** Puts `user_role` / `user_active` in tokens. Without it, the app falls back to a DB query for admin checks, and suspensions only take effect through the DB policies.

**Authentication → URL Configuration**
- [ ] **Site URL** = production URL. **Redirect URLs**: only `https://<your-domain>/**` (and `http://localhost:3000/**` in the dev project). No wildcard domains.

**Database**
- [ ] Apply **every** migration in `supabase/migrations`, in order (001 → 048 at the time of writing; always the full folder).
- [ ] **Realtime** enabled for the project (migration 020 adds `messages` to the publication).
- [ ] After deploying, set the webhook (see DEPLOYMENT.md §4): `insert into private.app_settings …`.
- [ ] **Network restrictions**: restrict direct Postgres connections to your IPs (the app uses the HTTP API, not direct connections).
- [ ] **Point-in-time recovery / daily backups** (Pro).

**API keys**
- [ ] `SUPABASE_SERVICE_ROLE_KEY` only in server environment variables, never prefixed `NEXT_PUBLIC_`. Rotate it if it was ever committed or shared.

---

## 6. Environment variables

| Variable | Public? | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Supabase project (the anon key is designed to be public; RLS protects data) |
| `NEXT_PUBLIC_SITE_URL` | yes | Canonical URL for auth redirects |
| `SUPABASE_SERVICE_ROLE_KEY` | **no** | Server-side rate limiter. If missing, the limiter **fails open** and logs an error. |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | yes | Turns on the CAPTCHA widget (see §5) |
| `TRUSTED_PROXY_HOPS` | no | Proxies in front of the app (default 1); used to read the real client IP |
| `WEBHOOK_SECRET` | **no** | Shared secret between the database trigger and `/api/webhooks/message` |
| `RESEND_API_KEY`, `EMAIL_FROM` | **no** | Sends message emails; without the key nothing is sent |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN` | dsn is public | Error reporting. Configured to send no user data, cookies, headers or request bodies. |

In production the app refuses to start (`lib/env.ts`, run from `instrumentation.ts`) when a required variable is missing, the site URL is not `https://`, or the service-role key is absent. A bad deploy fails loudly instead of running half-secured.

**Design choice to know:** if the rate-limit database call fails, requests are **allowed** and an error is logged. Locking every user out during a database hiccup was judged worse than a few minutes without app-side limits, since Supabase's own limits and CAPTCHA still apply. Change `limiterUnavailable` in `lib/security/rate-limit.ts` to throw if you prefer to fail closed.

---

## 7. Done since the first review

- Admin suspend endpoint (also bans the Auth user so refresh tokens stop working).
- Admin audit log (`admin_audit`): who suspended, restored or hid what, and why. Append-only; admins can read it, nobody can edit it.
- Account export and deletion (DPDP Act rights of access and erasure).
- CI running audit, types, lint, unit and database tests.
- Env validation, health endpoint, Sentry with no personal data.
- Terms, Privacy and consent at sign-up (18+). **These are drafts and need a lawyer's review.**
- **Two-step verification for every admin and moderator** (TOTP). Enforced by the page, by `defineAction`, and by the database (`is_admin()` / `is_staff()` need an `aal2` session), because the anon key is public and a stolen admin password could otherwise call the admin SQL functions directly. Tested with a real authenticator code and with a simulated stolen-password client (§9).
- **Moderator role** with narrower rights than an admin and no direct table access: their actions run through the service client after the guard has verified staff status and two-step verification.
- **Suspended members cannot chat or send feedback** even with an unexpired token (the message policy now checks `is_user_active`).
- **Appeals** for suspended people, public but non-enumerating: the same answer whether or not the email exists, rate-limited per IP and per email, one open appeal per person.
- **CSV exports** (admins only, logged, capped, no phone numbers or dates of birth) with spreadsheet-formula neutralising.
- Report outcomes and listing reminders are emails that never include internal notes or the name of the reported person.
- The daily job endpoint is protected by a constant-time secret check and its SQL function is callable only with the service key.
- **Paid listings are enforced in the database, not the app.** The browser talks to Postgres directly, so an owner could insert a row, PATCH `status` back to `active`, call `restore_property` or `set_listing_lifecycle('renew')`. Triggers on `properties` (migration 025) set the server-owned columns on every insert whatever the client sent, refuse to make a billable listing live without an approved payment or time already paid for, freeze who posted a listing, and stop pause-then-resume from restarting the clock. Payments can only be written by `SECURITY DEFINER` functions; approval is admin-only (not moderators), needs two-step verification, locks the row so two admins cannot both count it, and is checked against the bank by UTR and exact amount. The owner's UTR is user-typed, so **it is never trusted on its own**: the admin matches it in the bank, and the same UTR cannot pay for two listings. Direct-API attacks are tested in `payments_test.sql` and, with a real owner login, in the browser run.

## 8. Still recommended (not implemented)

| Item | Why |
|---|---|
| **Recovery codes for admin two-step verification** | Today a lost phone means another admin (or the SQL editor) clears the factor. Supabase has no built-in recovery codes; a second enrolled factor per admin is the practical fix. |
| **Automatic payment confirmation** | Payments are matched by a person (or a bank-statement import). A gateway or a bank API would confirm them without anyone looking. `lib/billing.ts` keeps the swap contained. |
| **Edge firewall** (Vercel Firewall or Cloudflare) | Bot management, per-IP rate rules on page loads and search endpoints, DDoS absorption. |
| **Audit log for sign-in events** | Admin actions are now logged. Password changes and sign-ins are only in Supabase's Auth logs. |
| **Exact listing locations** | Done in migration 029: members cannot read `address`, `latitude` or `longitude` (column privileges). `approx_lat`/`approx_lng` sit 150–400 m away. `listing_location()` returns the exact address to the owner and staff only, and logs staff reads in `address_reveals`. Phase 3 adds the visit window. |
| **Nonce-based CSP** | Removes `'unsafe-inline'` for scripts; costs static rendering for every page. |
| **Penetration test** | Before public launch, by someone who didn't write the code. |

---

## 9. Verifying

```bash
npm audit --omit=dev              # 0 vulnerabilities at the time of writing
npm run check                     # types, lint, unit tests
npm run test:db                   # needs a local PostgreSQL; prints PASS/FAIL per check
npm run build
npm run smoke -- https://your-domain   # after every deploy
```

The security test tries attacks directly against the database as an anonymous visitor, a normal user and a listing owner: reading profiles, listings, users and messages anonymously; reading phone numbers; hijacking profiles; creating admin rows; editing someone else's message; creating conversations directly; filing pre-resolved reports; calling the rate limiter or token hook to lock out or forge users; transferring or backdating listings; tracking-pixel photo URLs; oversized fields and `javascript:` URLs; message and listing floods. It also checks the lockout counter, the token hook and hostile signup metadata. `launch_test.sql` adds: a password-only admin refused by every admin function, the report queue and the API; the same admin accepted at `aal2`; a moderator who can work reports but not see analytics or the audit log, and who cannot promote anyone; a member who cannot make themselves a moderator; the listing owner-only lifecycle and the daily job being callable only with the service key; appeals and feedback privacy and limits; a suspended member unable to chat; and a deleted listing releasing the people who lived there.

**Browser-level checks run against a real Supabase project** (scripts are kept outside the repository): the full two-step flow with a code computed the way an authenticator app does, a wrong code refused, a fresh sign-in asking for the code again, and a client holding only the stolen password refused by `admin_dashboard()`, `admin_list_users()`, the reports table and the audit log through the public API.

**Not verified here:** behaviour against a live Supabase project (Auth error codes, CAPTCHA, hook wiring, `amr` values for recovery sessions) and the headers in a deployed environment. After deploying to staging, check the headers with https://securityheaders.com and walk through sign-up, wrong-password lockout, reset and change-password once.
