// lib/env.ts
// Checks configuration once, when the server starts (see instrumentation.ts).
// A missing or malformed value in production stops the deploy with a clear
// message, instead of failing later for the first real user.
import { z } from 'zod'

const url = (name: string) => z.string().url(`${name} must be a full URL, e.g. https://example.com`)

const base = z.object({
  NEXT_PUBLIC_SUPABASE_URL: url('NEXT_PUBLIC_SUPABASE_URL'),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20, 'NEXT_PUBLIC_SUPABASE_ANON_KEY is missing'),
  NEXT_PUBLIC_SITE_URL: url('NEXT_PUBLIC_SITE_URL'),
  // Optional everywhere
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional(),
  RELOCATION_LEADS_EMAIL: z.string().optional(),
  TRUSTED_PROXY_HOPS: z.string().regex(/^\d+$/, 'TRUSTED_PROXY_HOPS must be a number').optional(),
  SENTRY_DSN: z.string().url().optional().or(z.literal('')),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  WEBHOOK_SECRET: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  REQUIRE_STAFF_MFA: z.enum(['on', 'off']).optional(),
  PHONE_TEST_MODE: z.enum(['on', 'off']).optional(),
})

const production = base.extend({
  // Required in production: without these, rate limits, admin actions and emails silently degrade.
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20, 'SUPABASE_SERVICE_ROLE_KEY is missing'),
  NEXT_PUBLIC_SITE_URL: z
    .string()
    .url()
    .refine((v) => v.startsWith('https://'), 'NEXT_PUBLIC_SITE_URL must use https:// in production'),
})

export interface EnvReport {
  ok: boolean
  errors: string[]
  warnings: string[]
}

export function checkEnv(env: NodeJS.ProcessEnv = process.env, isProduction = env.NODE_ENV === 'production'): EnvReport {
  const parsed = (isProduction ? production : base).safeParse(env)
  const errors = parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`)

  const warnings: string[] = []
  if (isProduction) {
    if (!env.SENTRY_DSN) warnings.push('SENTRY_DSN is not set: errors will not be reported.')
    if (!env.RESEND_API_KEY) warnings.push('RESEND_API_KEY is not set: users will not get email notifications.')
    if (!env.WEBHOOK_SECRET) warnings.push('WEBHOOK_SECRET is not set: message notifications are disabled.')
    if (!env.CRON_SECRET || env.CRON_SECRET.length < 16) warnings.push('CRON_SECRET is missing or short: the daily job that pauses stale listings and sends reminders will not run.')
    if (env.REQUIRE_STAFF_MFA !== 'on') warnings.push('REQUIRE_STAFF_MFA is not "on": admins and moderators can use the admin area with a password alone.')
    if (env.PHONE_TEST_MODE === 'on') warnings.push(env.VERCEL_ENV === 'production' ? 'PHONE_TEST_MODE=on is IGNORED on the production deployment: mobile numbers are verified by SMS.' : 'PHONE_TEST_MODE=on: mobile numbers are accepted with the code 123456 and no SMS is sent. Never use this with real users.')
    if (!env.NEXT_PUBLIC_TURNSTILE_SITE_KEY) warnings.push('CAPTCHA is off (NEXT_PUBLIC_TURNSTILE_SITE_KEY is empty).')
  }
  return { ok: errors.length === 0, errors, warnings }
}
