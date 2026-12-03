'use server'

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { ModerationRepository } from '@/lib/repositories/moderation.repository'
import { toPage } from '@/lib/repositories/base'
import { NotFoundError, ValidationError } from '@/lib/errors'
import { AdminRepository } from '@/lib/repositories/admin.repository'
import { createAdminClient } from '@/lib/supabase/admin'
import { invalidateViewer } from '@/lib/viewer'
import { Id, OptionalText, Paging } from '@/lib/validators/common'
import { ReportReasonSchema, ReportStatusSchema } from '@/lib/validators/schemas'

// ---------------------------------------------------------------------------
// User-facing
// ---------------------------------------------------------------------------

/**
 * Report a listing or a user. 1 query.
 * A second report on the same target while the first is open returns
 * "already reported" (unique index, migration 013) instead of a duplicate row.
 * For users, targetId is the auth user id.
 */
export const reportContent = defineAction(
  {
    name: 'reportContent',
    input: z.object({
      targetType: z.enum(['listing', 'user']),
      targetId: Id,
      reason: ReportReasonSchema,
      description: OptionalText(1000),
    }),
  },
  async ({ targetType, targetId, reason, description }, { db, user }) => {
    if (targetType === 'user' && targetId === user.id) {
      throw new ValidationError("You can't report yourself.")
    }
    await new ModerationRepository(db).createReport({
      reporter_id: user.id,
      target_type: targetType,
      target_id: targetId,
      reason,
      description,
    })
    return null
  }
)

/** Block a user (idempotent). Blocked users can't start or continue a chat with you. */
export const blockUser = defineAction(
  { name: 'blockUser', input: z.object({ userId: Id }) },
  async ({ userId }, { db, user }) => {
    if (userId === user.id) throw new ValidationError("You can't block yourself.")
    await new ModerationRepository(db).block(user.id, userId)
    return null
  }
)

export const unblockUser = defineAction(
  { name: 'unblockUser', input: z.object({ userId: Id }) },
  async ({ userId }, { db, user }) => {
    await new ModerationRepository(db).unblock(user.id, userId)
    return null
  }
)

// ---------------------------------------------------------------------------
// Admin (every action below requires access: 'admin')
// ---------------------------------------------------------------------------

/**
 * Every number and chart on the dashboard in ONE request: members by type, listings by state,
 * reports by status and reason, engagement, per-city supply and demand, 30-day trends,
 * the sign-up funnel and the latest admin actions.
 */
export const getAdminDashboard = defineAction(
  { name: 'getAdminDashboard', access: 'admin', input: z.void() },
  async (_input, { db }) => new AdminRepository(db).dashboard()
)

/** Moderation queue with names, filtered by status, what was reported and why. 'pending' = open + in review. */
export const listReports = defineAction(
  {
    name: 'listReports',
    access: 'admin',
    input: Paging.extend({
      status: z.enum(['pending', 'open', 'in_review', 'resolved', 'rejected']).optional(),
      targetType: z.enum(['listing', 'user']).optional(),
      reason: ReportReasonSchema.optional(),
    }).prefault({}),
  },
  async ({ status, targetType, reason, limit, offset }, { db }) =>
    toPage(await new AdminRepository(db).reports({ status, targetType, reason }, limit, offset), limit)
)

/** Close or reopen a report; records which admin handled it. */
export const updateReportStatus = defineAction(
  {
    name: 'updateReportStatus',
    access: 'admin',
    input: z.object({ id: Id, status: ReportStatusSchema, notes: OptionalText(1000) }),
  },
  async ({ id, status, notes }, { db, user }) => {
    const repo = new ModerationRepository(db)
    const updated = await repo.updateReportStatus(id, status, user.id, notes)
    await repo.recordAdminAction(user.id, 'report_status', 'report', id, `${status}${notes ? `: ${notes}` : ''}`)
    return updated
  }
)

/**
 * Members grouped the way an admin thinks about them: tenants, owners, admins, suspended.
 * An owner is anyone with the owner role or a listing that isn't deleted; everyone else is a tenant.
 */
export const listUsers = defineAction(
  {
    name: 'listUsers',
    access: 'admin',
    input: Paging.extend({
      kind: z.enum(['all', 'tenant', 'owner', 'admin']).default('all'),
      status: z.enum(['all', 'active', 'suspended']).default('all'),
      search: z.string().trim().max(100).optional(),
    }).prefault({}),
  },
  async ({ kind, status, search, limit, offset }, { db }) =>
    toPage(await new AdminRepository(db).members(kind, status, search, limit, offset), limit)
)

/** Listings by state: live, paused, deleted ("previous") or hidden by a moderator. */
export const listListings = defineAction(
  {
    name: 'listListings',
    access: 'admin',
    input: Paging.extend({
      status: z.enum(['all', 'live', 'paused', 'deleted', 'hidden']).default('all'),
      search: z.string().trim().max(100).optional(),
    }).prefault({}),
  },
  async ({ status, search, limit, offset }, { db }) =>
    toPage(await new AdminRepository(db).listings(status, search, limit, offset), limit)
)

/**
 * Suspend or restore an account.
 * Suspending: users.is_active = false (hides their profile and listings, refuses
 * every action) AND a Supabase Auth ban, so they can't sign in again and their
 * refresh tokens stop working. Admins can't be suspended, and you can't suspend yourself.
 */
export const setUserSuspended = defineAction(
  {
    name: 'setUserSuspended',
    access: 'admin',
    input: z.object({ userId: Id, suspended: z.boolean(), note: OptionalText(300) }),
  },
  async ({ userId, suspended, note }, { db, user }) => {
    if (userId === user.id) throw new ValidationError("You can't suspend your own account.")

    const { data: target } = await db.from('users').select('role').eq('id', userId).maybeSingle()
    if (!target) throw new NotFoundError('User not found.')
    if (target.role === 'admin') throw new ValidationError('Admin accounts cannot be suspended here.')

    const admin = createAdminClient()
    const { error: dbError } = await admin.from('users').update({ is_active: !suspended }).eq('id', userId)
    if (dbError) throw dbError

    const { error: authError } = await admin.auth.admin.updateUserById(userId, {
      ban_duration: suspended ? '876000h' : 'none', // ~100 years, or lift the ban
    })
    if (authError) throw authError
    invalidateViewer(userId) // the shell of that member's open tabs must notice
    await new ModerationRepository(db).recordAdminAction(user.id, suspended ? 'suspend_user' : 'restore_user', 'user', userId, note)

    return { userId, suspended }
  }
)

/**
 * Hide or show a listing for everyone except its owner and admins.
 * Uses a separate flag from the owner's own pause, so owners can't undo it.
 */
export const setListingHidden = defineAction(
  {
    name: 'setListingHidden',
    access: 'admin',
    input: z.object({ listingId: Id, hidden: z.boolean(), note: OptionalText(300) }),
  },
  async ({ listingId, hidden, note }, { db, user }) => {
    const admin = createAdminClient()
    const { data, error } = await admin
      .from('properties')
      .update({ moderation_hidden: hidden, moderation_note: hidden ? note ?? null : null })
      .eq('id', listingId)
      .select('id')
      .maybeSingle()
    if (error) throw error
    if (!data) throw new NotFoundError('Listing not found.')
    await new ModerationRepository(db).recordAdminAction(user.id, hidden ? 'hide_listing' : 'show_listing', 'listing', listingId, note)
    return { listingId, hidden }
  }
)
