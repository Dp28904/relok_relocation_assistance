# Deploying Relok

A step-by-step guide to going live, and what to do when something goes wrong. Do the steps in order. Everything marked **dashboard** cannot be done from code.

Recommended setup: **Vercel (Mumbai, `bom1`) + Supabase (Mumbai)**. About $45/month for a public launch. Self-hosting with the Dockerfile is in §8.

---

## 0. Before you start

- [ ] **Create a separate production Supabase project.** Never launch on the development project: it has public demo accounts (`*@relok.test`) and was used for testing.
- [ ] **Rotate any key that has been shared in chat, email or a ticket.** The development project's database password and secret key were pasted into a conversation; treat them as exposed. Reset them in Supabase → Project Settings → Database / API Keys.
- [ ] Never run `scripts/seed-demo.sh` against production. Its passwords are public.
- [ ] Domain name ready, and a transactional email provider (Resend) if you want message emails and branded auth emails.

---

## 1. Database (Supabase production project)

1. **Create the project** in the Mumbai region (`ap-south-1`) on the Pro plan (daily backups, leaked-password protection).
2. **Apply the migrations**, all of them, in order (`supabase/migrations/001` → `022`):
   ```bash
   # Supabase CLI
   supabase link --project-ref <ref>
   supabase db push
   ```
   or paste each file into the SQL editor in order. Never edit a migration that was applied; add a new numbered file.
3. **Enable the access-token hook** (dashboard → Authentication → Hooks → Custom Access Token → `public.custom_access_token_hook`). This is a speed setting as well as a security one: without it every signed-in request spends one extra database query reading the role and suspension state, and suspensions are only caught by the database policies and the app shell.
4. **Authentication settings**: work through the checklist in [SECURITY.md §5](SECURITY.md) (confirm email, password rules, CAPTCHA, sessions, JWT keys, redirect URLs).
5. **Providers**: enable Email. For Google and Facebook, create the OAuth apps and paste their client IDs and secrets; the redirect URI to register with each is shown in the Supabase provider page.
6. **URL configuration**: Site URL = `https://<your-domain>`; Redirect URLs = `https://<your-domain>/**` only.
7. **Realtime** must be on for the project (migration 020 adds `messages` to the publication).
8. **Create the first admin**: sign up normally, then in the SQL editor:
   ```sql
   update public.users set role = 'admin' where email = 'you@your-domain';
   ```

---

## 2. Environment variables

Set these in Vercel → Project → Settings → Environment Variables (Production). The full annotated list is in `.env.example`.

| Variable | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | The publishable (anon) key |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | The secret key. Server only. **Never** `NEXT_PUBLIC_` |
| `NEXT_PUBLIC_SITE_URL` | yes | `https://<your-domain>`, no trailing slash. Must be https in production |
| `TRUSTED_PROXY_HOPS` | yes | `1` on Vercel |
| `WEBHOOK_SECRET` | for email | `openssl rand -hex 24` |
| `RESEND_API_KEY`, `EMAIL_FROM` | for email | Verify your sending domain in Resend first |
| `SENTRY_DSN`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ENVIRONMENT` | recommended | Free tier is enough to start |
| `SENTRY_AUTH_TOKEN` | optional | Uploads source maps at build time |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | recommended | Only together with CAPTCHA enabled in Supabase |
| `NEXT_PUBLIC_COMPANY_NAME`, `…_COMPANY_ADDRESS`, `…_SUPPORT_EMAIL`, `…_SAFETY_EMAIL`, `…_GRIEVANCE_OFFICER`, `…_GRIEVANCE_EMAIL` | **yes, before launch** | Shown on Terms, Privacy and Contact. The Grievance Officer must be a real named person (IT Rules, 2021) |

`NEXT_PUBLIC_*` values are baked into the browser bundle at build time, so changing one means redeploying.

The app **refuses to start in production** if a required variable is missing, the site URL is not https, or the service-role key is absent. That is intentional. The error names the variable.

---

## 3. Deploy the app

1. Import the GitHub repo into Vercel. Framework: Next.js. Node 22.
2. The **function region is `bom1` (Mumbai)**, set in `vercel.json`, the same region as the database. Keep them together. This matters more for speed than anything else on this page: a US region adds about 200 ms to every database call.
3. Deploy. Add your domain and enable HTTPS (automatic on Vercel).
4. Check it:
   ```bash
   npm run smoke -- https://<your-domain>
   ```
   Every line should say PASS.

---

## 4. Turn on message emails

The database sends a webhook to the app when a message is inserted; the app emails the recipient (at most once per conversation per 15 minutes, never to opted-out or suspended members). Run once in the production SQL editor, with your real values:

```sql
insert into private.app_settings (key, value) values
  ('app_url', 'https://<your-domain>'),
  ('webhook_secret', '<the same value as WEBHOOK_SECRET>')
