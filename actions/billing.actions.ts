'use server'

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { toPage, unwrap } from '@/lib/repositories/base'
import { ModerationRepository } from '@/lib/repositories/moderation.repository'
import { createAdminClient } from '@/lib/supabase/admin'
import { emailMemberAfter } from '@/lib/server/notify'
import { paymentApprovedEmail, paymentReceivedEmail, paymentRejectedEmail } from '@/lib/email'
import { razorpayConfigured } from '@/lib/payments/razorpay'
import { parseBankStatement, type BillingConfig, type PaymentStatus } from '@/lib/billing'
import { Id, NoInput, OptionalText, Paging } from '@/lib/validators/common'
import type { AdminPayment } from '@/lib/types/admin'
import type { AdminOrder } from '@/lib/orders'

// Paid listings (migration 025). The rules live in the database; these actions are the doors to it.
// Money is handled by admins only: moderators cannot approve or import.

// ---------------------------------------------------------------------------
// Owner
// ---------------------------------------------------------------------------

/** What the posting screen needs: is billing on, the price, and whether this owner still has their free listing. */
export const getMyBilling = defineAction(
  {
    name: 'getMyBilling',
    input: NoInput,
    rateLimit: (_i, { user }) => [{ key: `read:billing:${user!.id}`, max: 60, windowSeconds: 60 }],
    rateLimitMode: 'alongside',
  },
  async (_input, { db }) => {
    const cfg = unwrap(await db.rpc('my_billing')) as unknown as BillingConfig
    // Offer online payment only when the switch is on AND the gateway keys are set on this server.
    return { ...cfg, online: !!cfg.online && razorpayConfigured() }
  }
)

interface PaymentRow {
  id: string
  reference: string
  status: PaymentStatus
  amount_paise: number
  utr: string | null
}

/**
 * Start (or fetch) the payment for a listing that needs one: a reference to put in the UPI note and
 * the amount. Asking again returns the same payment. The SQL function checks that the listing is yours,
 * is an owner listing, and is actually due (waiting, ended, or within a week of ending).
 */
export const startListingPayment = defineAction(
  { name: 'startListingPayment', input: z.object({ propertyId: Id }) },
  async ({ propertyId }, { db }) => unwrap(await db.rpc('start_listing_payment', { p_property_id: propertyId })) as unknown as PaymentRow
)

/** "I paid": the 12-digit UTR from the UPI app. The listing goes live when an admin matches it in the bank. */
export const submitListingPayment = defineAction(
  {
    name: 'submitListingPayment',
    input: z.object({ paymentId: Id, utr: z.string().trim().max(40) }),
    rateLimit: (_i, { user }) => [{ key: `pay-submit:${user!.id}`, max: 10, windowSeconds: 3600 }],
  },
  async ({ paymentId, utr }, { db, user }) => {
    unwrap(await db.rpc('submit_listing_payment', { p_payment_id: paymentId, p_utr: utr }))
    // A receipt for "we have your details", with the listing and amount (the owner can read their own rows).
    const { data } = await db.from('listing_payments').select('reference, amount_paise, properties(title)').eq('id', paymentId).maybeSingle()
    if (data) {
      const title = Array.isArray(data.properties) ? data.properties[0]?.title : (data.properties as { title: string } | null)?.title
      emailMemberAfter(user.id, (to) => paymentReceivedEmail({ to, listingTitle: title ?? 'your listing', reference: data.reference, amountPaise: data.amount_paise }), { force: true })
    }
    return null
  }
)

