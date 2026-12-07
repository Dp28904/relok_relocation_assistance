"use client";

import React, { useState } from 'react';
import { decideConsent, type ConsentPreview } from '@/actions/partner.actions';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input } from '@/components/ui/Input';
import { rupees } from '@/lib/format';

export function ConsentForm({ token, c }: { token: string; c: ConsentPreview }) {
  const [code, setCode] = useState('');
  const [status, setStatus] = useState(c.status);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const go = async (decision: 'approve' | 'decline' | 'revoke') => {
    setBusy(decision); setError('');
    const res = await decideConsent({ token, code: code || undefined, decision });
    setBusy('');
    if (!res.success) return setError(res.error);
    setStatus(res.data.outcome === 'approved' ? 'confirmed' : res.data.outcome);
  };
  return (
    <div className="mt-4 space-y-4">
      <div className="rounded-xl border border-line bg-white p-4">
        <p className="text-body">Hello {c.owner_name.split(' ')[0]}. <strong>{c.broker}</strong>{c.broker_verified ? ' (a Relok-verified broker)' : ''} wants to list your property on Relok:</p>
        <p className="mt-3 font-medium text-ink">{c.title}</p>
        <p className="text-muted">{[c.locality, c.city].filter(Boolean).join(', ')} · {rupees(c.rent)} a month</p>
        <p className="mt-3 text-body">Brokerage they will charge the tenant: <strong>{Number(c.brokerage_months) === 0 ? 'none' : `${c.brokerage_months} month${Number(c.brokerage_months) === 1 ? '' : 's'} of rent`}</strong>. It is shown on the listing.</p>
      </div>
      {error && <FormAlert>{error}</FormAlert>}
      {status === 'pending' && (
        <div className="space-y-3">
          <Input label={`Code sent by text to ${c.phone_hint}`} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <div className="flex flex-wrap gap-2">
            <Button fullWidth={false} isLoading={busy === 'approve'} disabled={code.length !== 6} onClick={() => go('approve')}>Approve</Button>
            <Button variant="secondary" fullWidth={false} isLoading={busy === 'decline'} onClick={() => go('decline')}>I did not ask for this: decline</Button>
          </div>
        </div>
      )}
      {status === 'confirmed' && (
        <div className="space-y-3">
          <FormAlert tone="success">You approved this listing. Keep this link: you can withdraw your approval here at any time, and the listing stops showing at once.</FormAlert>
          <Button variant="secondary" fullWidth={false} isLoading={busy === 'revoke'} onClick={() => go('revoke')}>Withdraw my approval</Button>
        </div>
      )}
      {status === 'declined' && <FormAlert tone="info">You declined. The listing will not go live.</FormAlert>}
      {status === 'revoked' && <FormAlert tone="info">You withdrew your approval. The listing no longer shows.</FormAlert>}
      <p className="text-xs text-muted">Relok never asks owners for money on this page.</p>
    </div>
  );
}
