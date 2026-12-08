"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BadgeCheck, Handshake, Send } from 'lucide-react';
import { becomeBroker } from '@/actions/account.actions';
import { getPartnerHome, requestOwnerConsent, type PartnerListing } from '@/actions/partner.actions';
import { useServerData } from '@/hooks/useServerData';
import { Badge } from '@/components/ui/Badge';
import { Button, ButtonLink } from '@/components/ui/Button';
import { FormAlert, Input, selectClasses } from '@/components/ui/Input';
import { rupees } from '@/lib/format';

const CONSENT = { pending: ['Waiting for the owner', 'warn'], confirmed: ['Owner approved', 'brand'], declined: ['Owner declined', 'danger'], revoked: ['Owner withdrew approval', 'danger'] } as const;

/** Not a broker yet: what it means, and the one-way switch. */
export function BecomeBroker() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="space-y-3 rounded-xl border border-line bg-white p-5 text-sm">
      <Handshake className="size-6 text-brand" aria-hidden />
      <p className="text-base font-medium text-ink">List places for owners, openly</p>
      <ul className="list-disc space-y-1 pl-5 text-body">
        <li>Get verified with your PAN (and GST or RERA if you have them).</li>
        <li>Each listing needs the owner&apos;s approval: Relok texts them a link and a code.</li>
        <li>Your brokerage is shown upfront, at most 2 months&apos; rent. Tenants trust listings like this more.</li>
      </ul>
      <p className="text-xs text-muted">A broker account cannot switch back to a tenant or owner account. Write to Relok if you need that.</p>
      {error && <FormAlert>{error}</FormAlert>}
      <Button fullWidth={false} isLoading={busy} onClick={async () => {
        setBusy(true); setError('');
        const res = await becomeBroker();
        setBusy(false);
        if (res.success) router.refresh(); else setError(res.error);
      }}>Switch to a broker account</Button>
    </div>
  );
}

/** The broker's home (migration 046): verification, and owner consent for each listing. */
export function PartnerView({ initial }: { initial: Awaited<ReturnType<typeof getPartnerHome>> }) {
  const data = useServerData(() => getPartnerHome(), [], initial);
  const d = data.data;
  if (!d) return <FormAlert>{data.error || 'Could not load.'}</FormAlert>;
  return (
    <div className="space-y-6">
      <div className={`flex flex-wrap items-center gap-3 rounded-xl border p-4 text-sm ${d.verified ? 'border-brand/30 bg-brand-soft/40' : 'border-amber-200 bg-warn-soft'}`}>
        <BadgeCheck className="size-5 text-brand" aria-hidden />
        <span className="flex-1 text-ink">{d.verified ? 'You are a verified broker.' : 'Get verified to put listings live: upload your PAN on the Get verified page.'}</span>
        {!d.verified && <ButtonLink href="/profile#verify" size="sm" fullWidth={false}>Get verified</ButtonLink>}
      </div>
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-ink">Your listings</h2>
        <ButtonLink href="/post" size="sm" variant="secondary" fullWidth={false}>Add a listing</ButtonLink>
      </div>
      {d.listings.length === 0 ? <p className="text-sm text-muted">No listings yet. Add one, then ask the owner to approve it here.</p> : (
        <ul className="space-y-3">{d.listings.map((l) => <ListingConsent key={l.id} l={l} smsReady={d.smsReady} onChanged={data.reload} />)}</ul>
      )}
    </div>
  );
}

function ListingConsent({ l, smsReady, onChanged }: { l: PartnerListing; smsReady: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(l.consent?.owner_name ?? '');
  const [phone, setPhone] = useState('');
  const [months, setMonths] = useState(String(l.consent?.brokerage_months ?? 1));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const c = l.consent;
  const [label, tone] = c ? CONSENT[c.status as keyof typeof CONSENT] : ['Owner not asked yet', 'neutral'] as const;
  return (
    <li className="rounded-xl border border-line bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1">
          <Link href={`/rooms/${l.id}`} className="font-medium text-ink hover:underline">{l.title}</Link>
          <span className="block text-xs text-muted">{[l.locality, l.city].filter(Boolean).join(', ')} · {rupees(l.monthly_rent)}/mo · {l.status === 'active' ? 'Live' : 'Not live'}</span>
        </span>
        <Badge tone={tone}>{label}</Badge>
      </div>
      {c?.status === 'confirmed' && l.status !== 'active' && <p className="mt-2 text-muted">Approved by {c.owner_name}. Put it live from My places once you are verified.</p>}
      {(!c || c.status !== 'confirmed') && (
        open ? (
          <div className="mt-3 space-y-2">
            {!smsReady && <FormAlert tone="info">Text messages to owners are being set up. You can fill this in, but it cannot be sent yet.</FormAlert>}
            <div className="flex flex-wrap items-end gap-2">
              <Input label="Owner's name" value={name} onChange={(e) => setName(e.target.value)} />
              <Input label="Owner's mobile" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
              <label className="flex flex-col gap-1.5 font-medium text-ink">Your brokerage
                <select value={months} onChange={(e) => setMonths(e.target.value)} className={`${selectClasses} font-normal`}>
                  {['0', '0.5', '1', '1.5', '2'].map((m) => <option key={m} value={m}>{m === '0' ? 'None' : `${m} month${m === '1' ? '' : 's'} rent`}</option>)}
                </select>
              </label>
              <Button size="sm" fullWidth={false} isLoading={busy} icon={<Send className="size-3.5" aria-hidden />} onClick={async () => {
                setBusy(true); setError('');
                const res = await requestOwnerConsent({ propertyId: l.id, ownerName: name, ownerPhone: phone, brokerageMonths: Number(months) });
                setBusy(false);
                if (!res.success) return setError(res.error);
                setSent(true); setOpen(false); onChanged();
              }}>Send to owner</Button>
            </div>
            <p className="text-xs text-muted">The owner gets a text with a link and a code. Only they can approve, from their own phone.</p>
          </div>
        ) : (
          <Button className="mt-3" size="sm" variant="secondary" fullWidth={false} onClick={() => setOpen(true)}>{c ? 'Ask the owner again' : 'Ask the owner to approve'}</Button>
        )
      )}
      {sent && <div className="mt-2"><FormAlert tone="success">Sent. The listing goes live once the owner approves and you are verified.</FormAlert></div>}
      {error && <div className="mt-2"><FormAlert>{error}</FormAlert></div>}
    </li>
  );
}
