# Relok: Architecture Review, Target Structure and Deployment Plan

For the Relok dev team. Covers whether the codebase is production-ready, what the data-path audit found and fixed, the recommended folder structure (a modular monolith that can later be split into services), and a lightweight deployment plan.

Reviewed 2 December 2026, against Next.js 16.2, React 19, supabase-js 2.110.

---

## 1. Is it production-grade?

**For a launch in Gandhinagar (Ahmedabad is open as well): yes, once the configuration steps in DEPLOYMENT.md are done.** The shape (feature folders, server actions, repositories, Row Level Security) was sound from the start; the gaps that remained were in typing, tests, operations and a few screens, and those are now closed.

| Area | State | Notes |
|---|---|---|
| Folder structure | Good | Feature folders + actions + repositories. Module boundaries are by convention, not enforced (see §4). |
| Security | Strong | RLS and column grants, abuse triggers, rate limits, CSP and headers, suspension, CAPTCHA-ready. See SECURITY.md. |
| Data correctness | Good | Typed end to end from generated database types. |
| Latency / round trips | Good | See §2.1. First load of Explore, Matches and Profile still happens in the browser (§3.1). |
| Placeholder data | None | Invented ages, scores and chat details were removed; missing data shows as missing. |
| Tests | Yes | 169 unit tests, 286 database checks, and a browser regression suite for every role (`npm run e2e`, about 140 checks). |
| CI | Yes | `.github/workflows/ci.yml`: types, lint, tests, build, database, dependency audit. |
| Monitoring | Ready | Sentry (set `SENTRY_DSN`), `/api/health` for uptime checks, startup config validation. |
| Legal | Drafts | Terms, Privacy, consent and data rights are built; a lawyer must review the text. |

---

---|---|
| Folder structure | Good base | Feature folders + actions + repositories. Module boundaries aren't enforced (see §4). |
| Security (RLS) | Fixed | `users` had no RLS (fixed in 011). Other tables have policies. |
| Data correctness | Fixed | Several saves and reads silently failed (see §2.2). |
| Latency / round trips | Fixed for core loops | See §2.1. Next step: server-side data loading (§3.1). |
| Type safety | Weak | Repositories cast the Supabase client to `any`. |
| Placeholder data | Weak | Hard-coded ages, match scores (92/95) and stock avatars in places. |
| Tests | None | No unit, integration or end-to-end tests. |
| CI | None | No automatic lint/type/build check on pull requests. |
| Monitoring | None | Errors only go to `console.error`. |

To call it production-grade, the minimum is: §3.1–3.3 done, a CI check, an error tracker (e.g. Sentry free tier), and tests on scoring, mappers and the auth flow.

---

## 2. Data-path audit (done)

### 2.1 Round trips: before and after

"Round trip" here means one network hop to Supabase (database or Auth) or one browser → server request.

| Flow | Before | After |
|---|---|---|
| Every page request (middleware auth check) | 1 call to the Supabase Auth server (`getUser`) | 0: JWT verified locally with `getClaims` (needs asymmetric signing keys, see §6) |
| Auth check inside each server action | 1 Auth server call per action | 0, and shared across the request via `React.cache` |
| Marketplace, 20 listings | 22 HTTP requests (2 search actions + 1 "is saved?" per card). Next.js runs a client's server actions one at a time, so these were serial. ~44 Auth/DB hops. | 1 HTTP request; 3 parallel queries + 1 batched lister lookup |
| Profile page load | Auth call + 3 sequential queries (profile → preferences → rules) | 1 query with embeds |
| User menu (every app page) | Profile loaded twice on mount | Once |
| Profile / onboarding save | 3 HTTP requests, ~8 sequential hops | 1 HTTP request, 1 write + 2 parallel upserts |
| Chats list | Auth call + participants query + conversations query + **1 profile query per conversation, awaited one by one**; all messages of all conversations | Local session + 2 queries; latest 50 messages per conversation |
| Roommate search | Every profile in the city, all columns, including the viewer | 50 newest, only the columns the card uses, viewer excluded |
| Bookmark a listing | Re-rendered the whole marketplace (`revalidatePath`) | No re-render; the card updates optimistically |

