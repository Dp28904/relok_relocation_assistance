// lib/server/action.ts
// The one place that handles what every server action needs:
//   1. validate input with Zod (before any network call)
//   2. create ONE Supabase client for the whole request
//   3. check access: 'public' | 'user' | 'admin', and block suspended accounts
//   4. apply rate limits (optional, per action)
//   5. run the handler with { db, user }
//   6. turn any thrown error into { success: false, error, code }
//      without leaking database internals to the browser
//
// Usage (in a 'use server' file):
//   export const deleteProperty = defineAction(
//     { name: 'deleteProperty', input: z.object({ id: Id }) },
//     async ({ id }, { db, user }) => { ... return result }
//   )

import 'server-only'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getAuthUser, isAdmin, isStaff, staffNeedsMfa, SUSPENDED_MESSAGE, type AuthUser } from '@/lib/auth'
import { getClientIp } from '@/lib/security/client-ip'
import { enforce, type RateRule } from '@/lib/security/rate-limit'
import { AppError, ForbiddenError, UnauthorizedError, type ErrorCode } from '@/lib/errors'
import type { ActionResult } from '@/types'

export type Db = Awaited<ReturnType<typeof createClient>>

export const PHONE_REQUIRED_MESSAGE = 'Verify your mobile number to continue.'

/** 'staff' = admins and moderators; 'admin' = admins only. Both need two-step verification where it is required. */
type Access = 'public' | 'user' | 'staff' | 'admin'

/** Lets actions whose input is optional (NoInput, `.optional()`, `.default()`) be called with no argument. */
type ActionArgs<S extends z.ZodTypeAny> = undefined extends z.input<S>
  ? [input?: z.input<S>]
  : [input: z.input<S>]

export interface ActionContext<A extends Access> {
  db: Db
  user: A extends 'public' ? AuthUser | null : AuthUser
}

export function defineAction<S extends z.ZodTypeAny, R, A extends Access = 'user'>(
  options: {
    name: string
    input: S
    access?: A
    /**
     * Rate-limit rules checked after validation and auth, before the handler.
     * Gets the parsed input, the user (if any) and the caller's IP.
     */
    rateLimit?: (input: z.output<S>, ctx: { user: AuthUser | null; ip: string }) => RateRule[]
    /**
     * 'before' (default): count the hit and refuse BEFORE running the handler. Use for anything that writes.
     * 'alongside': count the hit in parallel with the handler and discard the result if the limit is
     * exceeded. For read-only handlers only: it protects against scraping without adding a round trip.
     */
    rateLimitMode?: 'before' | 'alongside'
    /**
     * Signed-in members must have verified their mobile number before they can use the app. Actions needed
     * before that (onboarding, the verification itself, account export and deletion) pass 'optional'.
     */
    phone?: 'required' | 'optional'
  },
  handler: (input: z.output<S>, ctx: ActionContext<A>) => Promise<R>
): (...args: ActionArgs<S>) => Promise<ActionResult<R>> {
  const access = options.access ?? 'user'

  return async (...args: ActionArgs<S>) => {
    const raw = args[0]
    try {
      const input = options.input.parse(raw)
      const db = await createClient()

      let user: AuthUser | null = null
      if (access !== 'public') {
        user = await getAuthUser(db)
        if (!user) throw new UnauthorizedError()
        // Suspended accounts (users.is_active = false) can't call anything.
        if (user.active === false) throw new ForbiddenError(SUSPENDED_MESSAGE)
        if (access === 'admin' && !(await isAdmin(db, user))) {
          throw new ForbiddenError('Admin access required.')
        }
        if (access === 'staff' && !isStaff(user)) {
          throw new ForbiddenError('Staff access required.')
        }
        if ((access === 'admin' || access === 'staff') && staffNeedsMfa(user)) {
          throw new ForbiddenError('Two-step verification is required. Open the Admin page to verify.')
        }
        if (!user.phone && options.phone !== 'optional') {
          throw new ForbiddenError(PHONE_REQUIRED_MESSAGE)
        }
      }

      const rules = options.rateLimit ? options.rateLimit(input, { user, ip: await getClientIp() }) : []
      const ctx = { db, user } as ActionContext<A>

      let data: R
      if (rules.length > 0 && options.rateLimitMode === 'alongside') {
        // If the limiter throws, Promise.all rejects and the handler's result is dropped.
        ;[, data] = await Promise.all([enforce(...rules), handler(input, ctx)])
      } else {
        if (rules.length > 0) await enforce(...rules)
        data = await handler(input, ctx)
      }
      return { success: true, data }
    } catch (error) {
      return toActionError(error, options.name)
    }
  }
}

// ---------------------------------------------------------------------------
// Error mapping
// ---------------------------------------------------------------------------

// Postgres / PostgREST codes → message safe to show a user.
const DB_ERRORS: Record<string, { code: ErrorCode; message: string }> = {
  '23505': { code: 'CONFLICT', message: 'This already exists.' },
  '23503': { code: 'NOT_FOUND', message: 'A related record no longer exists.' },
  '23514': { code: 'VALIDATION', message: 'Some values are outside the allowed range.' },
  '23502': { code: 'VALIDATION', message: 'A required value is missing.' },
  '22P02': { code: 'VALIDATION', message: 'Invalid identifier or value.' },
  '22001': { code: 'VALIDATION', message: 'A value is too long.' },
  '42501': { code: 'FORBIDDEN', message: "You don't have permission to do that." },
  PGRST116: { code: 'NOT_FOUND', message: 'Not found.' },
}

/** The fields we read from an unknown thrown value (Supabase, Postgres and Next.js errors). */
interface ErrorLike {
  digest?: string
  code?: string
  status?: number
  message?: string
  name?: string
  __isAuthError?: boolean
}

function toActionError(error: unknown, name: string): { success: false; error: string; code: ErrorCode } {
  const e = (error ?? {}) as ErrorLike

  // Let Next.js redirect()/notFound() propagate.
  if (typeof e?.digest === 'string' && e.digest.startsWith('NEXT_')) throw error

  if (error instanceof z.ZodError) {
    const issue = error.issues[0]
    const field = issue.path.join('.')
    return { success: false, code: 'VALIDATION', error: field ? `${field}: ${issue.message}` : issue.message }
  }

  if (error instanceof AppError) {
    return { success: false, code: error.code, error: error.message }
  }

  // Supabase Auth errors carry user-facing messages ("Invalid login credentials").
  if (e?.__isAuthError || e?.name?.startsWith?.('Auth')) {
    if (e.status === 429) {
      return { success: false, code: 'RATE_LIMITED', error: 'Too many attempts. Please wait a minute and try again.' }
    }
    return { success: false, code: e.status === 401 ? 'UNAUTHORIZED' : 'VALIDATION', error: e.message ?? 'Authentication failed.' }
  }

  // RAISE EXCEPTION in our SQL functions (code P0001) is written for users.
  if (e?.code === 'P0001' && e.message) {
    return { success: false, code: 'VALIDATION', error: e.message }
  }

  const mapped = e?.code ? DB_ERRORS[e.code] : undefined
  if (mapped) {
    if (mapped.code !== 'NOT_FOUND' && mapped.code !== 'CONFLICT') {
      console.warn(`[action:${name}]`, e.code, e.message)
    }
    return { success: false, code: mapped.code, error: mapped.message }
  }

  console.error(`[action:${name}]`, error)
  return { success: false, code: 'INTERNAL', error: 'Something went wrong. Please try again.' }
}
