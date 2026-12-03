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
| `searchRoommates` | user | city?, gender?, limit ≤ 50, offset | 1 | Viewer excluded. Only onboarded profiles are shown. Paged with limit + 1 (no `COUNT(*)`). |

### Marketplace and listings: `actions/marketplace.actions.ts`, `actions/property.actions.ts`

| Endpoint | Access | Input | Round trips | Edge cases handled |
|---|---|---|---|---|
| `getMarketplaceData` | user | city | 1 (3 parallel queries; was 22 HTTP requests) | Photos, amenities and owner are embedded via the new `properties_owner_profile_fkey`. Saved state comes in the same call. |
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
| `listReports` | admin | status?, limit ≤ 50, offset | 2 (role + query) | Paged; replaces the unpaged `getAllReports`. |
| `updateReportStatus` | admin | id, status (enum), notes? | 2 | Records `moderator_id`. The admin screen only changes a row's status after the server confirms. |

### Account and notifications: `actions/account.actions.ts`

| Endpoint | Access | Input | Limits | Notes |
|---|---|---|---|---|
| `exportMyData` | user | none | 5 per hour | Everything held about the member as one JSON document (profile incl. own phone, preferences, listings with photos, favourites, blocks, reports filed, notification settings, messages capped at the latest 5,000). The right of access under the DPDP Act. |
| `deleteMyAccount` | user | `{ confirm: "DELETE" }` | 3 per hour | Removes stored photos, then deletes the auth user; every table cascades from it. Admins cannot delete themselves here, so the last admin cannot lock the team out. |
| `setNotificationSettings` | user | `{ emailMessages }` | default | Email on new messages. On by default; at most one email per conversation every 15 minutes. The current value comes with `getProfileOverview`. |

### Admin: `actions/moderation.actions.ts`

Every admin endpoint requires the admin role, and the SQL functions behind them refuse anyone else even if called directly.

| Endpoint | Round trips | Notes |
|---|---|---|
| `getAdminDashboard` | 1 | **Every number and chart in one request** (SQL function `admin_dashboard`): members by type, listings by state, reports by status and reason, engagement, per-city supply and demand, listing mix, busiest areas, 30-day trends, the sign-up funnel and the last 10 admin actions. |
| `listUsers` | 1 | Members by `kind` (`tenant`, `owner`, `admin`) and `status` (`active`, `suspended`) with name or email search. Each row has listing count, open reports against them and whether the profile is finished. |
| `listListings` | 1 | Listings by state: `live`, `paused`, `deleted` ("previous"), `hidden`, with search by title, area, owner name or email. Each row has owner, photos, saves and open reports. |
| `listReports` | 2 | Filter by status (`pending` = open + in review), what was reported (`listing` / `user`) and reason. Each row includes how many reports are pending against the same target, to spot repeat offenders. |
| `updateReportStatus` | 1 + log | Open, in review, resolved, dismissed, with an optional note. Logged. |
| `setUserSuspended` | 3 + log | `{ userId, suspended, note? }`. Sets `users.is_active` and bans the Auth user, so they are signed out and cannot sign in again. Admins cannot suspend themselves or other admins. Logged. |
| `setListingHidden` | 1 + log | `{ listingId, hidden, note? }`. Hides from everyone except the owner and admins; the owner cannot undo it. Logged. |

**Tenant or owner?** `users.role` is set once at sign-up and nothing updates it when someone lists a room, so it cannot be trusted for this. A member is an **owner** if their role is `owner` or they have at least one listing that is not deleted. Everyone else, except admins, is a **tenant**. The rule lives in one place (the SQL functions) so the counts on the overview always match the lists.

**Audit log.** Every suspend, restore, hide, show and report decision is written to `admin_audit` with who did it, what, to whom and the reason, and the dashboard shows the latest ten. The table is append-only: through the API nobody can edit or delete a line, and only admins can read it.

### Account type and residents: `actions/account.actions.ts`, `actions/residents.actions.ts`

| Endpoint | Access | Notes |
|---|---|---|
| `setAccountType` | user | `{ type: 'tenant' \| 'owner' }`. Chosen in onboarding, changeable in Profile. Goes through the SQL function `set_account_type`; editing `users.role` directly is still refused, and admins cannot be switched. |
| `getMyPlaces` | user | **The owner's whole dashboard in one request** (SQL function `owner_overview`, scoped to the caller): each place with enquiries, saves, services and residents (including the private phone, rent, deposit and notes), plus totals: places, live, people living there, requests waiting, monthly rent collected, agreements ending within 60 days or already over. 60 per minute, counted alongside the query. |
| `saveResident` | owner of the place | Add or edit a person living in one of your places. Works for people who are not on Relok. Row Level Security: only the place's owner can write, and the owner cannot link another member (a member links themselves). |
| `setResidentStatus` | owner of the place | `active` (confirm a request or reinstate), `ended` (moved out) or `delete` (remove the record). |
| `requestResidency` | user | "I live here". Creates a pending request on someone else's active listing; the owner must confirm. Refuses your own listing, duplicates, and more than 5 pending requests. |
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
| `searchProperties` | No caller: Explore uses `getMarketplaceData`. Re-add with paging when "load more" is built. |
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
const { data, error, isLoading, reload } = useServerData(() => getMarketplaceData(city), [city])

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

`001` also now enables `btree_gist`. Without it, `002` fails on a fresh database (GiST index on latitude/longitude). If your database already ran 002 successfully, the extension is already enabled and nothing changes.

---

## 5. Round-trip audit (2 December 2026)

Measured on a production build against a real Supabase project: each page is loaded fresh as a signed-in member, counting the server-action requests the browser sends and the Supabase calls the server makes (a preload script logs every outgoing request). 37 endpoints remain (down from 38 after the audit, then the admin list view and the owner and resident features were added).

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
| Unit tests | `npm test` | Validators, `defineAction` (access, suspension, rate limit, error mapping), listing form logic, matching score, email, slugs, redirect-path safety |
| Database tests | `npm run test:db` | Applies every migration to a fresh Postgres, then runs behaviour and security checks as different signed-in users (owner, member, admin, anonymous): RLS, column grants, triggers, abuse limits, cities, free text, details, notifications, realtime |
| Build | `npm run build` | Compiles and prerenders |
| Smoke | `npm run smoke -- <url>` | Against a running site: health, public pages, every app page and listing URL redirects to sign-in, headers, robots, sitemap, manifest, webhook secret |
| CI | `.github/workflows/ci.yml` | All of the above except smoke, on every pull request |

Not covered by automated tests: the browser UI. Chat (realtime between two users), onboarding, listing edit and the public pages were exercised by hand-driven browser scripts against a real Supabase project, but those scripts are not part of the repository.
