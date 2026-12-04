# Relok API Reference

Every backend entry point: what it accepts, who may call it, how many database round trips it costs, and which edge cases it handles. Also covers the shared code every endpoint is built on.

Audited and rewritten 2 December 2026. The database paths were verified by applying migrations 001–013 to a fresh PostgreSQL 16 database and running 33 behaviour checks as real users (see §6).

---

## 1. How an endpoint works

All endpoints except the auth callback are **Next.js server actions**: async functions in `actions/*.ts` that the browser calls like a normal function. Each one is built with `defineAction` from `lib/server/action.ts`:

```ts
export const deleteProperty = defineAction(
  { name: 'deleteProperty', input: z.object({ id: Id }) },     // access defaults to 'user'
  async ({ id }, { db, user }) => {
    await new PropertiesRepository(db).softDelete(id, user.id)
    return null
  }
)
```

`defineAction` does, in order:
1. **Validates the input** with Zod before any network call. Bad input never reaches the database.
2. **Creates one Supabase client** for the whole request and passes it to every repository. Before, each repository method created its own.
3. **Checks access**: `public`, `user` (JWT verified locally with `getClaims`, no network call) or `admin` (plus one `users.role` read).
4. **Runs the handler.**
5. **Maps every error** to `{ success: false, error, code }` with a message safe to show users. Database internals are logged on the server, never sent to the browser.

Every action returns:

```ts
type ActionResult<T> =
  | { success: true; data: T }
  | { success: false; error: string; code?: 'VALIDATION' | 'UNAUTHORIZED' | 'FORBIDDEN'
                                            | 'NOT_FOUND' | 'CONFLICT' | 'RATE_LIMITED' | 'INTERNAL' }
```

| Raised by | `code` | Message shown |
|---|---|---|
| Zod | VALIDATION | `field.path: reason`, e.g. `monthly_rent: Number must be greater than 0` |
| No / expired session | UNAUTHORIZED | Please sign in to continue. |
| Not admin, RLS denial (42501) | FORBIDDEN | You don't have permission to do that. |
| No row (PGRST116), FK miss (23503) | NOT_FOUND | Not found. / A related record no longer exists. |
| Unique violation (23505) | CONFLICT | This already exists. (or a specific message, e.g. "You've already reported this.") |
| Supabase Auth 429 | RATE_LIMITED | Too many attempts. Please wait a minute and try again. |
| `RAISE EXCEPTION` in our SQL functions | VALIDATION | The function's own message, e.g. "A listing can have at most 12 photos" |
| Anything else | INTERNAL | Something went wrong. Please try again. (details logged server-side) |

---

## 2. Endpoint catalog

"Round trips" counts sequential waits on Supabase. Queries run in parallel count as one.

### Auth: `actions/auth.actions.ts`

| Endpoint | Access | Input | Round trips | Edge cases handled |
|---|---|---|---|---|
| `signUpWithEmail` | public | email, password ≥ 8, full_name, city?, locality? | 1 (was 3) | `users` + `profiles` rows are created by a DB trigger, so signup no longer fails when email confirmation is on (no session → RLS denied the app's insert) or off (FK to a `users` row that didn't exist yet). The response doesn't reveal whether the email was already registered. |
| `signInWithEmail` | public | email, password | 2 | Returns `needsOnboarding`; the form sends unfinished accounts to `/onboarding`. Wrong password and rate limits get distinct messages. Returns no user object (it used to send the whole Supabase user to the browser). |
| `signInWithProvider` | public | `{ provider: 'google' \| 'facebook', next? }` (same-site path only) | 0 (URL built locally; provider list cached 1 min) | One endpoint for every social provider; the provider is checked against a fixed list. The caller can't pass an arbitrary `redirectTo`. 30 per 5 min per IP. |
| `signOut` | public | none | 1 | Signs out **this device only** (`scope: 'local'`). The SDK default signed the user out everywhere. |
| `requestPasswordReset` | public | email | 1 | Always answers "if an account exists…", so the form can't be used to discover registered emails. Rate limits are still reported. The link goes via `/auth/callback?next=/reset-password`. |
| `updatePassword` | user | password, confirmPassword (must match) | 1 | Requires the session created by the reset link. |
| `GET /auth/callback` (route) | public | `code`, `next?`, `error?` | 2 (was up to 5) | The redirect host comes from `NEXT_PUBLIC_SITE_URL`, not the spoofable `x-forwarded-host`. `next` must be a same-site path (`//evil.com` is rejected). A cancelled provider login or an expired/reused link redirects to `/login?error=…`, which the login form now displays. |

### Profile: `actions/profile.actions.ts`

