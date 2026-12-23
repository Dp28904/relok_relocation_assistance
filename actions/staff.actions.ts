'use server'

import { z } from 'zod'
import { updateTag } from 'next/cache'
import { defineAction } from '@/lib/server/action'
import { ModerationRepository } from '@/lib/repositories/moderation.repository'
import { toPage } from '@/lib/repositories/base'
import { ConflictError, NotFoundError, ValidationError } from '@/lib/errors'
import { createAdminClient } from '@/lib/supabase/admin'
import { applySuspension } from '@/lib/server/staff'
import { emailMemberAfter } from '@/lib/server/notify'
import { appealDecisionEmail } from '@/lib/email'
import { invalidateViewer } from '@/lib/viewer'
import { fetchAll } from '@/lib/utils/fetch-all'
import { enabledFeatures, FEATURES } from '@/lib/features'
import { toCsv, type Cell } from '@/lib/utils/csv'
import { Id, NoInput, OptionalText, Paging } from '@/lib/validators/common'
import type { AdminAppeal, AdminFeedback } from '@/lib/types/admin'

// ---------------------------------------------------------------------------
// Counters for the tabs a moderator sees (admins get the same numbers from the dashboard)
// ---------------------------------------------------------------------------

export const getStaffCounts = defineAction(
  { name: 'getStaffCounts', access: 'staff', input: NoInput },
  async () => {
    const admin = createAdminClient()
    const head = { count: 'exact' as const, head: true }
    const [reports, appeals, feedback] = await Promise.all([
      admin.from('reports').select('id', head).in('status', ['open', 'in_review']),
      admin.from('appeals').select('id', head).eq('status', 'open'),
      admin.from('feedback').select('id', head).eq('status', 'new'),
    ])
    return { reports: reports.count ?? 0, appeals: appeals.count ?? 0, feedback: feedback.count ?? 0 }
  }
)

// ---------------------------------------------------------------------------
// Bulk hide / show listings
// ---------------------------------------------------------------------------

/**
 * Hide or show many listings at once: the ones picked on screen (up to 100), or every listing of one
 * owner ("hide everything this person posted"). Only listings that actually change are counted and
 * logged, one audit line each. Owners cannot undo a moderator's hide.
 */
export const bulkSetListingsHidden = defineAction(
  {
    name: 'bulkSetListingsHidden',
    access: 'staff',
    input: z
      .object({
        ids: z.array(Id).min(1).max(100).optional(),
        ownerId: Id.optional(),
        hidden: z.boolean(),
        note: OptionalText(300),
      })
      .refine((v) => (v.ids ? 1 : 0) + (v.ownerId ? 1 : 0) === 1, { message: 'Pick listings, or one owner' }),
  },
  async ({ ids, ownerId, hidden, note }, { db, user }) => {
    const admin = createAdminClient()
    let query = admin
      .from('properties')
      .update({ moderation_hidden: hidden, moderation_note: hidden ? note ?? null : null })
      .neq('status', 'deleted')
      .neq('moderation_hidden', hidden)
    query = ids ? query.in('id', ids) : query.eq('owner_id', ownerId!)
    const { data, error } = await query.select('id')
    if (error) throw error

    const changed = (data ?? []).map((r) => r.id)
    await new ModerationRepository(db).recordAdminActions(user.id, hidden ? 'hide_listing' : 'show_listing', 'listing', changed, note)
    return { changed: changed.length }
  }
)

// ---------------------------------------------------------------------------
// Moderators (admins only)
// ---------------------------------------------------------------------------

/**
 * Make someone a moderator, or take it away. A moderator works the report queue, members, listings,
 * appeals and feedback. They cannot see the analytics, export data or manage staff, and the database
 * gives them no direct table rights. Takes effect at once; the member's own open tabs notice within a minute.
 */
