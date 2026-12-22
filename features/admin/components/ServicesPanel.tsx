"use client";

import React, { useState } from 'react';
import { staffListBookings, staffListVendors, staffSaveVendor, staffUpdateBooking, type StaffBooking, type StaffVendor } from '@/actions/movein.actions';
import { useServerData } from '@/hooks/useServerData';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, selectClasses } from '@/components/ui/Input';
import { formatRupees } from '@/lib/billing';
import { rupees, shortDate } from '@/lib/format';
import { BOOKING_LABEL, SERVICE_CATEGORIES, categoryLabel, type BookingStatus } from '@/lib/movein';
import { parseAmount } from '@/features/post/lib/form';
import type { Runner } from '../nav';
import { LoadingBlock, SegTabs } from './kit';

/** Move-in services (migration 042): vendors and bookings. Staff confirm each request with the vendor and a quote. */
export function ServicesPanel({ run }: { run: Runner }) {
  const [view, setView] = useState<'requested' | 'confirmed' | 'completed' | 'all' | 'vendors'>('requested');
  const bookings = useServerData(() => staffListBookings({ status: view === 'all' || view === 'vendors' ? undefined : view }), [view]);
  const vendors = useServerData(() => staffListVendors(), []);
  const earned = (bookings.data ?? []).reduce((s, b) => s + (b.commission_paise ?? 0), 0);

  return (
    <section className="space-y-4">
      <SegTabs label="Bookings" value={view} onChange={setView}
        items={[{ id: 'requested', label: 'New requests', alert: true }, { id: 'confirmed', label: 'Confirmed' }, { id: 'completed', label: 'Done' }, { id: 'all', label: 'All' }, { id: 'vendors', label: 'Vendors' }]} />
      {view === 'vendors' ? <Vendors list={vendors} run={run} /> : (
        <>
          {view === 'completed' && <p className="text-sm text-muted">Commission on the bookings shown: <strong className="text-ink">{formatRupees(earned)}</strong></p>}
          {bookings.isLoading && !bookings.data ? <LoadingBlock rows={2} /> : bookings.error && !bookings.data ? <FormAlert>{bookings.error}</FormAlert> : !bookings.data?.length ? <p className="text-sm text-muted">Nothing here.</p> : (
            <ul className="space-y-3">{bookings.data.map((b) => <BookingCard key={b.id} b={b} run={run} onDone={bookings.reload} />)}</ul>
          )}
        </>
      )}
    </section>
  );
}

function BookingCard({ b, run, onDone }: { b: StaffBooking; run: Runner; onDone: () => void }) {
  const [quote, setQuote] = useState(b.quoted_amount ? String(b.quoted_amount) : '');
  const [final, setFinal] = useState(b.final_amount ? String(b.final_amount) : '');
  const [note, setNote] = useState(b.staff_note ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const n = (v: string) => parseAmount(v) ?? undefined;
  const go = async (status: BookingStatus) => {
    setError(''); setBusy(status);
    const err = await run(() => staffUpdateBooking({ bookingId: b.id, status, quoted: n(quote), final: n(final), note: note || undefined }), onDone);
    setBusy('');
    if (err) setError(err);
  };
  return (
    <li className="rounded-xl border border-line bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1 font-medium text-ink">{categoryLabel(b.category)} · {b.vendor_name}</span>
        <Badge tone={b.status === 'requested' ? 'warn' : b.status === 'completed' ? 'brand' : 'neutral'}>{BOOKING_LABEL[b.status]}</Badge>
      </div>
      <p className="mt-1 text-muted">{b.member_name ?? 'Member'} · {b.member_email} · {b.preferred_date ? `for ${shortDate(b.preferred_date)}` : 'no date'} · asked {shortDate(b.created_at)}</p>
      {b.details && <p className="mt-2 whitespace-pre-line rounded-lg bg-canvas p-2.5 text-body">{b.details}</p>}
      {b.commission_paise != null && <p className="mt-2 text-ink">Final {b.final_amount != null ? rupees(b.final_amount) : '—'} · commission {formatRupees(b.commission_paise)}</p>}
      {error && <div className="mt-2"><FormAlert>{error}</FormAlert></div>}
      {b.status !== 'completed' && b.status !== 'cancelled' && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Input label="Quote, ₹" inputMode="numeric" value={quote} onChange={(e) => setQuote(e.target.value)} />
          {b.status === 'confirmed' && <Input label="Final amount, ₹" inputMode="numeric" value={final} onChange={(e) => setFinal(e.target.value)} />}
          <Input label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
          {b.status === 'requested' && <Button size="sm" fullWidth={false} isLoading={busy === 'confirmed'} disabled={!!busy} onClick={() => go('confirmed')}>Confirm with quote</Button>}
          {b.status === 'confirmed' && <Button size="sm" fullWidth={false} isLoading={busy === 'completed'} disabled={!!busy} onClick={() => go('completed')}>Mark done</Button>}
          <Button size="sm" variant="secondary" fullWidth={false} isLoading={busy === 'cancelled'} disabled={!!busy} onClick={() => go('cancelled')}>Cancel</Button>
        </div>
      )}
    </li>
  );
}