export const cancelListingPayment = defineAction(
  { name: 'cancelListingPayment', input: z.object({ paymentId: Id }) },
  async ({ paymentId }, { db }) => {
    unwrap(await db.rpc('cancel_listing_payment', { p_payment_id: paymentId }))
    return null
  }
)

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export const listPayments = defineAction(
  {
    name: 'listPayments',
    access: 'admin',
    input: Paging.extend({ status: z.enum(['all', 'pending', 'submitted', 'approved', 'rejected', 'expired', 'cancelled']).default('submitted') }).prefault({}),
  },
  async ({ status, limit, offset }, { db }) => {
    const rows =
      unwrap<
        {
          id: string; reference: string; status: AdminPayment['status']; amount_paise: number; utr: string | null
          created_at: string; submitted_at: string | null; decided_at: string | null; decision_note: string | null
          owner_id: string | null; owner_name: string | null; owner_email: string | null
          property_id: string | null; property_title: string | null; property_deleted: boolean | null
        }[] | null
      >(await db.rpc('list_listing_payments', { p_status: status, p_limit: limit + 1, p_offset: offset })) ?? []
    const items: AdminPayment[] = rows.map((r) => ({
      id: r.id, reference: r.reference, status: r.status, amountPaise: r.amount_paise, utr: r.utr,
      createdAt: r.created_at, submittedAt: r.submitted_at, decidedAt: r.decided_at, note: r.decision_note,
      ownerId: r.owner_id, ownerName: r.owner_name, ownerEmail: r.owner_email,
      propertyId: r.property_id, propertyTitle: r.property_title, propertyDeleted: !!r.property_deleted,
    }))
    return toPage(items, limit)
  }
)

/** Approve (the listing goes live for 30 days) or reject a payment, and tell the owner. */
export const decidePayment = defineAction(
  {
    name: 'decidePayment',
    access: 'admin',
    input: z.object({ id: Id, decision: z.enum(['approve', 'reject']), note: OptionalText(300) }),
  },
  async ({ id, decision, note }, { db, user }) => {
    const repo = new ModerationRepository(db)
    const admin = createAdminClient()

    if (decision === 'approve') {
      const res = unwrap(await db.rpc('approve_listing_payment', { p_payment_id: id, p_note: note })) as unknown as {
        owner_id: string | null; property_id: string; amount_paise: number; reference: string; valid_until: string
      }
      await repo.recordAdminAction(user.id, 'payment_approved', 'payment', id, note ?? res.reference)
      if (res.owner_id) {
        const { data: prop } = await admin.from('properties').select('title').eq('id', res.property_id).maybeSingle()
        emailMemberAfter(res.owner_id, (to) => paymentApprovedEmail({ to, listingTitle: prop?.title ?? 'Your listing', listingId: res.property_id, reference: res.reference, amountPaise: res.amount_paise, validUntil: res.valid_until }), { force: true })
      }
      return { id, decision }
    }

    const res = unwrap(await db.rpc('reject_listing_payment', { p_payment_id: id, p_note: note })) as unknown as {
      owner_id: string | null; property_id: string | null; reference: string
    }
    await repo.recordAdminAction(user.id, 'payment_rejected', 'payment', id, note ?? res.reference)
    if (res.owner_id) {
      const { data: prop } = res.property_id ? await admin.from('properties').select('title').eq('id', res.property_id).maybeSingle() : { data: null }
      emailMemberAfter(res.owner_id, (to) => paymentRejectedEmail({ to, listingTitle: prop?.title ?? 'your listing', reference: res.reference, note }), { force: true })
    }
    return { id, decision }
  }
)

/**
 * Approve many payments from the bank's own statement. The CSV is read here, each row needs a 12-digit
 * reference and an amount received; the database then approves ONLY an exact UTR with the exact amount.
 * Wrong amounts, unknown references and anything already decided are reported back, never guessed.
 */