on conflict (key) do update set value = excluded.value;
```

Test: send a message between two real accounts, then check Resend → Logs. Until `RESEND_API_KEY` is set the app logs "not sent" and works normally.

---

## 5. Monitoring

- **Uptime**: point UptimeRobot or Better Stack at `https://<your-domain>/api/health?deep=1` every minute. It returns 200 `{"status":"ok","dbMs":…}` or 503 when the database is unreachable.
- **Errors**: Sentry receives server and browser errors without user data, cookies, headers or request bodies. Add an alert for new issues.
- **Database**: Supabase → Reports. Watch connections, CPU and storage. Upgrade the compute size before CPU stays above 70%.
- **Abuse**: Supabase → Auth logs (sign-up and sign-in spikes) and the admin Reports queue.

---

## 6. Pre-launch checklist

Code and automated checks (all green at the time this was written):
- [x] `npm run typecheck`, `npm run lint`, `npm test`
- [x] `npm run test:db` (80 database checks)
- [x] `npm run build`
- [x] `npm audit --omit=dev` shows 0 vulnerabilities

Things only you can do:
- [ ] Production Supabase project created; secrets rotated (§0)
- [ ] All 23 migrations applied; access-token hook enabled; Realtime on
- [ ] SECURITY.md §5 dashboard checklist done (confirm email, CAPTCHA, redirect URLs …)
- [ ] Environment variables set, including the legal details
- [ ] **Terms and Privacy reviewed by a lawyer.** They are drafts that follow the DPDP Act and IT Rules but are not legal advice
- [ ] Google and Facebook OAuth apps created (or those buttons hidden)
- [ ] Domain, HTTPS and email sending domain verified
- [ ] Webhook settings inserted (§4)
- [ ] First admin created
- [ ] `npm run smoke -- https://<your-domain>` all PASS
- [ ] Sign up, onboard, post a room with photos, message between two accounts, report and block, delete a test account: by hand, on the live site
- [ ] Uptime monitor and Sentry alerts on
- [ ] A phone in hand: open the site, add it to the home screen, check the offline page

---

## 7. Operations

**Release**: merge to `main` after CI is green. Vercel deploys automatically; run the smoke test afterwards.

**Rollback (app)**: Vercel → Deployments → previous deployment → Promote to Production. Takes seconds.

**Rollback (database)**: migrations are forward-only. To undo one, write a new migration. For data loss, restore from backup (Supabase → Database → Backups; point-in-time recovery on Pro). Test a restore once before you need it.

**Suspend a member**: Admin → Members → Suspend (or from a report). You can add a reason, which goes in the admin log. They are signed out on their next request and cannot sign in again.

**Owners and tenants.** At sign-up people choose "I'm looking for a place", "I live somewhere and need a flatmate" or "I own a place". Owners get a **My places** page with who lives in each place (phone, rent, deposit, notes, agreement end dates), enquiries, saves, and the services they provide. People who are on Relok can be listed as living in a place only if they ask (**I live here**) and the owner confirms, and they decide whether their first name and job are shown to people browsing.

**Daily admin routine** (5 minutes): open Admin → Overview. "Needs attention" lists what is waiting: reports first, then suspended accounts, hidden listings and unfinished profiles. Each card opens the matching list already filtered. The Growth, funnel and per-city sections show where to put effort: if "members per listing" is high in a city, recruit owners there; if few people finish their profile, onboarding needs work.

**Delete a member's data on request**: they can do it themselves in Profile → Delete my account. If they cannot sign in, delete them in Supabase → Authentication → Users; the data cascades.

**Rotate the secret key**: create the new key in Supabase, update `SUPABASE_SERVICE_ROLE_KEY` in Vercel, redeploy, then revoke the old key.

**Change the schema**: new numbered file in `supabase/migrations`, run `npm run test:db`, apply to staging, then production, then `DATABASE_URL=… npm run db:types` and commit the regenerated types.

**Open a new city**: `lib/cities.ts` plus a migration for the CHECK constraints (copy 016).

---

## 8. Self-hosting with Docker (alternative)

```bash
docker build \
  --build-arg NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co \
  --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon> \
  --build-arg NEXT_PUBLIC_SITE_URL=https://<your-domain> \
  -t relok .
docker run -d --name relok -p 3000:3000 --memory=512m --restart=unless-stopped \
  -e SUPABASE_SERVICE_ROLE_KEY=<secret> -e NEXT_PUBLIC_SITE_URL=https://<your-domain> \
  -e WEBHOOK_SECRET=<…> -e TRUSTED_PROXY_HOPS=1 relok
```

Put Caddy or nginx in front for HTTPS. The image has a `HEALTHCHECK` on `/api/health`. 1 vCPU and 512 MB–1 GB handles a small production load. Run the app with `node server.js` (the standalone output), not `next start`.

---

## 9. Costs at launch (approximate)

| Item | Monthly |
|---|---|
| Vercel Pro | $20 |
| Supabase Pro | $25 |
| Resend | free up to 3,000 emails |
| Sentry, Cloudflare Turnstile, uptime monitor | free tiers |
| Domain | about ₹800–1,000 per year |

A free-tier setup (Vercel Hobby + Supabase Free) is fine for a **private beta** with friends. Vercel Hobby is not for commercial use, and Supabase Free pauses after a week without activity and has no backups.
