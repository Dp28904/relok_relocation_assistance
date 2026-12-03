# Relok: Codebase Overview

Relok is a roommate and room-listing marketplace. It launches in **Ahmedabad and Gandhinagar (Gujarat)** only. This file explains how the code is organised so you can find things and change them safely. For running and deploying, see [README.md](../README.md) and [DEPLOYMENT.md](DEPLOYMENT.md).

## 1. What the product does

| Capability | Where it lives |
|---|---|
| Browse rooms (private room, shared room, flat, house, PG, hostel, co-living) and people looking for a flatmate | `features/marketplace` |
| Roommate matches with an explainable score | `features/matches`, `lib/matching/score.ts` |
| Post a room: free-text details, unlimited photos by area | `features/post` |
| Edit, pause or delete your listing; manage its photos | `features/post/components/EditListingForm.tsx`, `features/profile/ListingManageBar.tsx` |
| Real-time chat between members, with report and block | `features/chats` |
| Profile, living preferences, account export and deletion | `features/profile`, `features/onboarding` |
| Choose tenant or owner at sign-up; owners get "My places": who lives in each place, agreements ending, rent collected, enquiries, services | `features/onboarding`, `features/places`, migration 023 |
| Tenants share the place they live in; people browsing see who lives there (only those who agreed) | `features/post`, `app/(app)/rooms/[id]` |
| Admin dashboard (admins only): overview and analytics, reports, members by type, listings by state, audit log | `features/admin`, `lib/repositories/admin.repository.ts`, migration 022 |
| Terms, Privacy, Contact, Safety centre | `app/(legal)` |
| Email notification for new messages | `app/api/webhooks/message`, `lib/email.ts` |

## 2. Tech stack

| Layer | Technology |
|---|---|
| Language | TypeScript (strict) and SQL |
| Framework | Next.js 16 (App Router, Server Actions, `proxy.ts`), React 19 |
| Styling | Tailwind CSS v4 design tokens (`app/globals.css`), Lucide icons |
| Backend | Supabase: Postgres 17, Auth, Storage, Realtime |
| Server logic | Server Actions guarded by `defineAction`; no separate API server |
| Validation | Zod 4 (`lib/validators`) |
| Monitoring | Sentry (optional), `/api/health` |
| Tests | Vitest (unit), plain SQL suites for the database (`supabase/tests`) |

Only Ahmedabad and Gandhinagar exist. `lib/cities.ts` is the single list; the database enforces the same list (migration 016).

## 3. Folder structure

```
app/
  layout.tsx, page.tsx        Root layout, landing page
  (auth)/                     login, signup, welcome, forgot/reset password
  (app)/                      Signed-in app inside AppShell
    home/ matches/ chats/ post/ places/ profile/ services/ admin/
    rooms/[id]/ rooms/[id]/edit/ roommates/[id]/
  (legal)/                    terms, privacy, contact, safety
  onboarding/                 First-run setup (two steps)
  offline/                    Shown by the service worker when offline
  auth/callback, auth/signout Route handlers
  api/health                  Liveness and DB check
  api/webhooks/message        Database → email, secret-protected
  robots.ts, sitemap.ts, opengraph-image.tsx
proxy.ts                      Runs before every request: session refresh, default-deny guard
instrumentation.ts            Startup: env validation, Sentry
actions/                      Server Actions, the backend API (see API_REFERENCE.md)
features/<name>/              UI + hooks for one feature
components/                   Shared UI (ui, layout, common, auth, legal, public, pwa)
lib/
  server/action.ts            defineAction: the guard every endpoint goes through
  repositories/               One class per table group, typed
  mappers/                    DB rows → UI shapes
  validators/                 Zod schemas
  types/database.ts           Generated from the live schema (npm run db:types)
  types/rows.ts               Shapes of the joined queries
  supabase/                   browser, server, admin (service role), proxy helper
  security/                   rate limiting, client IP
  cities.ts, listing-options.ts, slug.ts, format.ts, email.ts, env.ts, legal.ts
supabase/migrations/          001 → 023, run in order
supabase/tests/               Database behaviour and security tests
tests/                        Unit tests
scripts/                      seed-demo.sh, gen-db-types.sh, smoke.mjs
.github/                      CI workflow, Dependabot
```

Work on one feature happens almost entirely inside `features/<name>/` and its action file. Code used by several features lives in `components/` or `lib/`.

## 4. How a request flows

```
Page (server component)  →  client View + hook  →  Server Action
                                                       │ defineAction:
                                                       │ 1. Zod-validate input
                                                       │ 2. one Supabase client
                                                       │ 3. access: public / user / admin
                                                       │ 4. suspension check
                                                       │ 5. rate limit
                                                       │ 6. handler → repository → Postgres (RLS)
                                                       │ 7. errors mapped to { success, error, code }
```