export const importBankStatement = defineAction(
  {
    name: 'importBankStatement',
    access: 'admin',
    input: z.object({ csv: z.string().max(2_000_000) }),
    rateLimit: (_i, { user }) => [{ key: `bank-import:${user!.id}`, max: 20, windowSeconds: 3600 }],
  },
  async ({ csv }, { db, user }) => {
    const parsed = parseBankStatement(csv)
    if (parsed.error) return { approved: 0, unmatched: [] as string[], wrongAmount: [] as { utr: string; expected: number; received: number }[], notOpen: 0, skipped: 0, rows: 0, error: parsed.error }
    if (parsed.rows.length > 5000) return { approved: 0, unmatched: [], wrongAmount: [], notOpen: 0, skipped: parsed.skipped, rows: parsed.rows.length, error: 'That file has more than 5,000 payments. Split it by month.' }

    const res = unwrap(
      await db.rpc('approve_payments_by_utr', { p_rows: parsed.rows.map((r) => ({ utr: r.utr, amount_paise: r.amountPaise })) })
    ) as unknown as {
      approved: { id: string; utr: string; owner_id: string | null; property_id: string; reference: string; amount_paise: number; valid_until: string }[]
      unmatched: string[]
      wrong_amount: { utr: string; expected: number; received: number }[]
      not_open: string[]
    }

    const repo = new ModerationRepository(db)
    await repo.recordAdminActions(user.id, 'payment_approved', 'payment', res.approved.map((a) => a.id), 'Matched in bank statement')
    await repo.recordAdminAction(user.id, 'payments_imported', 'payment', user.id, `${res.approved.length} approved of ${parsed.rows.length} rows`)

    // Tell each owner. (Looks the amounts up once, in one query.)
    if (res.approved.length > 0) {
      const admin = createAdminClient()
      const { data: props } = await admin.from('properties').select('id, title').in('id', res.approved.map((a) => a.property_id))
      const titles = new Map((props ?? []).map((p) => [p.id, p.title]))
      for (const a of res.approved) {
        if (a.owner_id) emailMemberAfter(a.owner_id, (to) => paymentApprovedEmail({ to, listingTitle: titles.get(a.property_id) ?? 'Your listing', listingId: a.property_id, reference: a.reference, amountPaise: a.amount_paise, validUntil: a.valid_until }), { force: true })
      }
    }
    return { approved: res.approved.length, unmatched: res.unmatched, wrongAmount: res.wrong_amount, notOpen: res.not_open.length, skipped: parsed.skipped, rows: parsed.rows.length, error: null as string | null }
  }
)

// ---------------------------------------------------------------------------
// Admin → Orders (migration 034). Admins only; the database checks two-step verification again.
// ---------------------------------------------------------------------------

export const listOrders = defineAction(
  {
    name: 'listOrders',
    access: 'admin',
    input: z.object({
      view: z.enum(['paid', 'attention', 'failed', 'refunded', 'unpaid', 'all']).default('paid'),
      search: z.string().trim().max(80).optional(),
      limit: z.number().int().min(1).max(100).default(30),
      offset: z.number().int().min(0).max(10_000).default(0),
    }),
  },
  async ({ view, search, limit, offset }, { db }) => {
    const { data, error } = await db.rpc('admin_list_orders', { p_view: view, p_search: search || undefined, p_limit: limit + 1, p_offset: offset })
    if (error) throw error
    return toPage((data ?? []) as unknown as AdminOrder[], limit)
  }
)

export const markOrderRefunded = defineAction(
  {
    name: 'markOrderRefunded',
    access: 'admin',
    input: z.object({ orderId: Id, note: z.string().trim().min(3, 'Write why, and the Razorpay refund id').max(300) }),
  },
  async ({ orderId, note }, { db }) => {
    const { data, error } = await db.rpc('admin_mark_order_refunded', { p_order: orderId, p_note: note })
    if (error) throw error
    return data as unknown as { id: string; status: 'refunded' }
  }
)

/** Admin: feature a listing for free (launch offers, support). Migration 033 grant, audited; the database checks again. */
export const featureListingFree = defineAction(
  {
    name: 'featureListingFree',
    access: 'admin',
    input: z.object({ listingId: Id, ownerId: Id, days: z.number().int().min(1).max(30).default(7), note: z.string().trim().max(300) }),
  },
  async ({ listingId, ownerId, days, note }, { db }) => {
    const { data, error } = await db.rpc('grant_entitlement_admin', { p_user: ownerId, p_kind: 'featured', p_subject: listingId, p_days: days, p_note: note })
    if (error) throw error
    return { id: data }
  }
)
