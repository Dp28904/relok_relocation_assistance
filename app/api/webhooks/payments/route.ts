import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { razorpay } from '@/lib/payments/razorpay';
import { paymentApprovedEmail, sendEmail } from '@/lib/email';

export const dynamic = 'force-dynamic';

/**
 * Razorpay webhook (migration 032). The ONLY place an order becomes paid.
 *   1. Read the raw body and check its HMAC signature with RAZORPAY_WEBHOOK_SECRET (constant time).
 *   2. Hand the event to mark_order_paid() / mark_order_failed() with the service key. Those store the event id
 *      once (replays change nothing) and check the amount against the order.
 * Answers 200 for anything correctly signed, even if ignored, so Razorpay does not retry it forever.
 * Set up in the Razorpay dashboard → Webhooks: URL https://<site>/api/webhooks/payments, events
 * payment.captured, payment.failed and order.paid.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 100_000 || !razorpay.verifyWebhook(raw, request.headers.get('x-razorpay-signature'))) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  }

  let event;
  try {
    event = razorpay.parseEvent(raw, request.headers.get('x-razorpay-event-id'));
  } catch {
    return NextResponse.json({ error: 'bad body' }, { status: 400 });
  }
  if (event.kind === 'ignored') return NextResponse.json({ ok: true, outcome: 'ignored' });

  const hash = createHash('sha256').update(raw).digest('hex');
  const db = createAdminClient();

  if (event.kind === 'failed') {
    const { error } = await db.rpc('mark_order_failed', {
      p_provider_order: event.orderId, p_reason: event.reason, p_event_id: event.eventId, p_event_type: event.type, p_payload_hash: hash,
    });
    if (error) {
      console.error('[webhook:payments] mark_order_failed:', error.message);
      return NextResponse.json({ error: 'failed' }, { status: 500 }); // Razorpay retries
    }
    return NextResponse.json({ ok: true, outcome: 'failed' });
  }

  const { data, error } = await db.rpc('mark_order_paid', {
    p_provider_order: event.orderId, p_provider_payment: event.paymentId, p_amount_paise: event.amountPaise,
    p_event_id: event.eventId, p_event_type: event.type, p_payload_hash: hash,
  });
  if (error) {
    console.error('[webhook:payments] mark_order_paid:', error.message);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }

  const result = data as { outcome: string; user_id?: string; product?: string; invoice_no?: string;
    listing?: { property_id: string; reference: string; amount_paise: number; valid_until: string } | null };
  if (result.outcome === 'paid' && result.product === 'listing_30d' && result.listing && result.user_id) {
    // Same confirmation email as an admin-approved UPI payment.
    const [{ data: user }, { data: prop }] = await Promise.all([
      db.from('users').select('email').eq('id', result.user_id).maybeSingle(),
      db.from('properties').select('title').eq('id', result.listing.property_id).maybeSingle(),
    ]);
    if (user?.email) {
      await sendEmail(paymentApprovedEmail({
        to: user.email, listingTitle: prop?.title ?? 'your listing', listingId: result.listing.property_id,
        reference: result.invoice_no ?? result.listing.reference, amountPaise: result.listing.amount_paise, validUntil: result.listing.valid_until,
      }));
    }
  }
  if (result.outcome === 'amount_mismatch' || result.outcome === 'paid_not_applied') {
    console.error(`[webhook:payments] needs attention: ${result.outcome}`);
  }
  return NextResponse.json({ ok: true, outcome: result.outcome });
}