| Endpoint | Access | Input | Round trips | Edge cases handled |
|---|---|---|---|---|
| `getProfileOverview` | user | none | 1 request, 5 queries in parallel | **Everything the Profile screen shows:** profile, preferences, house rules, the member's own listings, saved rooms, email setting and blocked people. Replaces `getProfile`, `getMyProperties`, `getSavedListings` and `getNotificationSettings`: Next.js runs one browser's server-action calls one after another, so those were 4 sequential trips. Read-only; 60 per minute per member, counted alongside the queries. |
| `saveProfileBundle` | user | `profile`, `preferences?`, `houseRules?`, `markOnboarded?` | 2 (was ~8 over 3 HTTP requests) | Blank form fields are treated as "not provided" instead of failing enum validation. `budget_min ≤ budget_max`. `avatar_url` must point to our own `avatars` bucket (blocks external tracking-pixel URLs). Upserts use `onConflict: 'profile_id'`; the second save used to fail. Empty sections are skipped. |
| `sendPhoneCode` | user (phone optional) | `{ phone }` (any Indian format, normalised to `91XXXXXXXXXX`) | 1 | Sends a 6-digit SMS code through Supabase Auth (`updateUser({ phone })`). A number on another account is refused. Limits: 4 per member per 10 min, 15 per IP per hour. `PHONE_TEST_MODE=on` (not on Vercel production) sends nothing. |
| `verifyPhoneCode` | user (phone optional) | `{ phone, code }` | 1–2 | `verifyOtp({ type: 'phone_change' })`; on success the number is on the account (and in `users.phone`, migration 027) and the session token carries it, which opens the app. 6 tries per 10 min. **Every other signed-in action refuses a member without a verified number** (`defineAction`), except onboarding, account type, password, export, deletion and email settings. |
| `searchRoommates` | user | city?, area?, gender?, limit ≤ 50, offset | 1 (2 with an area) | Viewer excluded. Only onboarded profiles are shown. Paged with limit + 1 (no `COUNT(*)`). With `area`: that area's people first, then nearby, then the rest, best match first inside each group (first page only). |

### Marketplace and listings: `actions/marketplace.actions.ts`, `actions/property.actions.ts`

| Endpoint | Access | Input | Round trips | Edge cases handled |
|---|---|---|---|---|
| `getMarketplaceData` | user | `{ city, area?, q? (≤ 60), roomType? ('Private Room' \| 'Shared Room' \| 'Entire Flat'), maxRent?, limit? (30–150, default 30) }` | 1 (3 parallel queries, or 5 with an area; was 22 HTTP requests) | Photos, amenities and owner are embedded via the new `properties_owner_profile_fkey`. Saved state comes in the same call. **Search words, room type and rent limit are applied in the database** (they used to filter only the 30 rows on screen), and `hasMoreRooms` / `hasMorePeople` drive "Show more". Search text is reduced to letters, digits and spaces before it reaches the filter (`lib/search.ts`). The Explore, Matches, Profile and My places pages call their action on the server and hand the result to the page, so they open with their data and make no second request. **With `area`** (a neighbourhood of the city) rooms and people are ordered that area first, then nearby areas (within 6 km, nearest first), then the rest of the city, and each card carries `areaTier` and `areaKm`. The area's own rows are fetched with their own query next to the city-wide one, so newer listings elsewhere can never push them out; both run in parallel. See `lib/geo.ts`. |
| `createProperty` | user | full listing + amenities[] ≤ 30 | 1 | **Free-text fields accept any characters** (symbols, emoji, any language); only NUL bytes are removed. Generous caps only: title 200, description 5000, address 500. Any date is accepted. Only rent (1 to 10,000,000) and city are really required. Listing and amenities are saved in one transaction. Amenity names match ignoring case and punctuation ("Wi-Fi" = "WiFi"); unknown names are ignored. |
| `updateProperty` | user | id, changes (partial; at least one field; may include `status` `active`/`paused`) | 1 | Scoped to the owner; deleted listings can't be edited; "not yours" → NOT_FOUND, never a false success. **Also pauses and resumes** (the former `setPropertyStatus`), so the edit screen saves details and status in one request. |
| `deleteProperty` | user | id | 1 | Soft delete. Already deleted or not yours → NOT_FOUND (it used to report success either way). |
| `addPropertyImages` | user | propertyId, photos[] of `{url, category}` (up to 100 per call) | 1 per batch | **No limit on photos per listing**: callers send batches and the database keeps appending. `category` is free text ("Bedroom", "Kitchen", "Terrace"…). URLs must be in `property-images/{propertyId}/`. Order is computed in SQL under a row lock. |
| `reorderPropertyImages` | user | propertyId, imageIds[] | 1 (was 1 + N parallel updates) | Must list every photo exactly once. Done in one transaction; parallel swaps used to fail on the unique index. The first photo becomes the cover. |
| `deletePropertyImage` | user | imageId | 2 (DB + storage) | Owner-only through RLS. The storage file is removed best-effort: the photo is gone from the listing either way. |
| `setListingSaved` | user | id, saved (boolean) | 1 | One idempotent endpoint (was add + remove). Saving twice is not an error. The card rolls back if the call fails. |

