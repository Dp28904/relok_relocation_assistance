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
2. **Apply the migrations**, all of them, in order (`supabase/migrations/001` → `026`):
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
8. **Two-step verification**: dashboard → Authentication → Multi-factor → make sure **TOTP** is enabled (it is by default). Admins and moderators cannot open the admin area without it.
9. **Create the first admin**: sign up normally, then in the SQL editor:
   ```sql
   update public.users set role = 'admin' where email = 'you@your-domain';
   ```
   The first time that person opens `/admin` they are asked to scan a QR code with an authenticator app (Google Authenticator, Authy, 1Password…). Do this on day one, before anyone else needs the admin area. Add more admins the same way; add **moderators** from Admin → Members → Make moderator, no SQL needed.
10. **Leave `private.app_settings.require_staff_mfa` alone.** It is not set on a new project, and the default is ON. Only a development project should have it set to `off` (the demo seed does this).

> **If you are locked out** (lost phone, TOTP not enabled in Supabase): in the SQL editor run `delete from auth.mfa_factors where user_id = (select id from auth.users where email = 'you@your-domain');` to let that admin enrol again. Only if TOTP itself is unavailable, set `REQUIRE_STAFF_MFA=off` in Vercel **and** `insert into private.app_settings values ('require_staff_mfa','off') on conflict (key) do update set value = 'off';`, sign in, fix the cause, then undo both. Both layers must be switched off, which is deliberate.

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
| `CRON_SECRET` | **yes** | `openssl rand -hex 24`. Vercel sends it as `Authorization: Bearer …` to the daily job that pauses listings nobody confirmed for 30 days and sends the reminders (`vercel.json` already schedules it). Without it the job answers 401 and stale listings pile up. |
| `PHONE_TEST_MODE` | no | Development and tests only: `on` accepts the code 123456 without sending an SMS. Ignored on Vercel production |
| `REQUIRE_STAFF_MFA` | no | **Currently off unless set to `on`** (turned off before launch at the owner's request). Set `on` before real users arrive, together with the database setting `require_staff_mfa` = `on` |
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

## 4a. Mobile number verification (required for every member)

After signing up, every member verifies an Indian mobile number before the app opens (`/verify-phone`). The code is
sent and checked by **Supabase Auth**; the number is stored on the account only once the code matches, and copied to
`public.users.phone` by migration 027. Other members never see it.

1. **Supabase → Authentication → Providers → Phone**: turn it on and pick an SMS provider (Twilio, Twilio Verify,
   Vonage, MessageBird or Textlocal) with its keys. Leave "Enable phone signup" as it is: Relok signs people up by
   email and uses the phone only as a second, verified detail.
2. **India: DLT registration.** Telecom rules require the sender ID and the SMS text to be registered on a DLT portal
   (Jio, Airtel, Vodafone Idea…) before SMS reach Indian numbers. Your SMS provider guides you; it takes a few days.
   The message must match the registered template, e.g. `Your Relok code is {{ .Code }}`.
3. **Before SMS works, for testing**: in the same Phone settings, add *test phone numbers* with fixed codes (for example
   `919000099999` → `123456`). No SMS is sent for them.
4. **Development only**: `PHONE_TEST_MODE=on` makes the app accept the code `123456` for any number without sending an
   SMS (the e2e suite uses it). It is ignored on any production server (`lib/test-shortcuts.ts`: only development, Vercel Preview and a local build on http://localhost allow it) and must never be set for real users.

Existing accounts without a verified number are asked for one on their next visit. To change a number: Profile →
Mobile number → Change number (the old number stays until the new one is verified).

## 4b. Paid listings (owner fee), no payment gateway

Owners get their first listing free for 30 days; after that every listing costs **₹49 per 30 days**. People looking for a room, and tenants listing the place they live in, never pay. Owners pay **by UPI straight to your account**; there is no payment provider. The owner sends you the 12-digit UTR and you approve the payment in **Admin → Payments**, which puts the listing live for 30 days.

Everything is behind one database setting, and it is **off** until you turn it on, so you can launch free and start charging later without a release:

```sql
insert into private.app_settings values
  ('upi_id',         'your-upi-id@bank'),     -- where owners pay: use your business (current-account / merchant) UPI ID
  ('upi_payee_name', 'Relok'),                 -- the name owners see in their UPI app
  ('billing',        'on')                     -- 'off' stops charging at once (listings already live stay live)
on conflict (key) do update set value = excluded.value;
-- optional: ('listing_price_paise', '4900'), ('listing_period_days', '30')
```

**Switch it on before real owners arrive.** Listings created while it was off count as the owner's free first listing (the oldest one); later ones will ask for payment when their 30 days end.

**Each working day (5 minutes)**: open Admin → Payments → *Waiting for you*. For each row, find the **UTR** in your bank app or statement for ₹49, then Approve (or Reject with a reason, which is emailed). Faster: download your bank statement as CSV and use **Import bank statement**: it approves every payment whose UTR *and* amount match exactly, and lists the rest (wrong amount, unknown reference). Nothing is ever approved by guesswork. Export the history from the same tab for your accounts.

**Before you charge anyone, check with your bank and your accountant:**
- Collecting business receipts on a *personal* UPI ID can be flagged by banks. Use a current-account or merchant UPI ID.
- GST: registration is only needed above the turnover threshold (about ₹20 lakh a year for services at the time of writing). Below it, no GST is added to ₹49. Above it, ₹49 inclusive leaves about ₹41.5 for you, and you must issue invoices. The emails Relok sends are payment records, **not tax invoices**.
- Keep every payment (the Export CSV button) for income-tax records.
- Some UPI apps limit payment *links* to unverified payees. The screen therefore also shows a QR code and the UPI ID with a Copy button.
- Have the Terms (section 7, "Payments and fees") and your refund position reviewed by a lawyer.

**If an owner says "I paid"**: look for the reference they quote (starts with `RLK-`) in Admin → Payments → All. If their UTR is not in your bank, reject with a note; they can send it again.

**Turning it off** (`billing` = `off`): nobody is asked to pay, pending payments stay on record, and listings waiting for payment can be switched on by their owners again.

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
- [x] `npm run test:db` (286 database checks)
- [x] `npm run build`
- [x] `npm audit --omit=dev` shows 0 vulnerabilities

Things only you can do:
- [ ] Production Supabase project created; secrets rotated (§0)
- [ ] Every migration in `supabase/migrations` applied (001 → 048 at the time of writing); access-token hook enabled; Realtime on; TOTP enabled (Authentication → Multi-factor)
- [ ] SECURITY.md §5 dashboard checklist done (confirm email, CAPTCHA, redirect URLs …)
- [ ] Environment variables set, including the legal details and `CRON_SECRET`
- [ ] **Terms and Privacy reviewed by a lawyer.** They are drafts that follow the DPDP Act and IT Rules but are not legal advice
- [ ] Google and Facebook OAuth apps created (or those buttons hidden)
- [ ] Domain, HTTPS and email sending domain verified
- [ ] Webhook settings inserted (§4)
- [ ] First admin created **and has enrolled their authenticator app** (open `/admin` once). Check that `private.app_settings` has no `require_staff_mfa = 'off'` row
- [ ] After deploying, open Vercel → Cron Jobs and run `listing-freshness` once by hand; it should return `{"paused":…,"reminded":…}`, not 401
- [ ] `npm run smoke -- https://<your-domain>` all PASS
- [ ] Sign up, onboard, post a room with photos, message between two accounts, report and block, delete a test account: by hand, on the live site
- [ ] Uptime monitor and Sentry alerts on
- [ ] A phone in hand: open the site, add it to the home screen, check the offline page

---

## 7. Operations

**Release**: merge to `main` after CI is green. Vercel deploys automatically; run the smoke test afterwards.

**Rollback (app)**: Vercel → Deployments → previous deployment → Promote to Production. Takes seconds.

**Rollback (database)**: migrations are forward-only. To undo one, write a new migration. For data loss, restore from backup (Supabase → Database → Backups; point-in-time recovery on Pro). Test a restore once before you need it.

**Suspend a member**: Admin → Members → Suspend (or from a report). Give a reason: it goes in the admin log, and whoever reviews an appeal sees it. They are signed out on their next request, cannot sign in or send messages, and their listings disappear. The sign-in message offers them a way to **ask for a review** (`/appeal`); it arrives in Admin → Inbox → Appeals, and granting it restores the account and emails them. Aim to answer within two working days: the appeal page promises that.

**Moderators**: Admin → Members → Make moderator. They work Reports, Members, Listings and the Inbox, but see no analytics, cannot export or manage staff. They set up two-step verification on first use. Remove access the same way; it ends at once.

**Stale listings**: nothing to do. A listing nobody confirmed for 30 days is paused by the daily job after a reminder email, and the owner renews it with one tap. Admin → Listings has **Expired** and **Rented** tabs. If the Overview shows many expired listings, the reminder emails are probably not going out: check `RESEND_API_KEY`.

**Reports**: closing a report emails the person who filed it with the outcome. Write the internal note for your team; it is never sent.

**Exports**: Admin → Members / Listings / Reports → Export CSV (admins only, logged). Treat the file as personal data: do not email it around.

**Owners and tenants.** At sign-up people choose "I'm looking for a place", "I live somewhere and need a flatmate" or "I own a place". Owners get a **My places** page with who lives in each place (phone, rent, deposit, notes, agreement end dates), enquiries, saves, and the services they provide. People who are on Relok can be listed as living in a place only if they ask (**I live here**) and the owner confirms, and they decide whether their first name and job are shown to people browsing.

**Daily admin routine** (5 minutes): open Admin → Overview. "Needs attention" lists what is waiting: reports first, then appeals and feedback, suspended accounts, hidden listings and unfinished profiles. Each card opens the matching list already filtered. The Growth, funnel and per-city sections show where to put effort: if "members per listing" is high in a city, recruit owners there; if few people finish their profile, onboarding needs work.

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