function Vendors({ list, run }: { list: { data: StaffVendor[] | null; error: string | null; reload: () => void }; run: Runner }) {
  const empty = { name: '', category: 'movers', description: '', priceFrom: '', priceUnit: '', commission: '10', phone: '', email: '' };
  const [f, setF] = useState(empty);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const toggle = async (v: StaffVendor) => {
    setError(''); setBusy(v.id);
    const err = await run(() => staffSaveVendor({ id: v.id, name: v.name, category: v.category as 'movers', commissionPct: Number(v.commission_pct), active: !v.active }), list.reload);
    setBusy('');
    if (err) setError(err);
  };
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((x) => ({ ...x, [k]: e.target.value }));
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setError(''); setBusy('add');
    const err = await run(() => staffSaveVendor({ name: f.name, category: f.category as 'movers', description: f.description || undefined,
      priceFrom: parseAmount(f.priceFrom) ?? undefined, priceUnit: f.priceUnit || undefined,
      commissionPct: Number(f.commission), phone: f.phone, email: f.email, active: true }), () => { setF(empty); list.reload(); });
    setBusy('');
    if (err) setError(err);
  };
  return (
    <div className="space-y-4">
      <form onSubmit={add} className="space-y-3 rounded-xl border border-line bg-white p-4" noValidate>
        <h3 className="font-semibold text-ink">Add a vendor</h3>
        {error && <FormAlert>{error}</FormAlert>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Input label="Name" value={f.name} onChange={set('name')} />
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">Category
            <select value={f.category} onChange={set('category')} className={`${selectClasses} w-full font-normal`}>
              {SERVICE_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </label>
          <Input label="Commission %" inputMode="decimal" value={f.commission} onChange={set('commission')} />
          <Input label="Price from, ₹" inputMode="numeric" value={f.priceFrom} onChange={set('priceFrom')} />
          <Input label="Price unit (per move, per month…)" value={f.priceUnit} onChange={set('priceUnit')} />
          <Input label="Description" value={f.description} onChange={set('description')} />
          <Input label="Phone (members see it only after confirmation)" value={f.phone} onChange={set('phone')} />
          <Input label="Email" value={f.email} onChange={set('email')} />
        </div>
        <Button type="submit" fullWidth={false} isLoading={busy === 'add'} disabled={!!busy}>Add vendor</Button>
      </form>
      {list.error && !list.data && <FormAlert>{list.error}</FormAlert>}
      <ul className="divide-y divide-line rounded-xl border border-line bg-white text-sm">
        {(list.data ?? []).map((v) => (
          <li key={v.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
            <span className="flex-1"><span className="block text-ink">{v.name}</span><span className="block text-xs text-muted">{categoryLabel(v.category)} · {v.commission_pct}% · {v.contact_phone ?? 'no phone'}</span></span>
            {!v.active && <Badge>Inactive</Badge>}
            <button type="button" disabled={!!busy} className="text-xs text-brand hover:underline cursor-pointer disabled:opacity-50" onClick={() => toggle(v)}>
              {v.active ? 'Deactivate' : 'Activate'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