**Photo uploads** don't go through an action: `lib/storage/upload.ts` uploads from the browser straight to Supabase Storage, after checking type and size. The old `uploadAvatar` / `uploadPropertyImages` actions sent files through the Next.js server, where the default 1 MB action-body limit rejected normal photos and every upload sat in server memory.

### Messaging: `actions/messaging.actions.ts` + browser

| Endpoint | Access | Input | Round trips | Edge cases handled |
|---|---|---|---|---|
| `startConversation` | user | listingId? or userId? | 1 | Finds or creates the chat in one SQL call. Rejects messaging yourself, blocked pairs (either direction), inactive users and unavailable listings. An advisory lock means a double click can't create two chats. Used by the "Contact" and "Send Message" buttons, which used to just open an empty chats page. |
| Load chats (browser → Supabase) | user | none | 2 (was N + 2 sequential) | Latest 50 messages per chat. `?c=<id>` opens a specific chat. |
| Send message (browser → Supabase) | user | text, 1–2000 characters | 1 | Length enforced in the browser and by a DB constraint. A failed send shows "Not sent" plus a reason; before, failures were silent. Blocked users can't send (RLS). Your own realtime echo is ignored, so no duplicates. |
| Mark read (browser → `mark_messages_read`) | user | conversation id | 1 | Called when opening a chat with unread messages. The function existed but was never called. |

Sending and marking read go from the browser straight to Supabase because they're the most frequent chat operations. That saves a hop through the Next.js server, and RLS enforces access.

### Moderation: `actions/moderation.actions.ts`

| Endpoint | Access | Input | Round trips | Edge cases handled |
|---|---|---|---|---|
| `reportContent` | user | targetType, targetId, reason (enum), description ≤ 1000 | 1 | **New.** The report dialogs used to fake success with a timer, so no report ever reached the admin queue. You can't report yourself. A repeat report while the first is open → "You've already reported this". |
| `blockUser` / `unblockUser` | user | userId | 1 (the blocked list comes with `getProfileOverview`) | **New** (the block modal was UI only). Idempotent; you can't block yourself. Blocking stops new chats and new messages both ways. |
| `listReports` | staff | status?, limit ≤ 50, offset | 2 (role + query) | Paged; replaces the unpaged `getAllReports`. |
| `updateReportStatus` | staff | id, status (enum), notes? | 2 + log | Records `moderator_id`. When a report is closed for the first time, the person who filed it is emailed the outcome (see Staff below). **Bug fixed in 024:** every call used to fail, because the table had an `updated_at` trigger but no `updated_at` column. |

### Account and notifications: `actions/account.actions.ts`

| Endpoint | Access | Input | Limits | Notes |
|---|---|---|---|---|
| `exportMyData` | user | none | 5 per hour | Everything held about the member as one JSON document (profile incl. own phone, preferences, listings with photos, favourites, blocks, reports filed, feedback sent, notification settings, messages capped at the latest 5,000). The right of access under the DPDP Act. |
| `deleteMyAccount` | user | `{ confirm: "DELETE" }` | 3 per hour | Removes stored photos and any feedback they wrote, then deletes the auth user; every table cascades from it. Admins cannot delete themselves here, so the last admin cannot lock the team out. |
| `setNotificationSettings` | user | `{ emailMessages?, emailUpdates? }` | default | `emailMessages`: new chat messages (at most one email per conversation every 15 minutes). `emailUpdates`: reminders about listings, requests to confirm where someone lives, and the outcome of reports. Both on by default. The current values come with `getProfileOverview`. |

### Staff: admins and moderators. `actions/moderation.actions.ts`, `actions/staff.actions.ts`

Two staff roles, enforced in three places (the action guard, the page, and the database):

| | Admin | Moderator |
|---|---|---|
| Overview and analytics | yes | no (lands on Reports) |
| Reports: read, resolve, dismiss, reopen | yes | yes |
| Members: list, suspend, restore | yes (not other admins) | yes (not admins or other moderators) |
| Listings: list, hide, show, bulk hide / show | yes | yes |
| Appeals and feedback (Inbox) | yes | yes |
| Make or remove moderators | yes | no |
| CSV export | yes | no |
| Admin log | read | writes its own lines, cannot read it |

