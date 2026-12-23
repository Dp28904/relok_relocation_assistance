// lib/auth.ts
import 'server-only'
import { createClient } from '@/lib/supabase/server'
import type { Db } from '@/lib/server/action'
import { UnauthorizedError, ForbiddenError } from '@/lib/errors'
import { staffMfaRequired } from '@/lib/staff-mfa'

export interface AuthUser {
  id: string
  email?: string
  /** From the Custom Access Token Hook (migration 014). Undefined if the hook is off. */
  role?: 'tenant' | 'owner' | 'broker' | 'admin'
  /** false = suspended. Undefined if the hook is off. */
  active?: boolean
  /** true = moderator (handles reports, listings and appeals; no analytics, exports or staff management). */
  moderator?: boolean
  /** Authentication methods in this session, newest first (e.g. password, oauth, recovery). */
  amr: { method: string; timestamp: number }[]
  /** 'aal2' when the session passed multi-factor authentication. */
  aal?: string
  /** The verified mobile number ("919876543210"), or undefined. Supabase only puts a number in the token once it is confirmed. */
  phone?: string
}

export const SUSPENDED_MESSAGE = 'This account is suspended. Contact safety@relok.in if you think this is a mistake.'

/**
 * Signed-in user from the session JWT, or null.
 *
 * getClaims() verifies the JWT signature locally when the project uses
 * asymmetric signing keys (no network call). On legacy HS256 projects it falls
 * back to the Auth server, so it is never slower than getUser().
 */
export async function getAuthUser(db?: Db): Promise<AuthUser | null> {
  const supabase = db ?? (await createClient())
  const { data, error } = await supabase.auth.getClaims()
  const c = data?.claims
  if (error || !c?.sub) return null

  const amr = Array.isArray(c.amr)
    ? (c.amr as (string | { method: string; timestamp: number })[]).map((e) =>
        typeof e === 'string' ? { method: e, timestamp: 0 } : e
      )
    : []

  const user: AuthUser = {
    id: c.sub,
    email: c.email as string | undefined,
    role: c.user_role,
    active: typeof c.user_active === 'boolean' ? c.user_active : undefined,
    moderator: typeof c.user_mod === 'boolean' ? c.user_mod : undefined,
    amr,
    aal: c.aal,
    phone: typeof c.phone === 'string' && c.phone ? c.phone : undefined,
  }

  // Without the Custom Access Token hook the token has no role/status.
  // Read them from the database (one small query) so admin-only and
  // suspension checks never silently pass.
  if (user.role === undefined || user.active === undefined || user.moderator === undefined) {
    const { data: row, error: rowError } = await supabase
      .from('users')
      .select('role, is_active, is_moderator')
      .eq('id', user.id)
      .maybeSingle()
    // Not knowing is not the same as "active": a failed read must not let a suspended account through.
    if (rowError) throw rowError
    user.role = row?.role ?? 'tenant'
    user.active = row?.is_active ?? true
    user.moderator = row?.is_moderator ?? false
  }

  return user
}

/** Role is always filled in by getAuthUser (from the token or the database). */
export async function isAdmin(_db: Db, user: AuthUser): Promise<boolean> {
  return user.role === 'admin'
}

/** Admins and moderators: the people who work the moderation queue. */
export function isStaff(user: AuthUser): boolean {
  return user.role === 'admin' || user.moderator === true
}

/**
 * True when this session still has to pass two-step verification before staff pages and actions open.
 * The database enforces the same rule on its own (is_admin() / is_staff() need an aal2 session), so
 * switching this off in the app alone never opens anything up.
 */
export function staffNeedsMfa(user: AuthUser): boolean {
  return staffMfaRequired() && user.aal !== 'aal2'
}

/** For server components and route handlers. Server actions use defineAction instead. */
export async function requireAuth(): Promise<AuthUser> {
  const user = await getAuthUser()
  if (!user) throw new UnauthorizedError()
  if (user.active === false) throw new ForbiddenError(SUSPENDED_MESSAGE)
  return user
}

/** For server components (e.g. the /admin page). */
export async function requireAdmin(): Promise<AuthUser> {
  const supabase = await createClient()
  const user = await getAuthUser(supabase)
  if (!user) throw new UnauthorizedError()
  if (user.active === false) throw new ForbiddenError(SUSPENDED_MESSAGE)
  if (!(await isAdmin(supabase, user))) throw new ForbiddenError('Admin access required.')
  return user
}
