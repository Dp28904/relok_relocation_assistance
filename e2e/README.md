# End-to-end regression suite

Drives the real app in Chrome (puppeteer-core) and checks the result in the database, for every role:
signed-out visitor, tenant, owner, admin, moderator. It also attacks the public API directly and holds
performance budgets.

| Suite | What it covers |
|---|---|
| `01-public` | Landing and legal pages, default-deny redirects, 404s, robots/sitemap/health, secured webhook and cron, security headers, sign-in (same message for unknown email and wrong password, suspended account, open redirect), sign-up and reset-password validation, FAQ, appeal form |
| `02-tenant` | Explore (area picker with 30 sectors, "coming soon" city, filters, roommates tab), room page, save/unsave, messaging (empty, whitespace, 2000-character limit, no duplicate threads), reports, block/unblock, matches, profile edit and validation, posting a "flatmate wanted" listing, edit/pause/resume/delete, notifications, account-deletion guard, password change, sign-out |
| `03-owner` | Owner sign-up path, My places, resident register (add/move out/delete), confirming an "I live here" request, privacy of resident data, resident consent, account type switch, owner posting, rented/available again, edit and photos, the 30-day freshness job |
| `04-admin` | Overview numbers against the database, members (search, suspend with reason, live session ended, restore), listings (hide/show), report lifecycle (review, resolve with note, reopen, dismiss, filters, duplicate guard), appeals, feedback, CSV export, audit log, moderator role; then the moderator's narrower powers |
| `05-billing` | Paid listings end to end: free first listing, ₹49 for the next, UPI link and QR, UTR entry, admin approval, bank-statement import, the 30 days ending, and every way of dodging the fee through the API |
| `06-security` | Anonymous and signed-in attacks on the public API: private tables, admin and internal functions, role escalation, editing others' data, photos, messages, payments; login throttling |
| `07-edge-cases` | Odd URLs, Gujarati/emoji/HTML input, rent limits, title length, double-click publish, drafts, non-image upload, two tabs editing, chat limits, more than 30 rooms ("Show more" and search beyond page one), expired session, account deletion, mobile layout, deleted listings |
| `08-staff-mfa` | Two-step verification for staff (only with `MFA=1`, see below) |
| `10-phone-and-profile` | Mandatory mobile verification (gate on every page, invalid and taken numbers, wrong and right codes, privacy of the number, changing it), the profile completion bar, the new optional answers on the profile and person pages, cards that never invent habits, the new match factors |
| `09-performance` | Pages arrive with their data (no second request), HTML time budget, no background rendering of listing pages, one request per filter change, debounced search, one request for the admin overview |

## Running it

The suite uses the demo accounts and data from `scripts/seed-demo.sh`, so point it at a **development or staging**
project, never production.

```bash
# 1. Reset the demo data (needs DATABASE_URL and the keys in .env.local)
DATABASE_URL='postgresql://…' ./scripts/seed-demo.sh

# 2. Build and start the app with staff MFA off and a known cron secret
npm run build
REQUIRE_STAFF_MFA=off CRON_SECRET=test-cron-secret-123 PHONE_TEST_MODE=on npm start

# 3. In another terminal
DATABASE_URL='postgresql://…' npm run e2e            # every suite
ONLY=tenant npm run e2e                               # suites whose name matches
BASE=https://staging.example.com npm run e2e          # another server
```

- `DATABASE_URL` lets the suite reset the abuse limiter between suites and switch billing on and off. Without it,
  most suites still run; `05-billing` needs it.
- `SERVER_LOG=/path/to/server.log` (the file `npm start` writes to) also checks that emails would have been sent.
- `CHROME_PATH` if Chrome is not in the usual place.

Staff two-step verification needs a server that enforces it:

```bash
PORT=3100 npm start                                    # MFA on (the production default)
MFA=1 BASE=http://localhost:3100 ONLY=MFA npm run e2e
```

It enrols an authenticator for the demo admin, then removes it again.

## Results

Each test prints PASS or FAIL with the reason. A screenshot of every failed test, and `report.json`, are written to
`e2e/out/` (ignored by git). Console errors, uncaught page errors and 5xx responses seen during a run are listed as
warnings even when the assertions passed.

Tests clean up after themselves: everything they create has a title starting with `E2E`, and those rows are removed
at the start and end of the suites that make them.
