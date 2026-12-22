"use client";

import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { payOnline } from '@/lib/payments/checkout-client';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';

const OPTIONS = [
  { product: 'featured_7d', label: '7 days', price: '₹99', hint: 'Try it for a week' },
  { product: 'featured_30d', label: '30 days', price: '₹299', hint: 'Best value: about ₹10 a day' },
] as const;

/**
 * "Boost": feature a live listing (migration 035). Paid online; the listing is featured as soon as the gateway
 * confirms. Buying again adds the days after the current end.
 */
export function BoostPanel({ propertyId, featuredUntil, onDone }: { propertyId: string; featuredUntil?: string; onDone: () => void }) {
  const [choice, setChoice] = useState<(typeof OPTIONS)[number]['product']>('featured_30d');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<'' | 'paid' | 'pending'>('');

  const buy = async () => {
    setBusy(true);
    setError('');
    const res = await payOnline(choice, propertyId);
    setBusy(false);
    if (res.status === 'paid' || res.status === 'pending') {
      setDone(res.status);
      onDone();
    } else if (res.status === 'failed') setError(res.error);
  };

  if (done) {
    return (
      <p role="status" className="rounded-lg border border-line bg-white p-4 text-sm text-body">
        <span className="block font-medium text-ink">{done === 'paid' ? 'Your listing is featured.' : 'Payment received. Confirming…'}</span>
        {done === 'paid'
          ? 'It now shows first in Explore with a Featured badge. The invoice is in Payments and invoices.'
          : 'This usually takes a minute. It will show first in Explore as soon as the bank confirms; no need to pay again.'}
      </p>
    );
  }

  return (
    <div className="space-y-3 rounded-lg border border-line bg-white p-4 text-sm">
      <p className="flex items-center gap-2 font-medium text-ink">
        <Sparkles className="size-4 text-[#F9A12E]" aria-hidden /> Feature this listing
      </p>
      <p className="text-body">
        Featured listings show first in Explore for their area, with a Featured badge.
        {featuredUntil && ` It is featured until ${new Date(featuredUntil).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}; buying more adds the days after that.`}
      </p>
      <div role="radiogroup" aria-label="How long" className="grid grid-cols-2 gap-2 sm:max-w-md">
        {OPTIONS.map((o) => (
          <button
            key={o.product}
            type="button"
            role="radio"
            aria-checked={choice === o.product}
            disabled={busy}
            onClick={() => setChoice(o.product)}
            className={`rounded-lg border p-3 text-left transition-colors cursor-pointer ${choice === o.product ? 'border-brand bg-brand-soft' : 'border-line hover:bg-canvas'}`}
          >
            <span className="block font-medium text-ink">{o.label} · {o.price}</span>
            <span className="block text-xs text-muted">{o.hint}</span>
          </button>
        ))}
      </div>
      {error && <FormAlert>{error}</FormAlert>}
      <Button fullWidth={false} isLoading={busy} onClick={buy}>
        Pay {OPTIONS.find((o) => o.product === choice)!.price} and feature it
      </Button>
      <p className="text-xs text-muted">UPI, card, netbanking or wallet. Prices include GST.</p>
    </div>
  );
}
