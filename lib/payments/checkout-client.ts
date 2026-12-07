"use client";
// Opens Razorpay Checkout in the browser and waits for OUR server to confirm the order (from the webhook).
// The Checkout "success" callback is not trusted: it only switches the screen to "confirming…".

import { getOrderStatus, startCheckout } from '@/actions/checkout.actions';

declare global {
  interface Window {
    Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (event: string, cb: (r: unknown) => void) => void };
  }
}

const SCRIPT = 'https://checkout.razorpay.com/v1/checkout.js';
let loading: Promise<void> | null = null;

function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error('Could not load the payment window. Check your connection and try again.'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export type CheckoutResult =
  | { status: 'paid'; invoiceNo: string | null }
  | { status: 'pending' }      // paid in Checkout, but our server has not heard from the gateway yet
  | { status: 'cancelled' }
  | { status: 'failed'; error: string };

type Product = 'listing_30d' | 'featured_7d' | 'featured_30d' | 'tenant_priority_30d' | 'agreement_share' | 'agreement_full' | `plan_${string}_${'m' | 'y'}`;

/** Runs the whole payment. Resolves when the person closes Checkout, or when the server confirms. */
export async function payOnline(product: Product, subjectId?: string): Promise<CheckoutResult> {
  const started = await startCheckout({ product, subjectId });
  if (!started.success) return { status: 'failed', error: started.error };
  const o = started.data;

  try {
    await loadCheckout();
  } catch (e) {
    return { status: 'failed', error: (e as Error).message };
  }

  const outcome = await new Promise<'done' | 'cancelled' | { error: string }>((resolve) => {
    const rzp = new window.Razorpay!({
      key: o.keyId,
      order_id: o.providerOrderId,
      amount: o.amountPaise,
      currency: 'INR',
      name: 'Relok',
      description: o.description,
      prefill: o.prefill,
      theme: { color: '#0396a6' },
      handler: () => resolve('done'),
      modal: { ondismiss: () => resolve('cancelled'), confirm_close: true },
    });
    rzp.on('payment.failed', (r) => {
      const d = (r as { error?: { description?: string } }).error?.description;
      resolve({ error: d || 'The payment did not go through. No money was taken.' });
    });
    rzp.open();
  });

  if (outcome === 'cancelled') return { status: 'cancelled' };
  if (typeof outcome === 'object') return { status: 'failed', error: outcome.error };

  // Wait for the webhook: usually a few seconds.
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, i < 5 ? 1000 : 2000));
    const s = await getOrderStatus({ orderId: o.orderId });
    if (s.success && s.data.status === 'paid') return { status: 'paid', invoiceNo: s.data.invoice_no };
  }
  return { status: 'pending' };
}