Chat is the exception: the browser talks to Supabase directly (reads, inserts and the realtime subscription), and Row Level Security decides what each person can do. Message limits (length, 30 per minute, blocks) are enforced by the database.

Every action returns `{ success: true, data }` or `{ success: false, error, code }`. Clients never see raw database errors.

## 5. Access control

1. `proxy.ts` (→ `lib/supabase/middleware.ts`) refreshes the session and redirects signed-out visitors to `/login?next=…`. Public paths are an explicit allow-list; everything else is denied. Signed-in people are kept off `/` and the sign-in pages.
2. Suspended accounts are signed out on every request (the access-token hook puts `user_active` in the token) and cannot sign in again.
3. `/admin` and every admin action check the role again on the server.
4. Row Level Security and column-level grants protect the data even if the app code is bypassed.

Details: [SECURITY.md](SECURITY.md).

## 6. User journey

1. Landing → **Sign up** (email, Google or Facebook; 18+ and Terms consent) → verify email.
2. **Onboarding**: name, city, optional details; then optional living habits and budget. Only answers given are saved.
3. **Explore** rooms and people, **Matches**, **Post a room**, **Messages**, **Profile**.
4. Signed-out visitors see only the landing page, the sign-in and sign-up pages, and the legal pages. Everything else, including every listing and profile, needs a sign-in. A signed-in person who opens `/` or a sign-in page is sent to their home (`/admin` for admins, `/home` otherwise).

## 7. Data per feature

| Feature | Source |
|---|---|
| Explore | `getMarketplaceData`: listings, roommates and saved ids in one call |
| Matches | `searchRoommates` + `lib/matching/score.ts` (rule-based; `null` means "No score") |
| Post / edit | `createProperty`, `addPropertyImages`, `updateProperty`, `deletePropertyImage`, `reorderPropertyImages`; photos are resized in the browser and uploaded straight to Storage |
| Chats | Browser Supabase client + realtime on `messages` (`features/chats/hooks/useChat.ts`) |
| Profile | `getProfileOverview` (profile, listings, saved rooms, blocked people and email setting in one request), `saveProfileBundle` |
| Onboarding | `saveProfileBundle` |
| Account | `exportMyData`, `deleteMyAccount`, notification settings (`actions/account.actions.ts`) |
| Admin | `listReports`, `updateReportStatus`, user and listing moderation |

## 8. Database

Migrations run in order. Highlights:

| Migration | Contents |
|---|---|
| 001–005 | Enums, tables, indexes, triggers |
| 006–007 | Row Level Security, storage buckets |
| 008–013 | Functions, users RLS, chat fixes, listing and conversation functions |
| 014 | Security hardening: abuse triggers, rate-limit table and function |
| 015 | Moderation visibility |
| 016 | Cities limited to Ahmedabad and Gandhinagar |
| 017 | Free-text listings, photo gallery with categories |
| 018 | `properties.details` (kind, layout, occupancy, bills, nearby places …) |
| 019 | Email notification settings and the message trigger |
| 020 | Realtime publication for `messages` |
| 021 | Listing photos and avatars can be listed only by signed-in members |
| 022 | Admin analytics: `admin_dashboard()`, `admin_list_users()`, `admin_list_listings()` and the append-only `admin_audit` log |
| 023 | Account type switch, the residents register (`property_residents`), consent-based "who lives here", "I live here" requests and `owner_overview()` |

Listings are soft-deleted (`status = 'deleted'`). After any migration, regenerate types: `DATABASE_URL=… npm run db:types`.

## 9. Common tasks

- **New screen:** add `app/(app)/<name>/page.tsx`, a `features/<name>/` folder, and an entry in `components/layout/navConfig.ts`.
- **New backend operation:** add a `defineAction` in `actions/` with a Zod schema and a repository method. A new table needs a migration with RLS and a test in `supabase/tests`.
- **New city:** add it to `lib/cities.ts` and to the CHECK constraints in a new migration (see 016).
- **New listing option:** add it to `lib/listing-options.ts` (single source for the form, the card tags and the validator).
- **Before pushing:** `npm run check && npm run test:db && npm run build`.

## 10. Further reading

- [API_REFERENCE.md](API_REFERENCE.md): every endpoint, its validation and limits
- [SECURITY.md](SECURITY.md): protections and what to configure
- [DEPLOYMENT.md](DEPLOYMENT.md): going live, runbook, rollback
- [ARCHITECTURE_AND_DEPLOYMENT.md](ARCHITECTURE_AND_DEPLOYMENT.md): design review and the path from monolith to services
