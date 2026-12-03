'use server'

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { ModerationRepository } from '@/lib/repositories/moderation.repository'
import { toPage } from '@/lib/repositories/base'
import { NotFoundError, ValidationError } from '@/lib/errors'
import { AdminRepository } from '@/lib/repositories/admin.repository'
import { createAdminClient } from '@/lib/supabase/admin'
import { applySuspension, staffDb } from '@/lib/server/staff'
import { emailMemberAfter } from '@/lib/server/notify'
import { reportOutcomeEmail } from '@/lib/email'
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
// Staff (admins and moderators; access: 'staff', or 'admin' where noted). Two-step verification
// is enforced by defineAction where it is required.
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
    access: 'staff',
    input: Paging.extend({
      status: z.enum(['pending', 'open', 'in_review', 'resolved', 'rejected']).optional(),
      targetType: z.enum(['listing', 'user']).optional(),
      reason: ReportReasonSchema.optional(),
    }).prefault({}),
  },
  async ({ status, targetType, reason, limit, offset }, { db, user }) =>
    toPage(await new AdminRepository(staffDb(db, user)).reports({ status, targetType, reason }, limit, offset), limit)
)

/**
 * Close or reopen a report; records who handled it. When a report is closed for the first time the
 * person who filed it gets an email with the outcome ("we acted" or "nothing to act on"). The
 * internal note is never included, and the reported person is never named.
 */
export const updateReportStatus = defineAction(
  {
    name: 'updateReportStatus',
    access: 'staff',
    input: z.object({ id: Id, status: ReportStatusSchema, notes: OptionalText(1000) }),
  },
  async ({ id, status, notes }, { db, user }) => {
    const client = staffDb(db, user)
    const repo = new ModerationRepository(client)
    const updated = await repo.updateReportStatus(id, status, user.id, notes)
    await new ModerationRepository(db).recordAdminAction(user.id, 'report_status', 'report', id, `${status}${notes ? `: ${notes}` : ''}`)

    if (status === 'resolved' || status === 'rejected') {
      const admin = createAdminClient()
      // Atomic claim: only the first closing stamps the row, so a reopen-and-close never emails twice.
      const { data: claimed } = await admin
        .from('reports')
        .update({ reporter_notified_at: new Date().toISOString() })
        .eq('id', id)
        .is('reporter_notified_at', null)
        .select('reporter_id, target_type')
        .maybeSingle()
      if (claimed) {
        emailMemberAfter(claimed.reporter_id, (to) =>
          reportOutcomeEmail({
            to,
            about: claimed.target_type === 'listing' ? 'listing' : 'person',
            outcome: status === 'resolved' ? 'resolved' : 'dismissed',
          })
        )
      }
    }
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
    access: 'staff',
    input: Paging.extend({
      kind: z.enum(['all', 'tenant', 'owner', 'admin', 'moderator']).default('all'),
      status: z.enum(['all', 'active', 'suspended']).default('all'),
      search: z.string().trim().max(100).optional(),
    }).prefault({}),
  },
  async ({ kind, status, search, limit, offset }, { db }) =>
    toPage(await new AdminRepository(db).members(kind, status, search, limit, offset), limit)
)

/** Listings by state: live, paused, rented, expired (not confirmed in 30 days), deleted ("previous") or hidden by a moderator. */
export const listListings = defineAction(
  {
    name: 'listListings',
    access: 'staff',
    input: Paging.extend({
      status: z.enum(['all', 'live', 'paused', 'rented', 'expired', 'deleted', 'hidden']).default('all'),
      search: z.string().trim().max(100).optional(),
    }).prefault({}),
  },
  async ({ status, search, limit, offset }, { db }) =>
    toPage(await new AdminRepository(db).listings(status, search, limit, offset), limit)
)

/**
 * Suspend or restore an account.
 * Suspending: users.is_active = false (hides their profile and listings, refuses
 * every action and chat message) AND a Supabase Auth ban, so they can't sign in again
 * and their refresh tokens stop working.
 * Nobody can suspend an admin or themselves; moderators can't suspend other moderators.
 */
export const setUserSuspended = defineAction(
  {
    name: 'setUserSuspended',
    access: 'staff',
    input: z.object({ userId: Id, suspended: z.boolean(), note: OptionalText(300) }),
  },
  async ({ userId, suspended, note }, { db, user }) => {
    if (userId === user.id) throw new ValidationError("You can't suspend your own account.")

    const { data: target } = await createAdminClient().from('users').select('role, is_moderator').eq('id', userId).maybeSingle()
    if (!target) throw new NotFoundError('User not found.')
    if (target.role === 'admin') throw new ValidationError('Admin accounts cannot be suspended here.')
    if (target.is_moderator && user.role !== 'admin') throw new ValidationError('Only an admin can suspend a moderator.')

    await applySuspension(userId, suspended)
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
    access: 'staff',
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
