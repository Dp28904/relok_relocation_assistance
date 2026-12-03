"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { deleteProperty, updateProperty } from '@/actions/property.actions';
import { Button } from '@/components/ui/Button';
import { FormAlert } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Badge } from '@/components/ui/Badge';

/** Owner controls under one of their own listings: edit, pause or resume, delete. */
export function ListingManageBar({
  id,
  status,
  title,
  onChanged,
}: {
  id: string;
  status: string;
  title: string;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState(false);

  const paused = status === 'paused';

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
        {paused && <Badge tone="warn">Paused: hidden from search</Badge>}
        <Link
          href={`/rooms/${id}/edit`}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[13px] font-medium text-ink hover:bg-canvas"
        >
          <Pencil className="size-3.5" aria-hidden /> Edit
        </Link>
        <Button variant="secondary" size="sm" fullWidth={false} isLoading={busy} onClick={toggle} icon={paused ? <Play className="size-3.5" aria-hidden /> : <Pause className="size-3.5" aria-hidden />}>
          {paused ? 'Resume' : 'Pause'}
        </Button>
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
