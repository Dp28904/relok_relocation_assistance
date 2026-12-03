"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { CalendarCheck, KeyRound, Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { deleteProperty, setListingLifecycle, updateProperty } from '@/actions/property.actions';
import { freshnessOf } from '@/lib/listing-freshness';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';

/**
 * Owner controls under one of their own listings: edit, pause or resume, mark as rented, delete.
 * Also shows where the listing is in its 30-day "still available?" cycle, with a one-tap confirm.
 */
export function ListingManageBar({
  id,
  status,
  title,
  filledAt,
  autoPausedAt,
  lastConfirmedAt,
  needsPayment = false,
  onChanged,
}: {
  id: string;
  status: string;
  title: string;
  filledAt?: string | null;
  autoPausedAt?: string | null;
  lastConfirmedAt?: string | null;
  /** Waiting for its payment (paid listings): the payment is made on My places. */
  needsPayment?: boolean;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);

  const fresh = freshnessOf({ status, filledAt, autoPausedAt, lastConfirmedAt, needsPayment });
  const paused = status === 'paused';

  const lifecycle = async (action: 'renew' | 'rented') => {
    setBusy(true);
    setError('');
    const res = await setListingLifecycle({ id, action });
    setBusy(false);
    if (res.success) onChanged();
    else setError(res.error);
  };

  const toggle = async () => {
    setBusy(true);
    setError('');
    const res = await updateProperty({ id, changes: { status: paused ? 'active' : 'paused' } });
    setBusy(false);
    if (res.success) onChanged();
    else setError(res.error);
  };

  const remove = async () => {
    setBusy(true);
    const res = await deleteProperty({ id });
    setBusy(false);
    if (res.success) {
      setConfirm(false);
      onChanged();
    } else setError(res.error);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {fresh.state === 'unpaid' && <Badge tone="warn">Awaiting payment: not live yet</Badge>}
        {fresh.state === 'rented' && <Badge tone="neutral">Rented: hidden from search</Badge>}
        {fresh.state === 'expired' && <Badge tone="warn">Paused: not confirmed for 30 days</Badge>}
        {fresh.state === 'paused' && <Badge tone="warn">Paused: hidden from search</Badge>}
        {fresh.state === 'live' && fresh.expiringSoon && (
          <Badge tone="warn">{fresh.daysLeft === 0 ? 'Pauses today unless confirmed' : `Pauses in ${fresh.daysLeft} day${fresh.daysLeft === 1 ? '' : 's'} unless confirmed`}</Badge>
        )}
        <Link
          href={`/rooms/${id}/edit`}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[13px] font-medium text-ink hover:bg-canvas"
        >
          <Pencil className="size-3.5" aria-hidden /> Edit
        </Link>
        {fresh.state === 'unpaid' && (
          <Link
            href="/places"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-brand px-3 text-[13px] font-medium text-white hover:opacity-90"
          >
            Pay in My places
          </Link>
        )}
        {(fresh.state === 'rented' || fresh.state === 'expired' || (fresh.state === 'live' && fresh.expiringSoon)) && (
          <Button size="sm" fullWidth={false} isLoading={busy} onClick={() => lifecycle('renew')} icon={<CalendarCheck className="size-3.5" aria-hidden />}>
            {fresh.state === 'live' ? 'Still available' : fresh.state === 'rented' ? 'Available again' : 'Renew listing'}
          </Button>
        )}
        {fresh.state === 'live' && (
          <Button variant="secondary" size="sm" fullWidth={false} isLoading={busy} onClick={() => lifecycle('rented')} icon={<KeyRound className="size-3.5" aria-hidden />}>
            Mark as rented
          </Button>
        )}
        {fresh.state !== 'rented' && fresh.state !== 'expired' && fresh.state !== 'unpaid' && (
          <Button variant="secondary" size="sm" fullWidth={false} isLoading={busy} onClick={toggle} icon={paused ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}>
            {paused ? 'Resume' : 'Pause'}
          </Button>
        )}
        <Button variant="danger" size="sm" fullWidth={false} onClick={() => setConfirm(true)} icon={<Trash2 className="size-3.5" aria-hidden />}>
          Delete
        </Button>
      </div>
      {error && <FormAlert>{error}</FormAlert>}

      <Modal
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Delete this listing?"
        description={title}
        footer={
          <>
            <Button variant="secondary" fullWidth={false} onClick={() => setConfirm(false)}>
              Keep it
            </Button>
            <Button variant="danger" fullWidth={false} isLoading={busy} onClick={remove}>
              Delete listing
            </Button>
          </>
        }
      >
        <p className="text-sm text-body">
          It will disappear from search and people will no longer be able to message you about it. If the room was just
          rented, this is the right choice. To hide it for a while, use Pause instead.
        </p>
      </Modal>
    </div>
  );
}
