"use client";

import React, { useState } from 'react';
import { saveResident } from '@/actions/residents.actions';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, inputClasses } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { parseAmount } from '@/features/post/lib/form';
import type { PlaceResident } from '@/lib/types/owner';

/** Add or edit a person living in one of your places. Everything here is private to you. */
export function ResidentDialog({
  propertyId,
  placeTitle,
  resident,
  onClose,
  onSaved,
}: {
  propertyId: string;
  placeTitle: string;
  resident?: PlaceResident;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({
    name: resident?.name ?? '',
    occupation: resident?.occupation ?? '',
    phone: resident?.phone ?? '',
    moveIn: resident?.move_in ?? '',
    leaseEnd: resident?.lease_end ?? '',
    rent: resident?.rent != null ? String(resident.rent) : '',
    deposit: resident?.deposit_paid != null ? String(resident.deposit_paid) : '',
    notes: resident?.notes ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k: keyof typeof f, v: string) => { setF((s) => ({ ...s, [k]: v })); setError(''); };

  const submit = async () => {
    if (!f.name.trim()) return setError('Enter their name.');
    setBusy(true);
    const res = await saveResident({
      id: resident?.id,
      propertyId,
      name: f.name,
      occupation: f.occupation,
      phone: f.phone,
      moveIn: f.moveIn || null,
      leaseEnd: f.leaseEnd || null,
      rent: parseAmount(f.rent),
      depositPaid: parseAmount(f.deposit),
      notes: f.notes,
    });
    setBusy(false);
    if (!res.success) return setError(res.error);
    onSaved();
    onClose();
  };

  return (
    <Modal
      open
      onClose={() => !busy && onClose()}
      title={resident ? `Edit ${resident.name}` : 'Add someone who lives here'}
      description={placeTitle}
      footer={
        <>
          <Button variant="secondary" fullWidth={false} onClick={onClose} disabled={busy}>Cancel</Button>
          <Button fullWidth={false} isLoading={busy} onClick={submit}>Save</Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="rounded-lg bg-canvas px-3 py-2 text-xs text-muted">
          Only you can see these details, including their phone number, rent and notes. They are never shown on the listing. People
          who are on Relok can choose to show their first name and job there.
        </p>
        <Input label="Name" value={f.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="What they do" value={f.occupation} onChange={(e) => set('occupation', e.target.value)} placeholder="Student, engineer…" />
          <Input label="Phone" inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="Optional" />
          <Input label="Moved in" type="date" value={f.moveIn} onChange={(e) => set('moveIn', e.target.value)} />
          <Input label="Agreement ends" type="date" value={f.leaseEnd} onChange={(e) => set('leaseEnd', e.target.value)} helperText="We remind you before it ends" />
          <Input label="Rent they pay (₹ a month)" inputMode="numeric" value={f.rent} onChange={(e) => set('rent', e.target.value)} />
          <Input label="Deposit paid (₹)" inputMode="numeric" value={f.deposit} onChange={(e) => set('deposit', e.target.value)} />
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink">Private notes</span>
          <textarea
            value={f.notes}
            onChange={(e) => set('notes', e.target.value)}
            maxLength={500}
            rows={3}
            className={inputClasses}
            placeholder="e.g. Pays on the 1st by UPI. Has a two-wheeler."
          />
        </label>
        {error && <FormAlert>{error}</FormAlert>}
      </div>
    </Modal>
  );
}