export const setModerator = defineAction(
  {
    name: 'setModerator',
    access: 'admin',
    input: z.object({ userId: Id, moderator: z.boolean() }),
  },
  async ({ userId, moderator }, { db, user }) => {
    if (userId === user.id) throw new ValidationError("You can't change your own access.")
    const admin = createAdminClient()
    const { data: target } = await admin.from('users').select('role, is_active, is_moderator').eq('id', userId).maybeSingle()
    if (!target) throw new NotFoundError('User not found.')
    if (target.role === 'admin') throw new ValidationError('Admins already have full access.')
    if (moderator && !target.is_active) throw new ValidationError('Restore this account before making them a moderator.')
    if (target.is_moderator === moderator) return { userId, moderator }

    const { error } = await admin.from('users').update({ is_moderator: moderator }).eq('id', userId)
    if (error) throw error
    invalidateViewer(userId)
    await new ModerationRepository(db).recordAdminAction(user.id, moderator ? 'make_moderator' : 'remove_moderator', 'user', userId)
    return { userId, moderator }
  }
)

// ---------------------------------------------------------------------------
// CSV export (admins only)
// ---------------------------------------------------------------------------

const EXPORT_LIMIT = 5000

/**
 * Members, listings or reports as a CSV for spreadsheets. Phone numbers, dates of birth and chat
 * content are never included. Capped at 5,000 rows; logged in the admin log; 10 exports an hour.
 */
export const exportCsv = defineAction(
  {
    name: 'exportCsv',
    access: 'admin',
    input: z.object({ kind: z.enum(['members', 'listings', 'reports', 'payments']) }),
    rateLimit: (_i, { user }) => [{ key: `export-csv:${user!.id}`, max: 10, windowSeconds: 3600 }],
  },
  async ({ kind }, { db, user }) => {
    const admin = createAdminClient()

    const users = await fetchAll(EXPORT_LIMIT, (from, to) =>
      admin
        .from('users')
        .select('id, email, role, is_active, is_moderator, created_at, profiles(full_name, city, locality, onboarded_at)')
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, to)
    )
    const byId = new Map(users.map((u) => [u.id, u]))
    const nameOf = (id: string | null) => {
      const u = id ? byId.get(id) : undefined
      const p = Array.isArray(u?.profiles) ? u?.profiles[0] : u?.profiles
      return { name: p?.full_name ?? '', email: u?.email ?? '' }
    }

    let headers: string[]
    let rows: Cell[][]
    let total = 0

    if (kind === 'members') {
      const listers = await fetchAll(20_000, (from, to) => admin.from('properties').select('owner_id').neq('status', 'deleted').order('id').range(from, to))
      const owners = new Set(listers.map((l) => l.owner_id))
      headers = ['Name', 'Email', 'Type', 'Moderator', 'Status', 'City', 'Area', 'Profile finished', 'Joined']
      rows = users.map((u) => {
        const p = Array.isArray(u.profiles) ? u.profiles[0] : u.profiles
        const type = u.role === 'admin' ? 'Admin' : u.role === 'owner' || owners.has(u.id) ? 'Owner' : 'Tenant'
        return [p?.full_name, u.email, type, u.is_moderator ? 'Yes' : 'No', u.is_active ? 'Active' : 'Suspended', p?.city, p?.locality, p?.onboarded_at ? 'Yes' : 'No', u.created_at]
      })
      total = rows.length
    } else if (kind === 'listings') {
      const data = await fetchAll(EXPORT_LIMIT, (from, to) =>
        admin
          .from('properties')
          .select('id, title, city, locality, property_type, monthly_rent, security_deposit, status, moderation_hidden, created_at, last_confirmed_at, filled_at, auto_paused_at, owner_id')
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, to)
      )
      headers = ['Title', 'City', 'Area', 'Type', 'Rent', 'Deposit', 'State', 'Hidden by moderator', 'Owner', 'Owner email', 'Posted', 'Last confirmed']
      rows = data.map((l) => {
        const owner = nameOf(l.owner_id)
        const state = l.status === 'deleted' ? 'Deleted' : l.status === 'active' ? 'Live' : l.filled_at ? 'Rented' : l.auto_paused_at ? 'Expired' : 'Paused'
        return [l.title, l.city, l.locality, l.property_type, l.monthly_rent, l.security_deposit, state, l.moderation_hidden ? 'Yes' : 'No', owner.name, owner.email, l.created_at, l.last_confirmed_at]
      })
      total = rows.length
    } else if (kind === 'payments') {
      const data = await fetchAll(EXPORT_LIMIT, (from, to) =>
        admin
          .from('listing_payments')
          .select('reference, status, amount_paise, utr, created_at, submitted_at, decided_at, decision_note, owner_id, properties(title)')
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, to)
      )
      headers = ['Reference', 'Status', 'Amount (Rs)', 'UTR', 'Owner', 'Owner email', 'Listing', 'Requested', 'UTR sent', 'Decided', 'Note']
      rows = data.map((p) => {
        const owner = nameOf(p.owner_id)
        const title = Array.isArray(p.properties) ? p.properties[0]?.title : (p.properties as { title: string } | null)?.title
        return [p.reference, p.status, p.amount_paise / 100, p.utr, owner.name, owner.email, title, p.created_at, p.submitted_at, p.decided_at, p.decision_note]
      })
      total = rows.length
    } else {
      const data = await fetchAll(EXPORT_LIMIT, (from, to) =>
        admin
          .from('reports')
          .select('id, target_type, target_id, reason, description, status, created_at, resolved_at, reporter_id')
          .order('created_at', { ascending: false })
          .order('id')
          .range(from, to)
      )
      headers = ['Reported', 'Reason', 'Details', 'Status', 'Filed by', 'Filed on', 'Closed on']
      rows = data.map((r) => [
        r.target_type === 'listing' ? 'Listing' : 'Person',
        r.reason,
        r.description,
        r.status,
        nameOf(r.reporter_id).email,
        r.created_at,
        r.resolved_at,
      ])
      total = rows.length
    }

    await new ModerationRepository(db).recordAdminAction(user.id, 'export_data', 'user', user.id, `${kind}: ${total} rows`)
    const stamp = new Date().toISOString().slice(0, 10)
    return { filename: `relok-${kind}-${stamp}.csv`, csv: toCsv(headers, rows), rows: total, truncated: total >= EXPORT_LIMIT }
  }
)

