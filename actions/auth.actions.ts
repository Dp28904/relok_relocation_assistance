'use server'

import { z } from 'zod'
import { defineAction, type Db } from '@/lib/server/action'
import { SafePath } from '@/lib/validators/common'
import { ForbiddenError, ValidationError } from '@/lib/errors'
import { SUSPENDED_MESSAGE } from '@/lib/auth'
import { homeFor } from '@/lib/home'
import { check, key, record, reset, type RateRule } from '@/lib/security/rate-limit'
import {
  SignUpSchema,
  SignInSchema,
  ResetPasswordSchema,
  UpdatePasswordSchema,
} from '@/lib/validators/schemas'

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'

const callbackUrl = (next?: string) =>
  `${SITE_URL}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ''}`

// ---------------------------------------------------------------------------
// Rate limits
// IP limits slow down bots; per-email limits stop credential stuffing on one
// account and "email bombing" (flooding a victim's inbox with sign-up or
// reset emails). Emails are hashed before they reach the counters table.
// ---------------------------------------------------------------------------
const MIN = 60
const HOUR = 60 * 60

const failedLogins = (email: string): RateRule => ({
  key: key('login-fail', email),
  max: 5,
  windowSeconds: 15 * MIN,
  message:
    'Too many failed sign-in attempts for this account. Try again in {minutes} minute(s), or reset your password.',
})

/**
 * Sign up. 1 Auth round trip + parallel limiter checks.
 * users + profiles rows are created by the on_auth_user_created trigger.
 */
export const signUpWithEmail = defineAction(
  {
    name: 'signUpWithEmail',
    input: SignUpSchema,
    access: 'public',
    rateLimit: ({ email }, { ip }) => [
      { key: `signup:ip:${ip}`, max: 5, windowSeconds: HOUR },
      { key: key('signup:email', email), max: 3, windowSeconds: HOUR },
    ],
  },
  async (data, { db }) => {
    const { data: auth, error } = await db.auth.signUp({
      email: data.email,
      password: data.password,
      options: {
        data: { full_name: data.full_name, city: data.city, locality: data.locality },
        emailRedirectTo: callbackUrl(),
        captchaToken: data.captchaToken,
      },
    })

    // Don't reveal that an address is already registered. With email
    // confirmation on, Supabase already hides it; with it off, it returns
    // "user_already_exists". Answer both the same way.
    if (error?.code === 'user_already_exists' || error?.code === 'email_exists') {
      return { needsVerification: true }
    }
    if (error) throw error

    return { needsVerification: !auth.session }
  }
)

/**
 * Sign in.
 * - 20 attempts / 5 min per IP.
 * - 5 failed attempts / 15 min per account, then locked for the rest of the
 *   window (checked before contacting Supabase, so a locked account costs no
 *   Auth call). A successful sign-in clears the counter.
 * - One error message for "no such user" and "wrong password".
 */
export const signInWithEmail = defineAction(
  {
    name: 'signInWithEmail',
    input: SignInSchema,
    access: 'public',
    rateLimit: (_input, { ip }) => [{ key: `login:ip:${ip}`, max: 20, windowSeconds: 5 * MIN }],
  },
  async (data, { db }) => {
    await check(failedLogins(data.email))

    const { data: auth, error } = await db.auth.signInWithPassword({
      email: data.email,
      password: data.password,
      options: { captchaToken: data.captchaToken },
    })

    if (error) {
      // Suspended accounts are banned in Supabase Auth (setUserSuspended).
      if (error.code === 'user_banned') throw new ForbiddenError(SUSPENDED_MESSAGE)
      if (error.code === 'invalid_credentials' || (!error.code && error.status === 400)) {
        await record(failedLogins(data.email))
        throw new ValidationError('Incorrect email or password.')
      }
      throw error // rate limits, unconfirmed email, captcha failures keep their messages
    }

    await reset(failedLogins(data.email).key)

    // Second gate for accounts suspended without an Auth ban (e.g. set
    // directly in the database): end the new session immediately.
    const status = await getAccountStatus(db, auth.user.id)
    if (!status.active) {
      await db.auth.signOut({ scope: 'local' })
      throw new ForbiddenError(SUSPENDED_MESSAGE)
    }

    return {
      needsOnboarding: !status.onboarded && status.role === 'tenant',
      isAdmin: status.role === 'admin',
      /** Where this person lands: /admin, /places (owners) or /home. */
      home: homeFor(status.role),
    }
  }
)

/** Account role, suspension and onboarding state in one query. */
async function getAccountStatus(db: Db, userId: string) {
  const { data } = await db
    .from('users')
    .select('role, is_active, profiles(onboarded_at)')
    .eq('id', userId)
    .maybeSingle()
  const profile = Array.isArray(data?.profiles) ? data.profiles[0] : data?.profiles
  return {
    active: data?.is_active !== false,
    role: (data?.role ?? 'tenant') as string,
    onboarded: !!profile?.onboarded_at,
  }
}

const OAuthInput = z.object({ provider: z.enum(['google', 'facebook']), next: SafePath.optional() })