`defineAction` access levels: `public`, `user`, `staff` (admin or moderator) and `admin`. A moderator is a flag on the member (`users.is_moderator`), not a role, so a moderator is still a tenant or an owner. The flag can only be changed by an admin or the service key (trigger `protect_user_privileged_columns`). Moderators have **no table rights of their own**: their actions run through the service client after `defineAction` has checked that they are staff and have passed two-step verification, so someone holding a moderator's password and the public API key reaches nothing directly.

**Two-step verification (TOTP).** Every admin and moderator must enter a code from an authenticator app before the admin area opens. The first visit to `/admin` sends them to `/admin/mfa` to scan a QR code; after that, each sign-in asks for the 6-digit code. It is enforced at three layers: the page redirects, `defineAction` refuses staff actions on a password-only session (`REQUIRE_STAFF_MFA`, default on in production), and the database's `is_admin()` / `is_staff()` require an `aal2` session (`private.app_settings` key `require_staff_mfa`, default on). The third layer matters most: the anon key is public, so a stolen admin password could otherwise call the admin SQL functions straight through the API. Verified with a real TOTP code against Supabase, including that attack (see §7).

| Endpoint | Access | Round trips | Notes |
|---|---|---|---|
| `getAdminDashboard` | admin | 1 | **Every number and chart in one request** (SQL function `admin_dashboard`): members by type (and moderators), listings by state (live, paused, rented, expired, previous, hidden, due for confirmation), reports by status and reason, engagement, per-city supply and demand, listing mix, busiest areas, 30-day trends, the sign-up funnel, unread appeals and feedback, and the last 10 admin actions. |
| `getStaffCounts` | staff | 1 (3 parallel counts) | The three tab badges a moderator sees (they have no dashboard). |
| `listUsers` | staff | 1 | Members by `kind` (`tenant`, `owner`, `admin`, `moderator`) and `status`, with name or email search. Each row has listing count, open reports against them and whether the profile is finished. |
| `listListings` | staff | 1 | Listings by state: `live`, `paused`, `rented`, `expired`, `deleted` ("previous"), `hidden`, with search by title, area, owner name or email. |
| `listReports` | staff | 2 | Filter by status (`pending` = open + in review), what was reported and reason, with how many reports are pending against the same target. |
| `updateReportStatus` | staff | 1 + log | Open, in review, resolved, dismissed, with an optional internal note. **Closing a report for the first time emails the person who filed it** ("we acted" or "we reviewed it and found nothing to act on"). The row is stamped with `reporter_notified_at` by an atomic update, so reopening and closing again never sends a second email. The internal note and the name of the reported person are never in the email. |
| `setUserSuspended` | staff | 3 + log | `{ userId, suspended, note? }`. Sets `users.is_active` and bans the Auth user. Refused for yourself, for admins, and (for moderators) for other moderators. A suspended member also cannot send chat messages or feedback (migration 024 closed a gap: they could chat until their token expired). Logged with the reason, which whoever reviews an appeal sees. |
| `setListingHidden` | staff | 1 + log | `{ listingId, hidden, note? }`. Hides from everyone except the owner and admins; the owner cannot undo it. |
| `bulkSetListingsHidden` | staff | 1 + log | `{ ids ≤ 100 }` **or** `{ ownerId }` (everything one person posted), plus `hidden`, `note?`. Only listings that actually change are counted, and each gets its own audit line. |
| `setModerator` | admin | 2 + log | Make someone a moderator or remove it. Refused for yourself, for admins, and for suspended accounts. Takes effect at once (the viewer cache is cleared). |
| `exportCsv` | admin | 2 + log | `members`, `listings` or `reports` as a spreadsheet file. No phone numbers, dates of birth or chat content. Capped at 5,000 rows, 10 per hour, logged. Cells starting with `= + - @` are prefixed with an apostrophe so a member cannot plant a spreadsheet formula. UTF-8 with a byte-order mark so Gujarati and Hindi open correctly in Excel. |
| `listAppeals` / `decideAppeal` | staff | 2 / 2-3 + log | Appeals from suspended people, oldest first, each with the reason they were suspended. Granting restores the account at once; either decision emails the person (sent whatever their notification settings, because they cannot sign in to see it). An appeal can be decided once. |
| `listFeedback` / `setFeedbackStatus` | staff | 2 / 1 | New, seen, done. |

**Tenant or owner?** `users.role` is set once at sign-up and nothing updates it when someone lists a room, so it cannot be trusted for this. A member is an **owner** if their role is `owner` or they have at least one listing that is not deleted. Everyone else, except admins, is a **tenant**. The rule lives in one place (the SQL functions) so the counts on the overview always match the lists.

