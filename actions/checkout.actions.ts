'use server'

// Online payments (MASTER_PLAN.md step 2.1, migration 032).
//   startCheckout   creates (or reuses) our order and the Razorpay order, returns what Checkout needs
//   getOrderStatus  the browser polls this after Checkout closes; only the webhook marks an order paid

import { z } from 'zod'
import { defineAction } from '@/lib/server/action'
import { createAdminClient } from '@/lib/supabase/admin'
import { razorpay, razorpayConfigured, razorpayKeyId } from '@/lib/payments/razorpay'
import { ValidationError, NotFoundError } from '@/lib/errors'
import { Id } from '@/lib/validators/common'
import type { MyOrder } from '@/lib/orders'

const PRODUCT = z.enum(['listing_30d', 'featured_7d', 'featured_30d', 'tenant_priority_30d', 'agreement_share', 'agreement_full'])

export const startCheckout = defineAction(
  {
    name: 'startCheckout',
    input: z.object({ product: PRODUCT, subjectId: Id.optional() }),
    rateLimit: (_i, { user }) => [{ key: `checkout:${user!.id}`, max: 20, windowSeconds: 3600 }],
  },
  async ({ product, subjectId }, { db, user }) => {
    if (!razorpayConfigured()) throw new ValidationError('Online payments are not set up yet. Please pay by UPI.')

    // The database decides the price, checks the switch and the listing, and reuses an unpaid order.
    // Agreement fees have their own rules (a party, terms locked, not already settled): migration 038.
    const { data, error } =
      product === 'agreement_share' || product === 'agreement_full'
        ? await db.rpc('create_agreement_order', { p_agreement: subjectId ?? '', p_full: product === 'agreement_full' })
        : await db.rpc('create_order', { p_product: product, p_subject: subjectId })
    if (error) throw error
    const order = data as unknown as { id: string; name: string; amount_paise: number; provider_order_id: string | null }

    let providerOrderId = order.provider_order_id
    if (!providerOrderId) {
      const gw = await razorpay.createOrder({
        amountPaise: order.amount_paise,
        receipt: order.id,
        notes: { relok_order: order.id, product },
      })
      const { error: attachError } = await createAdminClient().rpc('attach_provider_order', { p_order: order.id, p_provider_order: gw.id })
      if (attachError) throw attachError
      providerOrderId = gw.id
    }

    return {
      orderId: order.id,
      keyId: razorpayKeyId(),
      providerOrderId,
      amountPaise: order.amount_paise,
      description: order.name,
      prefill: { email: user.email ?? '', contact: user.phone ?? '' },
    }
  }
)

export const getOrderStatus = defineAction(
  {
    name: 'getOrderStatus',
    input: z.object({ orderId: Id }),
    rateLimit: (_i, { user }) => [{ key: `order-status:${user!.id}`, max: 120, windowSeconds: 60 }],
    rateLimitMode: 'alongside',
  },
  async ({ orderId }, { db }) => {
    // Row Level Security: members only see their own orders.
    const { data, error } = await db.from('orders').select('status, invoice_no, failure_reason').eq('id', orderId).maybeSingle()
    if (error) throw error
    if (!data) throw new NotFoundError('Order not found.')
    return data
  }
)

/** The member's paid, refunded and failed orders, for /billing. */
export const listMyOrders = defineAction(
  {
    name: 'listMyOrders',
    phone: 'optional',
    input: z.object({ limit: z.number().int().min(1).max(200).default(50) }).optional(),
  },
  async (input, { db }) => {
    const { data, error } = await db.rpc('my_orders', { p_limit: input?.limit ?? 50 })
    if (error) throw error
    return (data ?? []) as unknown as MyOrder[]
  }
)