### 2.2 Bugs found and fixed in the same paths

| Bug | Effect | Fix |
|---|---|---|
| Preferences upsert had no `onConflict` | The second save of preferences failed with a duplicate-key error | `onConflict: 'profile_id'` |
| `house_rules.profile_id` not unique | Each save added a row; with 2+ rows the read failed, so rules never loaded | Migration 012: dedupe and add a unique constraint |
| `user_preferences` readable only by its owner | Every match card showed default budget/diet/smoking | Migration 012: signed-in users can read preferences |
| One-to-one embeds read as arrays (`prefs?.[0]`) | Preferences always undefined | `one()` helper in `lib/mappers` |
| Marketplace query selected `*` only | Listings never showed real photos or the lister's name | Images and amenities embedded; listers batch-loaded |
| Amenities hard-coded | Every listing showed the same 5 amenities | Real amenities from `property_amenities` (policy added in 012) |
| Realtime echoed your own message | Every sent message appeared twice | Realtime ignores your own inserts |
| Profile edit sent `city: 'Bengaluru'` | Saving the profile reset everyone's city | Removed |
| `conversations.last_message_at` never set | Chats couldn't be sorted by recent activity | Trigger in 012 |
| Mapping code copied three times | Marketplace, matches and chats disagreed on defaults | One mapper in `lib/mappers/index.ts`, run on the server |

### 2.3 Dependency cleanup (done)

Removed unused packages: `vite`, `@vitejs/plugin-react`, `@tailwindcss/vite`, `express`, `@google/genai`, `dotenv`, `tsx`, `esbuild`, `lucide-react`, `motion`, `@vis.gl/react-google-maps`, `@types/express`, `@types/google.maps`. Moved `eslint` to dev dependencies. Removed the Vite `index.html` and `bun.lock`; npm is now the only package manager. `npm run lint` was calling `next lint`, which Next 16 removed; it now runs `eslint .`.

---

## 3. Remaining work, by impact

### 3.1 Load data on the server, not in `useEffect` (biggest remaining latency win)
Today every page renders an empty shell, hydrates, and only then calls a server action. That's one full extra browser → server hop plus a loading spinner on every navigation. Make `page.tsx` async, call the module's server function directly, and pass the result to the client component as `initialData`:

```tsx
// app/(app)/home/page.tsx
export default async function HomePage({ searchParams }) {
  const { city = 'Ahmedabad' } = await searchParams
  const data = await getMarketplaceData(city)   // runs on the server, same region as the DB
  return <MarketplaceView initial={data} />
}
```

### 3.2 Generated database types: done
`lib/types/database.ts` is generated from the live schema (`npm run db:types`); repositories and actions are typed and there are no `any` casts left in the app code.

### 3.3 Duplicates and dead code: done
Removed: the old intent screens, legacy `app/app/*` redirects, unused providers and components, the Vite-era service worker (replaced by a minimal offline fallback), the static data files and the old onboarding and chat implementations.

### 3.4 Remaining ideas, none blocking
- ~~Browser end-to-end tests~~: done, `npm run e2e` (puppeteer-core, every role; see e2e/README.md). Real sign-up with a
  confirmation email and the Google/Facebook buttons are not automated (they need a real inbox and provider accounts).
- ~~"Load more" on Explore~~: done. Search, room type and rent limit are applied by the database and "Show more" adds
  30 rows at a time (up to 150). Matches still loads its first 50 people.
- Approximate listing locations until the owner replies.
- ~~MFA for admin accounts, and an audit log~~: done (migration 024).

---

## 4. Target folder structure: modular monolith

> **Done so far (2 Dec 2026):** the shared layer every module will use already exists: `defineAction`, the repository base, services, mappers, common validators, `useServerData` / `useAction`, and `components/common`. It currently lives in `lib/`, `hooks/` and `components/common/`; those become `shared/` when modules move. See `API_REFERENCE.md` §3.