// ---------------------------------------------------------------------------
// Appeals
// ---------------------------------------------------------------------------

export const listAppeals = defineAction(
  {
    name: 'listAppeals',
    access: 'staff',
    input: Paging.extend({ status: z.enum(['open', 'decided', 'all']).default('open') }).prefault({}),
  },
  async ({ status, limit, offset }) => {
    const admin = createAdminClient()
    let q = admin
      .from('appeals')
      .select('id, user_id, message, status, decision_note, created_at, decided_at')
      .order('created_at', { ascending: status === 'open' }) // oldest waiting first
      .range(offset, offset + limit)
    q = status === 'open' ? q.eq('status', 'open') : status === 'decided' ? q.neq('status', 'open') : q
    const { data, error } = await q
    if (error) throw error
    const rows = data ?? []
    const ids = [...new Set(rows.map((r) => r.user_id))]

    const [people, reasons] = ids.length
      ? await Promise.all([
          admin.from('users').select('id, email, is_active, profiles(full_name)').in('id', ids),
          admin.from('admin_audit').select('target_id, note, created_at').eq('action', 'suspend_user').in('target_id', ids).order('created_at', { ascending: false }),
        ])
      : [{ data: [] }, { data: [] }]

    const person = new Map((people.data ?? []).map((u) => [u.id, u]))
    const why = new Map<string, string | null>()
    for (const r of reasons.data ?? []) if (!why.has(r.target_id)) why.set(r.target_id, r.note)

    const items: AdminAppeal[] = rows.map((r) => {
      const u = person.get(r.user_id)
      const p = Array.isArray(u?.profiles) ? u?.profiles[0] : u?.profiles
      return {
        id: r.id,
        message: r.message,
        status: r.status as AdminAppeal['status'],
        decisionNote: r.decision_note,
        createdAt: r.created_at,
        decidedAt: r.decided_at,
        userId: r.user_id,
        email: u?.email ?? '',
        name: p?.full_name ?? null,
        suspended: u ? !u.is_active : false,
        suspendedBecause: why.get(r.user_id) ?? null,
      }
    })
    return toPage(items, limit)
  }
)

/**
 * Grant (restores the account at once) or decline an appeal. Either way the person gets an email,
 * because they cannot sign in to see the answer. Each appeal can be decided once.
 */
