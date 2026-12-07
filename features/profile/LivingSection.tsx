"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Building2, KeyRound, Search } from 'lucide-react';
import { setAccountType } from '@/actions/account.actions';
import { updateMyResidency } from '@/actions/residents.actions';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import type { MyResidence } from '@/lib/types/owner';

/** How you use Relok (tenant or owner), and the places you say you live in. */
export function LivingSection({
  accountType: initialType,
  residences: initialResidences,
  isBroker = false,
}: {
  accountType: 'tenant' | 'owner';
  /** Brokers keep their account type; changing it needs Relok support. */
  isBroker?: boolean;
  residences: MyResidence[];
}) {
  const router = useRouter();
  const [type, setType] = useState(initialType);
  const [rows, setRows] = useState(initialResidences);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const choose = async (next: 'tenant' | 'owner') => {
    if (next === type) return;
    setBusy('type');
    setError('');
    const res = await setAccountType({ type: next });
    setBusy('');
    if (!res.success) return setError(res.error);
    setType(next);
    router.refresh(); // the menu gains or loses "My places"
  };

  const change = async (r: MyResidence, action: 'show' | 'hide' | 'leave') => {
    setBusy(r.id);
    setError('');
    const res = await updateMyResidency({ id: r.id, action });
    setBusy('');
    if (!res.success) return setError(res.error);
    setRows((all) => (action === 'leave' ? all.filter((x) => x.id !== r.id) : all.map((x) => (x.id === r.id ? { ...x, show_on_listing: action === 'show' } : x))));
  };

  return (
    <section id="living" className="space-y-4 rounded-xl border border-line bg-white p-5">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-ink">
        <KeyRound className="size-4 text-muted" aria-hidden /> How you use Relok
      </h2>

      {isBroker ? (
        <p className="rounded-lg border border-line bg-canvas p-3 text-sm text-ink">
          <Building2 className="mb-1.5 size-4 text-brand" aria-hidden />
          <span className="block font-medium">Broker</span>
          <span className="block text-xs text-muted">You list places for owners. To change your account type, contact Relok support.</span>
        </p>
      ) : (
      <div role="radiogroup" aria-label="Account type" className="grid grid-cols-2 gap-2">
        {([
          ['tenant', 'Tenant', 'Looking for or sharing a place', Search],
          ['owner', 'Owner', 'Renting out places I own', Building2],
        ] as const).map(([id, label, hint, Icon]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={type === id}
            disabled={busy === 'type'}
            onClick={() => choose(id)}
            className={`rounded-lg border p-3 text-left text-sm transition-colors cursor-pointer ${
              type === id ? 'border-brand bg-brand-soft' : 'border-line hover:bg-canvas'
            }`}
          >
            <Icon className={`size-4 ${type === id ? 'text-brand' : 'text-muted'}`} aria-hidden />
            <span className="mt-1.5 block font-medium text-ink">{label}</span>
            <span className="block text-xs text-muted">{hint}</span>
          </button>
        ))}
      </div>
      )}
      {!isBroker && (
        <Link href="/partner" className="block text-xs text-muted hover:text-ink hover:underline">Are you a property broker? List places for owners on Relok</Link>
      )}
      {(type === 'owner' || isBroker) && (
        <Link href="/places" className="inline-block text-sm font-medium text-brand hover:underline">Open My places</Link>
      )}

      <div className="space-y-2 border-t border-line pt-4">
        <h3 className="text-sm font-medium text-ink">Where you live</h3>
        {rows.length === 0 ? (
          <p className="text-xs text-muted">
            If you live in a place listed on Relok, open it and tap "I live here". The owner confirms, and you choose whether
            people browsing can see your first name and job.
          </p>
        ) : (
          <ul className="space-y-3">
            {rows.map((r) => (
              <li key={r.id} className="rounded-lg border border-line p-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/rooms/${r.property_id}`} prefetch={false} className="font-medium text-ink hover:underline">{r.title}</Link>
                  {r.status === 'pending' ? <Badge tone="warn">Waiting for owner</Badge> : <Badge tone="brand">Confirmed</Badge>}
                </div>
                <p className="text-xs text-muted">{[r.locality, r.city].filter(Boolean).join(', ')}{r.owner_name ? ` · owner ${r.owner_name}` : ''}</p>
                <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-body">
                  <input
                    type="checkbox"
                    checked={r.show_on_listing}
                    disabled={busy === r.id}
                    onChange={(e) => change(r, e.target.checked ? 'show' : 'hide')}
                    className="size-4 accent-[var(--color-brand)]"
                  />
                  Show my first name and job on the listing
                </label>
                <div className="mt-2">
                  <Button variant="secondary" size="sm" fullWidth={false} isLoading={busy === r.id} onClick={() => change(r, 'leave')}>
                    {r.status === 'pending' ? 'Cancel request' : 'I no longer live here'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && <FormAlert>{error}</FormAlert>}
    </section>
  );
}