One Next.js app, one deployment, one database. The code is split into **modules that own their data**, so any module can later become a separate service without rewriting its callers.

```
relok/
├── app/                          Routing only. Pages are thin and call module APIs.
│   ├── (auth)/ (app)/ admin/ api/ …
│
├── modules/
│   ├── identity/                 auth, users table, roles
│   ├── profiles/                 profiles, user_preferences, house_rules, onboarding
│   ├── listings/                 properties, images, amenities, favorites, post wizard
│   ├── matching/                 compatibility scoring, roommate search
│   ├── messaging/                conversations, messages, realtime
│   └── moderation/               reports, blocks, admin queue
│       ├── ui/                   'use client' components + hooks for this module
│       ├── server/
│       │   ├── actions.ts        'use server' entry points: auth → validate → service
│       │   ├── service.ts        business rules
│       │   └── repository.ts     the ONLY code that queries this module's tables
│       ├── contracts.ts          Zod schemas + DTO types (the module's public shapes)
│       └── index.ts              public server API for other modules
│
├── shared/
│   ├── ui/                       Button, Card, Input, AppShell, layout
│   └── lib/                      supabase clients, auth guard, errors, utils
│
├── supabase/migrations/          one folder; file names prefixed by module, e.g. 013_listings_….sql
├── proxy.ts
├── Dockerfile                    only if self-hosting
└── next.config.ts
```

### Rules (these keep it maintainable for a small team)
1. **A module owns its tables.** Only `modules/<x>/server/repository.ts` queries them.
2. **Modules talk through `index.ts` only.** `listings` needs lister names, so it calls `profiles.getSummaries(userIds)`. It never joins the `profiles` table itself. Enforce this with ESLint:
   ```js
   // eslint.config.mjs
   rules: {
     'no-restricted-imports': ['error', { patterns: [
       { group: ['@/modules/*/server/*', '@/modules/*/ui/*'],
         message: 'Import another module only through its index.ts (server) or its ui/ exports from the same module.' }
     ]}]
   }
   ```
3. **Actions and module APIs return DTOs from `contracts.ts`**, never raw database rows.
4. **`app/` holds no logic.** A page loads data through a module API and renders that module's UI.
5. **One module per pull request** when migrating, so reviews stay small.

### Mapping from today's folders
| Today | Target |
|---|---|
| `features/auth`, `actions/auth.actions.ts` | `modules/identity` |
| `features/profile`, `features/onboarding`, profile parts of `profile.actions.ts` | `modules/profiles` |
| `features/marketplace`, `features/post`, `actions/property.actions.ts`, `actions/marketplace.actions.ts` | `modules/listings` |
| `features/matches`, `searchRoommates` | `modules/matching` |
| `features/chats` | `modules/messaging` |
| `features/admin`, `features/reporting`, report actions in `profile.actions.ts` | `modules/moderation` |
| `components/ui`, `components/layout`, `components/providers` | `shared/ui` |
| `lib/supabase`, `lib/auth.ts`, `lib/errors.ts`, `lib/utils/dates.ts` | `shared/lib` |
| `lib/repositories/*.repository.ts` | each module's `server/repository.ts` |

Suggested order: `moderation` (smallest) → `messaging` → `matching` → `profiles` → `listings` → `identity`. Use `git mv` so file history is kept.

### Splitting off a service later
Because callers only use `modules/<x>/index.ts` and `contracts.ts`:
1. Move `modules/messaging/server/*` into its own small service (Node or a Supabase Edge Function).
2. Replace the body of `modules/messaging/index.ts` with HTTP calls to that service, using the same `contracts.ts` types.
3. Callers don't change. The tables already belong to that module alone, so the data can move with it.

Likely first candidates: **messaging** (realtime load grows with users) and **matching** (scoring gets CPU-heavy once it becomes a real model). Don't split anything until one module's load or release cadence actually needs it.

---

