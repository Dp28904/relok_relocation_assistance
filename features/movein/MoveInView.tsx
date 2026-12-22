"use client";

import React, { useState } from 'react';
import { Phone, Truck } from 'lucide-react';
import { cancelService, getMoveIn, requestService, type Vendor } from '@/actions/movein.actions';
import { useServerData } from '@/hooks/useServerData';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, inputClasses } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/common/EmptyState';
import { rupees, shortDate } from '@/lib/format';
import { BOOKING_LABEL, SERVICE_CATEGORIES, categoryLabel } from '@/lib/movein';

const NETWORK_ERROR = 'Could not reach the server. Check your connection and try again.';

/** Move-in services (migration 042): pick a service, request it, Relok confirms with the vendor and a quote. */
export function MoveInView({ initial }: { initial: Awaited<ReturnType<typeof getMoveIn>> }) {
  const data = useServerData(() => getMoveIn(), [], initial);
  const [cat, setCat] = useState<string>('all');
  const [book, setBook] = useState<Vendor | null>(null);
  const [cancelling, setCancelling] = useState('');
  const [error, setError] = useState('');
  const cancel = async (bookingId: string) => {
    setCancelling(bookingId); setError('');
    const res = await cancelService({ bookingId }).catch(() => ({ success: false as const, error: NETWORK_ERROR }));
    setCancelling('');
    if (!res.success) setError(res.error);
    data.reload();
  };
  const d = data.data;
  if (!d) return <FormAlert>{data.error || 'Could not load.'}</FormAlert>;
  const vendors = d.vendors.filter((v) => cat === 'all' || v.category === cat);
  const cats = SERVICE_CATEGORIES.filter((c) => d.vendors.some((v) => v.category === c.key));

  return (
    <div className="space-y-8">
      {d.bookings.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-semibold text-ink">Your bookings</h2>
          {error && <FormAlert>{error}</FormAlert>}
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">
            {d.bookings.map((b) => (
              <li key={b.id} className="px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-ink">{categoryLabel(b.category)}{b.vendor_name ? ` · ${b.vendor_name}` : ''}</span>
                    <span className="block text-xs text-muted">{b.preferred_date ? `For ${shortDate(b.preferred_date)}` : 'Date to agree'}{b.quoted_amount ? ` · quote ${rupees(b.quoted_amount)}` : ''}</span>
                  </span>
                  <Badge tone={b.status === 'confirmed' ? 'brand' : b.status === 'requested' ? 'warn' : 'neutral'}>{BOOKING_LABEL[b.status]}</Badge>
                  {(b.status === 'requested' || b.status === 'confirmed') && (
                    <button type="button" disabled={!!cancelling} className="text-xs text-muted underline hover:text-ink cursor-pointer disabled:opacity-50" onClick={() => cancel(b.id)}>{cancelling === b.id ? 'Cancelling…' : 'Cancel'}</button>
                  )}
                </div>
                {b.status === 'requested' && <p className="mt-1 text-xs text-muted">Relok is checking with the vendor. We will confirm the time and price, usually within a working day.</p>}
                {b.contact && (b.contact.phone || b.contact.email) && (
                  <p className="mt-2 flex items-center gap-2 rounded-lg bg-canvas p-2 text-body">
                    <Phone className="size-4 text-muted" aria-hidden /> {b.contact.phone}{b.contact.email ? ` · ${b.contact.email}` : ''}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-ink">Services</h2>
        <div className="flex flex-wrap gap-2">
          {[{ key: 'all', label: 'All' }, ...cats].map((c) => (
            <button key={c.key} type="button" aria-pressed={cat === c.key} onClick={() => setCat(c.key)}
              className={`rounded-full border px-3 py-1.5 text-sm transition-colors cursor-pointer ${cat === c.key ? 'border-brand bg-brand-soft text-ink' : 'border-line bg-white text-body hover:bg-canvas'}`}>
              {c.label}
            </button>
          ))}
        </div>
        {vendors.length === 0 ? (
          <EmptyState icon={Truck} title="No services listed yet" description="Relok is adding vetted local vendors. Ask your coordinator if you need something now." />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {vendors.map((v) => (
              <li key={v.id} className="flex flex-col rounded-xl border border-line bg-white p-4 text-sm">
                <span className="text-xs text-muted">{categoryLabel(v.category)}</span>
                <span className="mt-0.5 font-medium text-ink">{v.name}</span>
                {v.description && <span className="mt-1 text-body">{v.description}</span>}
                <span className="mt-2 text-ink">{v.price_from != null ? `From ${rupees(v.price_from)}${v.price_unit ? ` ${v.price_unit}` : ''}` : 'Price on request'}</span>
                <Button className="mt-3" size="sm" fullWidth={false} onClick={() => setBook(v)}>Request</Button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted">Booked through Relok: we agree the price with the vendor and stay in the loop if anything goes wrong.</p>
      </section>

      {book && <RequestDialog vendor={book} onClose={() => setBook(null)} onDone={() => { setBook(null); data.reload(); }} />}
    </div>
  );
}

function RequestDialog({ vendor, onClose, onDone }: { vendor: Vendor; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Modal open onClose={onClose} title={`Request: ${vendor.name}`} description="Tell us what you need. Relok confirms the time and price with the vendor, then shares their contact."
      footer={<div className="flex justify-end gap-2">
        <Button variant="secondary" fullWidth={false} onClick={onClose}>Cancel</Button>
        <Button fullWidth={false} isLoading={busy} onClick={async () => {
          setBusy(true); setError('');
          const res = await requestService({ vendorId: vendor.id, date: date || undefined, details: details || undefined })
            .catch(() => ({ success: false as const, error: NETWORK_ERROR }));
          setBusy(false);
          if (res.success) onDone(); else setError(res.error);
        }}>Send request</Button>
      </div>}>
      <div className="space-y-3">
        {error && <FormAlert>{error}</FormAlert>}
        <Input label="Preferred date (optional)" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Details
          <textarea rows={3} maxLength={1000} value={details} onChange={(e) => setDetails(e.target.value)}
            placeholder={vendor.category === 'movers' ? 'From where to where, flat size, lift or stairs…' : 'What you need, when, anything special…'} className={`${inputClasses} h-auto py-2 font-normal`} />
        </label>
      </div>
    </Modal>
  );
}
