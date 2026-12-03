# Relok

A roommate and room-listing marketplace for **Gandhinagar** (all 30 sectors and the areas around it), with Ahmedabad open too. Members browse rooms, get explainable roommate matches, post listings with unlimited photos, and chat in real time.

Next.js 16 (App Router, Server Actions) · React 19 · TypeScript · Tailwind v4 · Supabase (Postgres, Auth, Storage, Realtime)

## Run it locally

You need Node 22 (`nvm use`) and a Supabase project. Use a **development** project, not production.

```bash
cp .env.example .env.local        # fill in the Supabase URL, anon key and service-role key
npm install
# apply supabase/migrations/001 … 026 in order (SQL editor, or `supabase db push`)
npm run dev                       # http://localhost:3000
```

Optional: load demo accounts and sample listings into the **development** project only.

```bash
DATABASE_URL='postgresql://postgres:<password>@db.<ref>.supabase.co:5432/postgres' ./scripts/seed-demo.sh
```

This creates one account per role (`admin@relok.test`, `tenant@relok.test`, `owner@relok.test`, `suspended@relok.test`, …) with public passwords listed at the top of the script. Never run it against production.

Make yourself an admin in the SQL editor: `update public.users set role = 'admin' where email = 'you@example.com';`

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run check` | Type-check, lint and unit tests |
| `npm test` | Unit tests only |
| `npm run test:db` | Applies all migrations to a throwaway local Postgres and runs the database tests (needs PostgreSQL 15+ installed) |
| `npm run build` | Production build |
| `npm run smoke -- <url>` | Post-deploy checks against a running site |
| `npm run e2e` | Browser regression suite for every role, API attacks and performance budgets, against a running dev or staging server ([e2e/README.md](e2e/README.md)) |
| `npm run db:types` | Regenerate `lib/types/database.ts` after a migration (needs `DATABASE_URL`) |

CI (`.github/workflows/ci.yml`) runs the checks, the build and the database tests on every pull request.

## Project layout

```
app/            Routes: (auth) sign-in, (app) signed-in pages, (legal), onboarding, api
actions/        Server actions: the backend API, all wrapped in defineAction
features/       UI and hooks, one folder per feature (admin, chats, places, post, ...)
components/     Shared UI: ui, layout, common, auth, legal, pwa
lib/            Server guard, repositories, validators, types, Supabase clients
hooks/ types/   Shared React hooks and type declarations
supabase/       migrations/ (001-026), tests/ (SQL suite), seed data
scripts/        gen-db-types.sh, seed-demo.sh, smoke.mjs
tests/          Vitest unit tests
e2e/            Browser regression suite (puppeteer-core), see e2e/README.md
public/         Icons, manifest, service worker
docs/           All documentation (below)
.github/        CI and Dependabot
```

Files that stay at the root because Next.js, TypeScript or the hosts expect them there: `next.config.ts`, `proxy.ts`, `instrumentation*.ts`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs`, `vitest.config.ts`, `Dockerfile`, `vercel.json`, `.env.example`, `package.json`.

## Documentation (in `docs/`)

| File | Read it for |
|---|---|
| [CODEBASE_OVERVIEW.md](docs/CODEBASE_OVERVIEW.md) | How the code is organised and how a request flows |
| [API_REFERENCE.md](docs/API_REFERENCE.md) | Every endpoint: access, validation, limits |
| [SECURITY.md](docs/SECURITY.md) | Protections, and the Supabase settings that must be on |
| [DEPLOYMENT.md](docs/DEPLOYMENT.md) | Going live, monitoring, runbook, rollback |
| [ARCHITECTURE_AND_DEPLOYMENT.md](docs/ARCHITECTURE_AND_DEPLOYMENT.md) | Design review and the path from monolith to services |

## Rules that keep this maintainable

- Every backend operation goes through `defineAction` (`lib/server/action.ts`). Do not write a server action without it.
- Only repositories (`lib/repositories`) query tables. Types come from `lib/types/database.ts`; do not cast the client to `any`.
- A new table needs Row Level Security and a test in `supabase/tests` in the same migration.
- Cities, listing options and legal details each have one source file (`lib/cities.ts`, `lib/listing-options.ts`, `lib/legal.ts`).
- Secrets never go in `NEXT_PUBLIC_*` variables or in git.
