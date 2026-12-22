"use client";

import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { getPlans, type Plan } from '@/actions/checkout.actions';
import { useServerData } from '@/hooks/useServerData';
import { payOnline } from '@/lib/payments/checkout-client';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { formatRupees } from '@/lib/billing';
import { shortDate } from '@/lib/format';

/** Plans (migration 047), prepaid for 30 or 365 days. Buying again adds the time after the current end. */
export function PlansView({ initial, audiences, canPayOnline }: { initial: Awaited<ReturnType<typeof getPlans>>; audiences: string[]; canPayOnline: boolean }) {
  const data = useServerData(() => getPlans(), [], initial);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const d = data.data;
  if (!d) return <FormAlert>{data.error || 'Could not load.'}</FormAlert>;
  const plans = d.plans.filter((p) => audiences.includes(p.audience));

  const buy = async (p: Plan, period: 'm' | 'y') => {
    setBusy(p.code + period); setError(''); setDone('');
    const res = await payOnline(`plan_${p.code}_${period}`);
    setBusy('');
    if (res.status === 'paid' || res.status === 'pending') {
      setDone(res.status === 'paid'
        ? `You are on ${p.name}. The receipt is in Payments and invoices.`
        : `Payment received, confirming with the bank. ${p.name} starts by itself, usually within a minute; no need to pay again.`);
      data.reload();
    }
    else if (res.status === 'failed') setError(res.error);
  };

  return (
    <div className="space-y-6">
      {d.mine && (
        <div className="rounded-xl border border-brand/30 bg-brand-soft/40 p-4 text-sm">
          <p className="text-ink">You are on <strong>{d.mine.name}</strong>{d.mine.until ? ` until ${shortDate(d.mine.until)}` : ''}.</p>
          {d.mine.until && <p className="mt-1 text-muted">Plans do not renew by themselves: buy another month or year before it ends to carry on. The extra time starts when this one ends.</p>}
        </div>
      )}
      {done && <FormAlert tone="success">{done}</FormAlert>}
      {error && <FormAlert>{error}</FormAlert>}
      {!canPayOnline && <FormAlert tone="info">Online payment is being set up. To start a plan now, write to us from Help and we will set it up for you.</FormAlert>}
      <ul className="grid gap-4 md:grid-cols-2">
        {plans.map((p) => {
          const current = d.mine?.code === p.code;
          return (
            <li key={p.code} className={`flex flex-col rounded-xl border bg-white p-5 text-sm ${current ? 'border-brand' : 'border-line'}`}>
              <div className="flex items-center gap-2">
                <h3 className="flex-1 text-base font-semibold text-ink">{p.name}</h3>
                {current && <Badge tone="brand">Your plan</Badge>}
              </div>
              <p className="mt-1 text-2xl font-semibold text-ink">{p.is_free ? 'Free' : formatRupees(p.monthly_paise)}<span className="text-sm font-normal text-muted">{p.is_free ? '' : ' a month'}</span></p>
              {p.yearly_paise != null && !p.is_free && <p className="text-xs text-muted">or {formatRupees(p.yearly_paise)} a year</p>}
              <ul className="mt-3 flex-1 space-y-1.5">
                {p.perks.map((x) => <li key={x} className="flex gap-2 text-body"><Check className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden /> {x}</li>)}
              </ul>
              {!p.is_free && canPayOnline && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button size="sm" fullWidth={false} isLoading={busy === p.code + 'm'} disabled={!!busy} onClick={() => buy(p, 'm')}>{current ? 'Add a month' : 'Choose monthly'}</Button>
                  {p.yearly_paise != null && <Button size="sm" variant="secondary" fullWidth={false} isLoading={busy === p.code + 'y'} disabled={!!busy} onClick={() => buy(p, 'y')}>{current ? 'Add a year' : 'Choose yearly'}</Button>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted">Prices include GST. Each payment gets a GST invoice.</p>
    </div>
  );
}
