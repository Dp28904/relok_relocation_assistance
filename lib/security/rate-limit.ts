// lib/security/rate-limit.ts
// Server-side rate limiting backed by Postgres (migration 014), so limits hold
// across every server instance and restart. Called with the service role:
// browsers cannot touch the counters.
import 'server-only'
import { createHash } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'
import { RateLimitError } from '@/lib/errors'

export interface RateRule {
  /** e.g. `login:ip:1.2.3.4`. Use key() to build keys containing emails. */
  key: string
  max: number
  windowSeconds: number
  /** Message shown when blocked; {minutes} is replaced. */
  message?: string
}

/** Hashes personal data (emails) so the counters table never stores them in clear text. */
export function key(prefix: string, value: string): string {
  return `${prefix}:${createHash('sha256').update(value.trim().toLowerCase()).digest('hex').slice(0, 32)}`
}

let warned = false
function limiterUnavailable(error: unknown) {
  // Fail open: a limiter outage must not lock every user out of sign-in.
  // Supabase Auth's own rate limits and CAPTCHA still apply.
  if (!warned) {
    console.error('[rate-limit] limiter unavailable, allowing request:', error)
    warned = true
  }
}

async function call(rule: RateRule, increment: boolean) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    limiterUnavailable('SUPABASE_SERVICE_ROLE_KEY is not set')
    return { allowed: true, retryAfter: 0 }
  }
  const { data, error } = await createAdminClient().rpc('rate_limit_hit', {
    p_key: rule.key,
    p_max: rule.max,
    p_window_seconds: rule.windowSeconds,
    p_increment: increment,
  })
  if (error) {
    limiterUnavailable(error.message)
    return { allowed: true, retryAfter: 0 }
  }
  const row = Array.isArray(data) ? data[0] : data
  return { allowed: row?.allowed !== false, retryAfter: Number(row?.retry_after_seconds ?? 0) }
}

function blocked(rule: RateRule, retryAfter: number): never {
  const minutes = Math.max(1, Math.ceil(retryAfter / 60))
  const message = (rule.message ?? 'Too many attempts. Please try again in {minutes} minute(s).').replace(
    '{minutes}',
    String(minutes)
  )
  throw new RateLimitError(message, retryAfter)
}

/** Counts one hit against every rule (in parallel); throws if any is over its limit. */
export async function enforce(...rules: RateRule[]) {
  const results = await Promise.all(rules.map((r) => call(r, true)))
  results.forEach((res, i) => {
    if (!res.allowed) blocked(rules[i], res.retryAfter)
  })
}

/** Throws if the rule is already at its limit, without counting a hit. */
export async function check(rule: RateRule) {
  const res = await call(rule, false)
  if (!res.allowed) blocked(rule, res.retryAfter)
}

/**
 * Counts a hit and returns whether it is within the limit. Unlike enforce(),
 * it never throws: for "at most once per 15 minutes" style throttles.
 */
export async function tryHit(rule: RateRule): Promise<boolean> {
  return (await call(rule, true)).allowed
}

/** Counts a hit without throwing (e.g. record a failed login after the fact). */
export async function record(rule: RateRule) {
  await call(rule, true)
}

export async function reset(ruleKey: string) {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return
  const { error } = await createAdminClient().rpc('rate_limit_clear', { p_key: ruleKey })
  if (error) limiterUnavailable(error.message)
}