// Which social providers are switched on in Supabase. Cached for a minute so
// it costs at most one small request per minute, not one per click.
let providerCache: { at: number; enabled: Record<string, boolean> } | null = null

async function isProviderEnabled(provider: string): Promise<boolean> {
  if (!providerCache || Date.now() - providerCache.at > 60_000) {
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, {
        headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! },
        cache: 'no-store',
      })
      const settings = await res.json()
      providerCache = { at: Date.now(), enabled: settings.external ?? {} }
    } catch {
      return true // can't tell; let Supabase decide
    }
  }
  return providerCache.enabled[provider] === true
}

async function oauthUrl(db: Db, provider: 'google' | 'facebook', next?: string) {
  // Without this check a disabled provider sends the user to a raw Supabase
  // error page ("Unsupported provider: provider is not enabled").
  if (!(await isProviderEnabled(provider))) {
    const name = provider === 'google' ? 'Google' : 'Facebook'
    throw new ValidationError(`${name} sign-in isn't available yet. Please use email for now.`)
  }

  // Builds the provider URL locally and stores the PKCE verifier cookie that
  // /auth/callback needs. PKCE binds the returned code to this browser, so a
  // code intercepted elsewhere can't be redeemed.
  const { data, error } = await db.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo: callbackUrl(next),
      ...(provider === 'google' && { queryParams: { access_type: 'offline', prompt: 'consent' } }),
    },
  })
  if (error) throw error
  return { url: data.url as string }
}

/** One endpoint for every social provider. The provider is validated against a fixed list. */
export const signInWithProvider = defineAction(
  {
    name: 'signInWithProvider',
    input: OAuthInput,
    access: 'public',
    rateLimit: (_input, { ip }) => [{ key: `oauth:ip:${ip}`, max: 30, windowSeconds: 5 * MIN }],
  },
  async ({ provider, next }, { db }) => oauthUrl(db, provider, next)
)

/** Sign out of this device only (the SDK default would sign out every device). */
export const signOut = defineAction(
  { name: 'signOut', input: z.void(), access: 'public' },
  async (_input, { db }) => {
    const { error } = await db.auth.signOut({ scope: 'local' })
    if (error) throw error
    return null
  }
)

/**
 * Always answers the same way for a well-formed email, so the form can't be
 * used to discover registered addresses. 5 requests / hour per IP and
 * 3 / hour per email.
 */
export const requestPasswordReset = defineAction(
  {
    name: 'requestPasswordReset',
    input: ResetPasswordSchema,
    access: 'public',
    rateLimit: ({ email }, { ip }) => [
      { key: `reset:ip:${ip}`, max: 5, windowSeconds: HOUR },
      { key: key('reset:email', email), max: 3, windowSeconds: HOUR },
    ],
  },
  async (data, { db }) => {
    const { error } = await db.auth.resetPasswordForEmail(data.email, {
      redirectTo: callbackUrl('/reset-password'),
      captchaToken: data.captchaToken,
    })
    if (error?.status === 429 || error?.code === 'captcha_failed') throw error
    if (error) console.warn('[action:requestPasswordReset]', error.code ?? error.message)
    return { message: 'If an account exists for that email, a reset link is on its way.' }
  }
)

/** A session that came from a password-reset email link within the last 15 minutes. */
function isRecentRecovery(amr: { method: string; timestamp: number }[]) {
  const recovery = amr.find((e) => e.method === 'recovery' || e.method === 'otp')
  return !!recovery && Date.now() / 1000 - recovery.timestamp < 15 * MIN
}

/**
 * Change password.
 * - From a reset link (recovery session ≤ 15 min old): no current password needed.
 * - Otherwise the current password is required, so a hijacked session or an
 *   unlocked laptop can't be used to take over the account.
 * - Afterwards every other session (other phones, laptops) is signed out.
 */
export const updatePassword = defineAction(
  {
    name: 'updatePassword',
    phone: 'optional',
    input: UpdatePasswordSchema,
    rateLimit: (_input, { user }) => [{ key: `pwchange:user:${user!.id}`, max: 5, windowSeconds: HOUR }],
  },
  async (data, { db, user }) => {
    if (!isRecentRecovery(user.amr)) {
      if (!data.currentPassword || !user.email) {
        throw new ValidationError('Enter your current password.')
      }
      const { error } = await db.auth.signInWithPassword({
        email: user.email,
        password: data.currentPassword,
        options: { captchaToken: data.captchaToken },
      })
      if (error) {
        // Only a wrong password is a wrong password: a CAPTCHA, rate-limit or network problem says so itself.
        if (error.code !== 'invalid_credentials' && (error.code || error.status !== 400)) throw error
        await record(failedLogins(user.email))
        throw new ValidationError('Current password is incorrect.')
      }
    }

    const { error } = await db.auth.updateUser({ password: data.password })
    if (error) throw error

    const { error: signOutError } = await db.auth.signOut({ scope: 'others' })
    if (signOutError) console.warn('[action:updatePassword] could not end other sessions', signOutError.message)

    return { message: 'Password updated. You have been signed out on other devices.' }
  }
)