**Audit log.** Every suspend, restore, hide, show, report decision, appeal decision, moderator change and CSV export is written to `admin_audit` with who did it, what, to whom and the reason, and the dashboard shows the latest ten. The table is append-only: through the API nobody can edit or delete a line, and only admins can read it.

### Support: `actions/support.actions.ts`

| Endpoint | Access | Limits | Notes |
|---|---|---|---|
| `submitAppeal` | **public** | 5 per hour per IP, 3 per day per email | A suspended person asks for a review from `/appeal` (linked from the sign-in message). It answers the **same way whether or not the email belongs to a suspended account**, so it cannot be used to find out who is registered. Only a genuinely suspended account gets a row, and only one appeal can be open at a time. Email is matched ignoring case, with `_` and `%` taken literally. |
| `sendFeedback` | user | 10 per hour, plus a database trigger of 20 per day | `{ category: problem \| idea \| other, message 5-2000, page? }`. Row Level Security accepts only your own id and only while you are active. Members cannot read feedback back, even their own; staff read it in the Inbox. |

### Listing lifecycle: `actions/property.actions.ts`

| Endpoint | Access | Notes |
|---|---|---|
| `setListingLifecycle` | owner | `{ id, action: renew \| rented }`, one call to the SQL function `set_listing_lifecycle` (checks the listing is yours and not deleted). `renew` makes it live for another 30 days, whether it was paused by hand, paused automatically or marked rented. `rented` pauses it and keeps it on record. Owners cannot write `filled_at` or `last_confirmed_at` directly (column grants). Making a paused listing live again by any route resets its 30-day clock (trigger). |

**The 30-day cycle.** A listing that is not confirmed for 30 days is paused; a reminder goes out when 7 days remain. This keeps Explore free of places that were rented weeks ago. The daily job is `GET /api/cron/listing-freshness` (Vercel Cron, 03:00 IST): it calls the SQL function `run_listing_freshness`, which selects and updates in one statement (so it is safe to run twice and never double-emails), returns who to email, and the route sends the messages ten at a time. Deleted listings are never touched, a move-in date in the past does not block the update, and owners who switched "updates" emails off are still paused but not emailed.

### Paid listings: `actions/billing.actions.ts`

Owners: first listing free for 30 days, then ₹49 per 30 days; tenants listing where they live are free (one at a time). No payment gateway: UPI to the platform's own UPI ID, matched by an admin. All of it is behind `private.app_settings 'billing'` (default off). The rules are database triggers (migration 025), so they hold for direct API calls too.

| Endpoint | Access | Notes |
|---|---|---|
| `getMyBilling` | user | `my_billing()`: is billing on, price, period, whether this owner still has the free listing, UPI ID and payee name. 60 per minute, counted alongside the query. |
| `startListingPayment` | owner | `{ propertyId }`. Creates (or returns) the open payment for a listing that is waiting, ended, or within a week of ending: a reference (`RLK-XXXXXXXX`) to write in the UPI note, and ₹49. One open payment per listing; 20 requests a day. |
| `submitListingPayment` | owner | `{ paymentId, utr }`. The UTR must be 12 digits (spaces ignored) and cannot be used for another payment. 10 per hour. Emails a receipt for the details. |
| `cancelListingPayment` | owner | Only before the UTR is sent. |
| `listPayments` | **admin** | Waiting / not paid / approved / rejected / all, with owner, listing and UTR. |
| `decidePayment` | **admin** | `{ id, decision: approve \| reject, note? }`. Approve makes the listing live for 30 days (row-locked, once only; refused if the listing was deleted) and emails the owner; reject emails the reason. Logged. |
| `importBankStatement` | **admin** | `{ csv }`. Finds the Credit / Deposit / Amount column and a 12-digit reference per row, then approves only an exact UTR with the exact amount. Reports wrong amounts, unknown references and already-decided rows; nothing is guessed. 5,000 rows, 20 per hour. |
| `exportCsv` (`payments`) | admin | Every payment, for your accounts. |
| `createProperty` | user | Now also returns `needsPayment`: a second owner listing is saved but not live. |

**What the database enforces (billing on):** every insert gets `last_confirmed_at`, `needs_payment`, `posted_kind` from the server; the first owner listing ever is free (deleted ones still count, so delete-and-repost does not win another); later ones are saved as `paused` + `needs_payment`; a billable listing becomes live only inside a period already paid (resume), or in the transaction that approved its payment; `details.postedBy` cannot be changed; an owner cannot use the free "I live here" lane; `restore_property` is revoked; a tenant's "I live here" listing is capped at one. The daily job marks owner listings that ran out as `needs_payment` instead of offering a free confirmation, and lapses unpaid requests after a week.

