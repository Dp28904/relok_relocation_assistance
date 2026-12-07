"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { CalendarPlus, MapPin, Video } from 'lucide-react';
import { requestVisit } from '@/actions/visits.actions';
import { Button } from '@/components/ui/Button';
import { FormAlert, inputClasses } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';

/** "2026-12-12T17:30" for a datetime-local input, rounded up to the next half hour, at least 3 hours ahead. */
function defaultSlot(daysAhead: number) {
  const d = new Date(Date.now() + 3 * 3600_000 + daysAhead * 86_400_000);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * "Book a visit" (migration 037): in person or by video, up to three suggested times. The owner picks one.
 * The exact address opens 3 hours before a confirmed in-person visit.
 */
export function BookVisitButton({ listingId, ownerFirstName }: { listingId: string; ownerFirstName: string }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'in_person' | 'video'>('in_person');
  const [times, setTimes] = useState<string[]>([defaultSlot(1), '', '']);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const send = async () => {
    setError('');
    const chosen = times.filter(Boolean).map((t) => new Date(t).toISOString());
    if (!chosen.length) return setError('Suggest at least one time.');
    setBusy(true);
    const res = await requestVisit({ propertyId: listingId, kind, times: chosen, note: note || undefined });
    setBusy(false);
    if (res.success) setSent(true);
    else setError(res.error);
  };

  if (sent) {
    return (
      <FormAlert tone="success">
        Visit requested. {ownerFirstName} will pick a time; we will email you. See it in <Link href="/visits" className="underline">Visits</Link>.
      </FormAlert>
    );
  }

  return (
    <>
      <Button variant="secondary" size="lg" icon={<CalendarPlus className="size-4" aria-hidden />} onClick={() => setOpen(true)}>
        Book a visit
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Book a visit"
        description={`Suggest up to three times. ${ownerFirstName} picks one. The exact address opens 3 hours before an in-person visit.`}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" fullWidth={false} onClick={() => setOpen(false)}>Cancel</Button>
            <Button fullWidth={false} isLoading={busy} onClick={send}>Send request</Button>
          </div>
        }
      >
        <div className="space-y-4">
          {error && <FormAlert>{error}</FormAlert>}
          <div role="radiogroup" aria-label="Visit type" className="grid grid-cols-2 gap-2">
            {([['in_person', 'In person', MapPin], ['video', 'Video call', Video]] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" role="radio" aria-checked={kind === id} onClick={() => setKind(id)}
                className={`flex items-center gap-2 rounded-lg border p-3 text-sm transition-colors cursor-pointer ${kind === id ? 'border-brand bg-brand-soft' : 'border-line hover:bg-canvas'}`}>
                <Icon className="size-4 text-brand" aria-hidden /> {label}
              </button>
            ))}
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-ink">Times that work for you</legend>
            {times.map((t, i) => (
              <input key={i} type="datetime-local" aria-label={`Time ${i + 1}`} value={t} min={defaultSlot(0).slice(0, 16)}
                onChange={(e) => setTimes((all) => all.map((x, j) => (j === i ? e.target.value : x)))} className={inputClasses} />
            ))}
          </fieldset>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            Note (optional)
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500}
              placeholder="Who is coming, anything you want to see…" className={`${inputClasses} h-auto py-2 font-normal`} />
          </label>
          <p className="text-xs text-muted">Visit before you pay anything. Relok never asks for a token amount before a visit.</p>
        </div>
      </Modal>
    </>
  );
}
