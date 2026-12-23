"use client";

import React, { useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import { staffDecideVerification, staffOpenDocument, staffVerificationQueue, type QueueItem } from '@/actions/verification.actions';
import { useServerData } from '@/hooks/useServerData';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, inputClasses } from '@/components/ui/Input';
import { EmptyState } from '@/components/common/EmptyState';
import { shortDate } from '@/lib/format';
import type { Runner } from '../nav';
import { LoadingBlock } from './kit';

const KIND = { identity: 'Aadhaar', pan: 'PAN', ownership: 'Owner verified', broker: 'Broker verified' } as const;

/** Verification queue (migration 045). Files open through 60-second links; every opening is logged. */
export function VerificationsPanel({ run }: { run: Runner }) {
  const q = useServerData(() => staffVerificationQueue(), []);
  if (q.isLoading && !q.data) return <LoadingBlock rows={2} />;
  if (q.error && !q.data) return <FormAlert>{q.error}</FormAlert>;
  if (!q.data?.length) return <EmptyState icon={BadgeCheck} title="Nothing to review" description="Uploaded Aadhaar, PAN, ownership and broker documents, and DigiLocker checks whose name did not match, appear here." />;
  return <ul className="space-y-3">{q.data.map((v) => <Item key={v.id} v={v} run={run} onDone={q.reload} />)}</ul>;
}

function Item({ v, run, onDone }: { v: QueueItem; run: Runner; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'' | 'approve' | 'reject'>('');
  const decide = async (approve: boolean) => {
    setError(''); setBusy(approve ? 'approve' : 'reject');
    const err = await run(() => staffDecideVerification({ id: v.id, approve, reason: reason || undefined }), onDone);
    setBusy('');
    if (err) setError(err);
  };
  return (
    <li className="rounded-xl border border-line bg-white p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1"><span className="block font-medium text-ink">{v.member_name ?? 'Member'}</span><span className="block text-xs text-muted">{v.member_email} · {shortDate(v.created_at)}</span></span>
        <Badge tone="warn">{KIND[v.kind]}</Badge>
      </div>
      {(v.kind === 'identity' || v.kind === 'pan') && <p className="mt-2 text-body">Profile name: <strong>{v.profile_name ?? '—'}</strong>{v.verified_name ? <> · DigiLocker name: <strong>{v.verified_name}</strong></> : ' · Check the name on the uploaded document'}</p>}
      {v.property_title && <p className="mt-2 text-body">Listing: {v.property_title}</p>}
      {v.doc_type && <p className="text-muted">Document: {v.doc_type.replace(/_/g, ' ')}</p>}
      {v.documents.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {v.documents.map((d, i) => (
            <button key={d.id} type="button" className="text-brand underline cursor-pointer" onClick={async () => {
              const res = await staffOpenDocument({ documentId: d.id }).catch(() => ({ success: false as const, error: 'Could not reach the server. Check your connection and try again.' }));
              if (res.success) window.open(res.data.url, '_blank', 'noopener'); else setError(res.error);
            }}>Open file {i + 1}</button>
          ))}
          <span className="text-xs text-muted">(link valid 60 seconds; opening is logged)</span>
        </div>
      )}
      {error && <div className="mt-2"><FormAlert>{error}</FormAlert></div>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Reason (needed to reject)" className={`${inputClasses} max-w-sm`} />
        <Button size="sm" fullWidth={false} isLoading={busy === 'approve'} disabled={!!busy} onClick={() => decide(true)}>Approve</Button>
        <Button size="sm" variant="secondary" fullWidth={false} isLoading={busy === 'reject'} disabled={!!busy} onClick={() => decide(false)}>Reject</Button>
      </div>
    </li>
  );
}