### Account type and residents: `actions/account.actions.ts`, `actions/residents.actions.ts`

| Endpoint | Access | Notes |
|---|---|---|
| `setAccountType` | user | `{ type: 'tenant' \| 'owner' }`. Chosen in onboarding, changeable in Profile. Goes through the SQL function `set_account_type`; editing `users.role` directly is still refused, and admins cannot be switched. |
| `getMyPlaces` | user | **The owner's whole dashboard in one request** (SQL function `owner_overview`, scoped to the caller): each place with enquiries, saves, services and residents (including the private phone, rent, deposit and notes), plus totals: places, live, people living there, requests waiting, monthly rent collected, agreements ending within 60 days or already over. 60 per minute, counted alongside the query. |
| `saveResident` | owner of the place | Add or edit a person living in one of your places. Works for people who are not on Relok. Row Level Security: only the place's owner can write, and the owner cannot link another member (a member links themselves). |
| `setResidentStatus` | owner of the place | `active` (confirm a request or reinstate), `ended` (moved out) or `delete` (remove the record). Confirming a waiting request emails the member. **Deleting a listing ends every residency on it** (migration 024): before, tenants kept a dead place on their profile and dead pending requests counted towards their limit of 5. |
| `requestResidency` | user | "I live here". Creates a pending request on someone else's active listing; the owner must confirm, and **is emailed straight away** (sent after the response, so the tenant never waits for the mail provider). Refuses your own listing, duplicates, and more than 5 pending requests. |
| `updateMyResidency` | user | `show` / `hide` yourself on the listing, or `leave` (also cancels a pending request). Only the resident controls whether they are shown. |

**Who lives here: what each person can see.**

| | Owner of the place | Someone browsing | The resident |
|---|---|---|---|
| Name, job | yes | only if they are a Relok member, confirmed, **and chose to be shown**: first name and job only | yes |
| Phone, rent paid, deposit, notes | yes | **never** | no |
| People not on Relok | yes | **never** | – |

A tenant who posts the place they live in (`postedBy = tenant`) is added as a resident automatically, shown by default, and can hide themselves from Profile.

**Listing details added:** `services` (tiffin, cook, laundry, room cleaning, Wi-Fi, drinking water, power backup, security, repairs), `servicesNote` (prices and terms, free text) and `landlordNote` (for places posted by a tenant: who the owner is).

### System routes

| Route | Access | Purpose |
|---|---|---|
| `GET /api/health` | public | `{"status":"ok"}`. With `?deep=1` also checks the database and returns `dbMs`; 503 if it fails. Point your uptime monitor here. |
| `POST /api/webhooks/message` | shared secret | Called by the database trigger when a message is inserted. Checks `x-webhook-secret` (constant-time), validates the body, finds the recipient, honours suspension and notification settings, throttles, and sends the email through Resend. Wrong or missing secret → 401. |
| `GET /api/cron/listing-freshness` | `Authorization: Bearer <CRON_SECRET>` | The daily job described under Listing lifecycle. Compared in constant time; wrong or missing secret → 401. |
| `GET /auth/callback` | public | See Auth above. |
| `GET /robots.txt`, `/sitemap.xml`, `/opengraph-image` | public | Search and sharing. |

### Removed endpoints

| Removed | Why |
|---|---|
| `getCurrentSession` | Returned access and refresh tokens to the browser. Unused. |
| `updateProfile`, `updatePreferences`, `updateHouseRules` | Replaced by `saveProfileBundle`. |
| `uploadAvatar`, `uploadPropertyImages` | 1 MB action-body limit, and every upload held in server memory. Replaced by direct upload + `addPropertyImages`. |
| `isPropertyFavorited` | One request per listing card (N+1). Saved state now comes with the listings. |
| `togglePropertyStatus` | Racy, and could revive deleted listings. Replaced by `updateProperty` with `status`. |
| `getAllReports` | Unpaged. Replaced by `listReports`. |
| `getProfile`, `getMyProperties`, `getSavedListings`, `getNotificationSettings` | Four sequential requests for one screen. Merged into `getProfileOverview`. |
| `getPropertyById` | No caller: the room page reads the listing on the server. |
| `searchProperties` | No caller: Explore uses `getMarketplaceData`, which now has search, filters and paging. |
| `setPropertyStatus` | Ran the same UPDATE as `updateProperty`. Merged. |
| `addPropertyToFavorites`, `removePropertyFromFavorites` | Mirror images. Merged into `setListingSaved`. |
| `signInWithGoogle`, `signInWithFacebook` | Identical apart from one word. Merged into `signInWithProvider`. |

---

## 3. Shared code layer