## 5. Deployment plan: lightweight

No Kubernetes, no docker-compose, no YAML. Supabase hosts Postgres, Auth, Storage and Realtime, so the only thing you run is one Next.js process.

### Option A (recommended): Vercel + Supabase
- **Servers to manage:** none. **Docker files:** none. **YAML:** none.
- Connect the GitHub repo in Vercel and set the environment variables listed in DEPLOYMENT.md. Every push to `main` deploys; every PR gets a preview URL.
- **Put the functions in the same region as the database.** This matters more than anything else on this page. If Supabase is in Mumbai (`ap-south-1`) and the functions run in the default US region, every query crosses the planet (~200 ms each). Set Vercel → Project → Settings → Functions → Region to **Mumbai (bom1)**.
- Cost: Hobby is free for non-commercial use; Pro is $20/user/month.

### Option B: one container (VPS, Cloud Run, Railway, Render, Fly.io)
- Uses the `Dockerfile` in the repo: 3 stages, Node 22 Alpine, Next.js `standalone` output, non-root user.
- Measured on the standalone build: server bundle **38 MB**; memory **~100 MB idle, ~113 MB after 40 page requests**. That was without live database traffic, so budget **512 MB** (the Dockerfile caps the V8 heap at 384 MB).
- Sizing: **1 vCPU / 512 MB–1 GB** handles a small production load. Cloud Run or Fly can scale to zero when idle.
- On a plain VPS, put **Caddy** in front for automatic HTTPS: one binary, one 2-line `Caddyfile` (`relok.in { reverse_proxy localhost:3000 }`).
- `NEXT_PUBLIC_*` values must be passed as `--build-arg` at build time because they're baked into the browser bundle. `SUPABASE_SERVICE_ROLE_KEY` is passed at runtime only.

```bash
docker build \
  --build-arg NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co \
  --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY=… \
  --build-arg NEXT_PUBLIC_SITE_URL=https://relok.in \
  -t relok .   # optional: NEXT_PUBLIC_SENTRY_DSN, NEXT_PUBLIC_TURNSTILE_SITE_KEY
docker run -d -p 3000:3000 --memory=512m --restart=unless-stopped \
  -e SUPABASE_SERVICE_ROLE_KEY=… relok
```

### Environments
| Env | App | Database |
|---|---|---|
| Local | `npm run dev` | Supabase project "relok-dev" (free tier) or `supabase start` |
| Preview / staging | Vercel preview per PR | Supabase "relok-staging" (free tier) |
| Production | Vercel `main` or one container | Supabase "relok-prod" (Pro, for daily backups) |

### Database migrations
- Apply with `supabase db push` (Supabase CLI) against staging first, then prod.
- Never edit a migration that has been applied. Add a new numbered file.
- Every new table needs `ENABLE ROW LEVEL SECURITY` and its policies in the same file.

### CI
`.github/workflows/ci.yml` runs on every pull request and push to `main`: type-check, lint, unit tests, production build, all migrations plus the database tests against a Postgres 17 service, and `npm audit` for production dependencies. Dependabot opens weekly update PRs. After each deploy run `npm run smoke -- https://your-domain`.

---

## 6. Supabase settings these changes rely on

1. **JWT signing keys:** in Supabase → Project Settings → JWT Keys, migrate to asymmetric keys (ES256/RS256) if the project still uses the legacy HS256 secret. Without this, `getClaims()` still works but falls back to an Auth server call, so the middleware saving disappears.
2. **Redirect URLs:** `http://localhost:3000/**` and `https://<your-domain>/**`.
3. **Apply every migration** in `supabase/migrations`, in order (001 → 048 at the time of writing; always the full folder).
4. **Realtime:** enable Realtime on the `messages` table (Database → Replication) if it isn't on already.

One trade-off to know: `getClaims()` trusts the JWT until it expires (1 hour by default). A user who is banned or signs out on another device keeps access until their token expires. If that's not acceptable for an action, call `supabase.auth.getUser()` there instead.
