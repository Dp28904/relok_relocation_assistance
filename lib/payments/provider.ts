// lib/payments/provider.ts
// The payment gateway behind one small interface (IMPLEMENTATION_PLAN.md D4), so a provider can change without
// touching screens or actions. Razorpay is the only implementation (lib/payments/razorpay.ts).

export interface GatewayOrder {
  id: string
  amount: number
  currency: 'INR'
}

/** What the server learns from one signed webhook. */
export type GatewayEvent =
  | { kind: 'paid'; eventId: string; type: string; orderId: string; paymentId: string; amountPaise: number }
  | { kind: 'failed'; eventId: string; type: string; orderId: string; reason: string }
  | { kind: 'ignored'; eventId: string; type: string }

export interface PaymentProvider {
  /** Creates the gateway order for an order of ours. `receipt` is our order id. */
  createOrder(opts: { amountPaise: number; receipt: string; notes: Record<string, string> }): Promise<GatewayOrder>
  /** Checks the webhook signature over the raw body. Never throws. */
  verifyWebhook(rawBody: string, signature: string | null): boolean
  /** Reads a verified webhook body. */
  parseEvent(rawBody: string, eventIdHeader: string | null): GatewayEvent
}