```
lib/
├── server/action.ts         defineAction: validate → one db client → access check → handler → error mapping
├── services/marketplace.ts  read paths reused by several actions (listing cards, roommate cards)
├── repositories/
│   ├── base.ts              BaseRepository(db), unwrap(), unwrapOne(), toPage()
│   └── *.repository.ts      one class per table group; each method = one query
├── mappers/index.ts         DB rows → UI types (RoomListing, RoommateCard), run on the server
├── validators/
│   ├── schemas.ts           domain schemas (profile, property, report…)
│   └── common.ts            Id, City, Paging, FutureDate, SafePath, StorageUrl, OptionalText, NoInput
├── storage/upload.ts        browser → Storage upload with type/size checks
├── utils/dates.ts           client-safe helpers (todayInIndia)
├── errors.ts                AppError + typed subclasses with error codes
└── auth.ts                  getAuthUser (local JWT check), requireAuth, requireAdmin

hooks/useServerData.ts       useServerData (loading, stale-response guard, reload)
                             useAction (pending/error state, blocks double submit)
components/common/           shared UI (CompatibilityBadge with size variants, EmptyState)
types/index.ts               ActionResult, Page<T>, UI types
```

### Adding a new endpoint
1. If it needs a new table or column: add a numbered migration with RLS policies.
2. Add a repository method (one query) in `lib/repositories/`.
3. Add the action with `defineAction`. Reuse validators from `lib/validators/common.ts`.
4. In the UI, call it through `useServerData` (reads) or `useAction` (writes).

That's all. No try/catch, no auth boilerplate, no `createClient()` calls in actions.

### Client patterns
```tsx
// Read: refetches when city changes, ignores stale responses, keeps old data while loading
const { data, error, isLoading, reload } = useServerData(() => getMarketplaceData({ city, area }), [city, area])

// Write: pending state, error message, double-submit guard
const report = useAction(reportContent)
await report.run({ targetType: 'user', targetId, reason: 'Spam' })
{report.error && <p role="alert">{report.error}</p>}
```

---

## 4. Database changes this relies on

Run in order. `013_api_workflow_fixes.sql` contains:
- RLS on `conversation_participants`, `conversations` and `messages` rewritten through `can_access_conversation()`. **Before 013, every chat read failed** with `infinite recursion detected in policy`.
- Removed `conversation_participants_insert_self`, which let any user join any conversation whose id they knew.
- `handle_new_auth_user` trigger plus a backfill: every auth user has `users` + `profiles` rows. New column `profiles.onboarded_at`.
- Dropped the `available_from >= CURRENT_DATE` CHECK, which blocked every update to a listing once its move-in date had passed. The rule now applies at creation only, in Zod.
- `properties_owner_profile_fkey`, so listing queries can embed the owner.
- SQL functions `start_conversation`, `create_property`, `add_property_images`, `reorder_property_images`.
- Constraints: message length 1–2000; one open report per reporter per target; no self-blocks; report description ≤ 1000.

`024_launch_readiness.sql` adds:
- Listing freshness (`last_confirmed_at`, `renew_reminded_at`, `auto_paused_at`, `filled_at`), `set_listing_lifecycle`, `run_listing_freshness` (service key only) and the trigger that resets the clock when a listing goes live.
- `users.is_moderator`, `is_staff()`, `mfa_satisfied()`, and `is_admin()` rewritten to require an `aal2` session unless `private.app_settings.require_staff_mfa = 'off'`. The access-token hook now also carries `user_mod`.
- `appeals` and `feedback` tables (RLS, column grants, one open appeal per person, rate-limit trigger on feedback).
- `notification_settings.email_updates`; `reports.reporter_notified_at`.
- **Bug fixes:** `reports.updated_at` (closing a report always failed), chat messages from suspended members, tenants keeping dead residencies after an owner deletes a listing.
- Re-created `admin_list_users`, `admin_list_listings`, `admin_dashboard` and `owner_overview` with the new fields. The file can be run twice.

`025_paid_listings.sql` adds: the billing settings (`private.app_settings`), `properties.posted_kind` and `needs_payment`, the `listing_payments` table (no direct writes), the guard triggers, `my_billing`, `start/submit/cancel_listing_payment`, admin `approve_listing_payment`, `reject_listing_payment`, `approve_payments_by_utr`, `list_listing_payments`, a revenue block in `admin_dashboard()`, billing fields in `owner_overview()`, and expiry in `run_listing_freshness` that asks billable owners for payment. It revokes `restore_property`, and can be run twice.

`001` also now enables `btree_gist`. Without it, `002` fails on a fresh database (GiST index on latitude/longitude). If your database already ran 002 successfully, the extension is already enabled and nothing changes.