export const decideAppeal = defineAction(
  {
    name: 'decideAppeal',
    access: 'staff',
    input: z.object({ id: Id, decision: z.enum(['granted', 'declined']), note: OptionalText(500) }),
  },
  async ({ id, decision, note }, { db, user }) => {
    const admin = createAdminClient()
    // Claim it: only an appeal that is still open can be decided, and only once.
    const { data: appeal, error } = await admin
      .from('appeals')
      .update({ status: decision, decision_note: note ?? null, decided_by: user.id, decided_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'open')
      .select('user_id')
      .maybeSingle()
    if (error) throw error
    if (!appeal) throw new ConflictError('This appeal was already decided.')

    const repo = new ModerationRepository(db)
    if (decision === 'granted') {
      try {
        await applySuspension(appeal.user_id, false)
      } catch (restoreError) {
        // Put the appeal back in the queue: otherwise it reads "granted" while the person stays locked out.
        await admin.from('appeals').update({ status: 'open', decision_note: null, decided_by: null, decided_at: null }).eq('id', id)
        throw restoreError
      }
      await repo.recordAdminAction(user.id, 'restore_user', 'user', appeal.user_id, 'Appeal granted')
    }
    await repo.recordAdminAction(user.id, decision === 'granted' ? 'appeal_granted' : 'appeal_declined', 'appeal', id, note)
    emailMemberAfter(appeal.user_id, (to) => appealDecisionEmail({ to, granted: decision === 'granted', note }), { force: true })
    return { id, decision }
  }
)

// ---------------------------------------------------------------------------
// Feedback
// ---------------------------------------------------------------------------

export const listFeedback = defineAction(
  {
    name: 'listFeedback',
    access: 'staff',
    input: Paging.extend({ status: z.enum(['new', 'seen', 'done', 'all']).default('new') }).prefault({}),
  },
  async ({ status, limit, offset }) => {
    const admin = createAdminClient()
    let q = admin
      .from('feedback')
      .select('id, user_id, category, message, page, status, created_at')
      .order('created_at', { ascending: false })
      .range(offset, offset + limit)
    if (status !== 'all') q = q.eq('status', status)
    const { data, error } = await q
    if (error) throw error
    const rows = data ?? []
    const ids = [...new Set(rows.map((r) => r.user_id).filter((x): x is string => !!x))]
    const { data: people } = ids.length ? await admin.from('users').select('id, email, profiles(full_name)').in('id', ids) : { data: [] }
    const person = new Map((people ?? []).map((u) => [u.id, u]))

    const items: AdminFeedback[] = rows.map((r) => {
      const u = r.user_id ? person.get(r.user_id) : undefined
      const p = Array.isArray(u?.profiles) ? u?.profiles[0] : u?.profiles
      return {
        id: r.id,
        category: r.category as AdminFeedback['category'],
        message: r.message,
        page: r.page,
        status: r.status as AdminFeedback['status'],
        createdAt: r.created_at,
        userId: r.user_id,
        name: p?.full_name ?? null,
        email: u?.email ?? null,
      }
    })
    return toPage(items, limit)
  }
)

export const setFeedbackStatus = defineAction(
  { name: 'setFeedbackStatus', access: 'staff', input: z.object({ id: Id, status: z.enum(['new', 'seen', 'done']) }) },
  async ({ id, status }) => {
    const { data, error } = await createAdminClient().from('feedback').update({ status }).eq('id', id).select('id').maybeSingle()
    if (error) throw error
    if (!data) throw new NotFoundError('Feedback not found.')
    return { id, status }
  }
)

// ---------------------------------------------------------------------------
// Feature switches (migration 028). Admins only; the database checks two-step verification again and audits it.
// ---------------------------------------------------------------------------

export const getFeatureSwitches = defineAction(
  { name: 'getFeatureSwitches', access: 'admin', input: NoInput },
  async () => {
    const on = await enabledFeatures()
    return FEATURES.map((name) => ({ name, on: on.has(name) }))
  }
)

export const setFeatureSwitch = defineAction(
  {
    name: 'setFeatureSwitch',
    access: 'admin',
    input: z.object({ name: z.enum(FEATURES), on: z.boolean() }),
    rateLimit: (_i, { user }) => [{ key: `feature-switch:${user!.id}`, max: 30, windowSeconds: 60 }],
  },
  async ({ name, on }, { db }) => {
    const { error } = await db.rpc('set_feature', { p_name: name, p_on: on })
    if (error) throw error
    updateTag('features') // public pages (landing) show the change at once
    return { name, on }
  }
)
