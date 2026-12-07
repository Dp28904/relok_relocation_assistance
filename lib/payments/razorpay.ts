// lib/payments/razorpay.ts
// Razorpay over its REST API (no SDK). Keys are server only.
//
//   RAZORPAY_KEY_ID          public key id (also given to the browser to open Checkout)
//   RAZORPAY_KEY_SECRET      API secret, server only
//   RAZORPAY_WEBHOOK_SECRET  the secret set on the webhook in the Razorpay dashboard
//
// Money only moves in our database from the signed webhook (app/api/webhooks/payments). The browser's
// "payment succeeded" callback only shows a "confirming" screen.
import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import type { GatewayEvent, GatewayOrder, PaymentProvider } from './provider'

const API = 'https://api.razorpay.com/v1'

export function razorpayConfigured(): boolean {
  return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET && process.env.RAZORPAY_WEBHOOK_SECRET)
}

export const razorpayKeyId = () => process.env.RAZORPAY_KEY_ID ?? ''

/** Constant-time check of a hex HMAC-SHA256 signature. Exported for tests. */
export function hmacMatches(body: string, signature: string | null, secret: string | undefined): boolean {
  if (!signature || !secret) return false
  const expected = createHmac('sha256', secret).update(body, 'utf8').digest('hex')
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(signature.trim(), 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

interface RazorpayWebhook {
  event?: string
  payload?: {
    payment?: { entity?: { id?: string; order_id?: string; amount?: number; status?: string; error_description?: string | null } }
    order?: { entity?: { id?: string; amount_paid?: number } }
  }
}

/** Reads a webhook body that already passed verifyWebhook. Exported for tests. */
export function parseRazorpayEvent(rawBody: string, eventIdHeader: string | null): GatewayEvent {
  const body = JSON.parse(rawBody) as RazorpayWebhook
  const type = body.event ?? 'unknown'
  const pay = body.payload?.payment?.entity
  // Razorpay sends a unique x-razorpay-event-id header; fall back to type + payment id for older deliveries.
  const eventId = eventIdHeader || `${type}:${pay?.id ?? body.payload?.order?.entity?.id ?? 'none'}`

  if ((type === 'payment.captured' || type === 'order.paid') && pay?.order_id && pay.id && typeof pay.amount === 'number') {
    return { kind: 'paid', eventId, type, orderId: pay.order_id, paymentId: pay.id, amountPaise: pay.amount }
  }
  if (type === 'payment.failed' && pay?.order_id) {
    return { kind: 'failed', eventId, type, orderId: pay.order_id, reason: pay.error_description || 'Payment failed' }
  }
  return { kind: 'ignored', eventId, type }
}

export const razorpay: PaymentProvider = {
  async createOrder({ amountPaise, receipt, notes }) {
    const auth = Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64')
    const res = await fetch(`${API}/orders`, {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt: receipt.slice(0, 40), notes }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`Payment gateway refused the order (${res.status})`)
    const json = (await res.json()) as { id: string; amount: number; currency: 'INR' }
    return { id: json.id, amount: json.amount, currency: json.currency } satisfies GatewayOrder
  },
  verifyWebhook: (rawBody, signature) => hmacMatches(rawBody, signature, process.env.RAZORPAY_WEBHOOK_SECRET),
  parseEvent: parseRazorpayEvent,
}