---

## 5. Round-trip audit (2 December 2026)

Measured on a production build against a real Supabase project: each page is loaded fresh as a signed-in member, counting the server-action requests the browser sends and the Supabase calls the server makes (a preload script logs every outgoing request). 54 endpoints now: 37 after the first audit and the owner features, plus 11 for the launch-readiness work (staff, support and the listing lifecycle) and 6 for paid listings. Each of the new ones is one database call, or runs its counts in parallel; none of the new screens adds a sequential round trip.

| Page | Browser requests | Server database calls | What changed |
|---|---|---|---|
| Profile | 4 → **1** | 9 → 7 | Four endpoints merged into `getProfileOverview`. The browser runs server actions one after another, so this was 4 sequential trips |
| Matches | 1 → 1 | 22 → **4** | Cards no longer prefetch their pages; the shell lookup is cached |
| Explore | 1 → 1 | 24 → **10** (both runs include a late call from the sign-in redirect) | Same |
| Room page | 0 → 0 | 3 → **1** | The saved state is embedded in the listing query; the shell no longer blocks it |
| Person page | 0 → 0 | 3 → **2** | Both queries start at once from the verified token |
| Edit listing | 0 → 0 | 5 → **2** | Same; saving details and status is one request instead of two |
| Chats | 0 → 0 | 1 → **0** | Shell lookup cached |

What was costing the most, in order:
1. **Link prefetching.** In production Next.js prefetches every visible link. Each room and person card prefetched its whole detail page, which ran the page's queries on the server for cards nobody opened (about 3 calls per card). Cards now use `prefetch={false}`; the sidebar still prefetches.
2. **The app shell's user lookup** ran for every page load and every prefetched link. It is now cached per member for 60 seconds (`lib/viewer.ts`) and cleared immediately when their name, photo or suspension changes.
3. **Sequential server-action calls** on the Profile screen (above).
4. **Pages waiting for the shell** before starting their own query. They now take the member's id from the verified token (no database call) and start immediately.
5. **The access-token hook being off.** Without it, every signed-in endpoint spends one extra `users` query to read the role and suspension state. With the hook on (SECURITY.md §5) that query disappears from every endpoint. Your development project has it off, so the numbers above include that extra call; production should turn it on.

Still sequential, on purpose or for later:
- The admin dashboard now loads all counters and charts in one request (`getAdminDashboard`), and each tab loads its own list when opened.
- `saveProfileBundle` is two round trips (update the profile, then both upserts in parallel).
- `setUserSuspended` is three (check, database update, Auth ban) so a failure leaves a clear state.

---

## 6. Known limits

- **Explore, Matches and Profile load their data in the browser** after the page appears. This costs one extra round trip per page. Moving the first load to the server is a planned optimisation, not a correctness issue.
- **Supabase Auth limits** are counted per server IP when actions call Supabase from the server, so watch for 429s after launch. The app adds its own per-account and per-IP limits on top (`lib/security/rate-limit.ts`).
- **Rate limiter fails open.** If the limiter's database call fails, requests are allowed (and logged) rather than blocked. The database triggers on messages, reports, new chats and listings still apply.
- **Not-found pages return HTTP 200** in a few dynamic routes (for example `/rooms/[id]/edit` for a non-owner), because the response has already started streaming. The page is `noindex` and exposes no data.

---

## 7. How this is verified

| Check | Command | What it covers |
|---|---|---|
| Types | `npm run typecheck` | Strict TypeScript against the generated database types |
| Lint | `npm run lint` | ESLint, including Next.js rules |
| Unit tests | `npm test` | Validators, `defineAction` (access levels, staff and two-step verification, suspension, rate limit, error mapping), listing form and draft logic, listing freshness, CSV safety, matching score, email templates, slugs, redirect-path safety |
| Database tests | `npm run test:db` | Applies every migration to a fresh Postgres, then runs behaviour and security checks as different signed-in users (owner, member, admin, anonymous): RLS, column grants, triggers, abuse limits, cities, free text, details, notifications, realtime, residents, admin analytics, two-step verification on and off, moderators, listing lifecycle, the freshness job, appeals, feedback |
| Build | `npm run build` | Compiles and prerenders |
| Smoke | `npm run smoke -- <url>` | Against a running site: health, public pages, every app page and listing URL redirects to sign-in, headers, robots, sitemap, manifest, webhook secret |
| CI | `.github/workflows/ci.yml` | All of the above except smoke, on every pull request |

Not covered by automated tests: the browser UI. Chat (realtime between two users), onboarding, listing edit and the public pages were exercised by hand-driven browser scripts against a real Supabase project, but those scripts are not part of the repository.
