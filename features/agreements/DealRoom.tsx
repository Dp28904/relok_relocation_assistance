"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { Check, FileText, Lock, PenLine } from 'lucide-react';
import {
  acceptAgreementTerms, cancelAgreement, getAgreement, sendAgreementForSigning, stubSignAgreement,
  updateAgreementTerms, waiveAgreementFee, type AgreementView,
} from '@/actions/agreements.actions';
import { useServerData } from '@/hooks/useServerData';
import { AfterSigning } from './AfterSigning';
import { payOnline } from '@/lib/payments/checkout-client';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, inputClasses } from '@/components/ui/Input';
import { rupees, shortDate } from '@/lib/format';
import { AGREEMENT_STATUS_LABEL, AGREEMENT_STEPS, endDate, stepIndex, type AgreementTerms } from '@/lib/agreements';

type Run = (label: string, fn: () => Promise<{ success: boolean; error?: string }>) => Promise<void>;

/** The deal room (migration 038): terms → fee → signing → signed, for the owner and the tenant. */
export function DealRoom({ id, initial, canPayOnline, canSign }: {
  id: string;
  initial: Awaited<ReturnType<typeof getAgreement>>;
  canPayOnline: boolean;
  /** An e-sign provider is set up on this server ('stub' outside production). */
  canSign: 'stub' | 'real' | null;
}) {
  const data = useServerData(() => getAgreement({ id }), [id], initial);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  /** The fee was paid in Checkout but the server has not confirmed it yet: do not offer to pay again. */
  const [feePending, setFeePending] = useState(false);
  /** Version of the terms (its hash) that has edits on screen that are not saved yet. */
  const [dirtyHash, setDirtyHash] = useState<string | null>(null);
  const a = data.data;
  if (!a) return <FormAlert>{data.error || 'Agreement not found.'}</FormAlert>;

  const run: Run = async (label, fn) => {
    setBusy(label);
    setError('');
    const res = await fn().catch(() => ({ success: false, error: 'Could not reach the server. Check your connection and try again.' }));
    setBusy('');
    if (!res.success) setError(res.error ?? 'That did not work.');
    data.reload();
  };

  const payFee = (label: string, product: 'agreement_share' | 'agreement_full') =>
    run(label, async () => {
      const r = await payOnline(product, a.id);
      if (r.status === 'pending') setFeePending(true);
      return r.status === 'failed' ? { success: false, error: r.error } : { success: true };
    });
  const unsaved = dirtyHash === a.terms_hash;

  const me = a.myRole === 'admin' ? null : a.parties.find((p) => p.role === a.myRole);
  const other = a.parties.find((p) => p.role !== a.myRole);
  const otherName = (a.myRole === 'owner' ? a.tenant.name : a.owner.name).split(' ')[0];
  const step = stepIndex(a.status);

  return (
    <div className="space-y-6">
      {/* Steps */}
      <ol className="flex flex-wrap items-center gap-2 text-sm">
        {AGREEMENT_STEPS.map((s, i) => (
          <li key={s.status} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${a.status !== 'cancelled' && i <= step ? 'bg-brand-soft text-ink' : 'bg-canvas text-muted'}`}>
            {a.status !== 'cancelled' && (i < step || a.status === 'signed') ? <Check className="size-3.5 text-brand" aria-hidden /> : <span className="text-xs">{i + 1}</span>}
            {s.label}
          </li>
        ))}
        <Badge tone={a.status === 'signed' ? 'brand' : a.status === 'cancelled' ? 'neutral' : 'warn'}>{AGREEMENT_STATUS_LABEL[a.status]}</Badge>
      </ol>

      <div className="rounded-xl border border-line bg-white p-4 text-sm">
        <p className="font-medium text-ink">
          {a.property.id ? <Link href={`/rooms/${a.property.id}`} className="hover:underline">{a.property.title}</Link> : a.property.title}
        </p>
        <p className="text-muted">{[a.property.locality, a.property.city].filter(Boolean).join(', ')}</p>
        <p className="mt-2 text-body">Owner (licensor): <strong>{a.owner.name}</strong> · Tenant (licensee): <strong>{a.tenant.name}</strong></p>
      </div>

      {error && <FormAlert>{error}</FormAlert>}

      {a.status === 'draft' && a.myRole !== 'admin' && <TermsEditor key={a.terms_hash} a={a} run={run} busy={busy} onDirty={(on) => setDirtyHash(on ? a.terms_hash : null)} />}
      {a.status !== 'draft' && <TermsSummary t={a.terms} />}

      {/* Accept */}
      {a.status === 'draft' && me && (
        <section className="rounded-xl border border-line bg-white p-4 text-sm">
          <h2 className="flex items-center gap-2 font-semibold text-ink"><Lock className="size-4 text-brand" aria-hidden /> Accept these terms</h2>
          <p className="mt-1 text-body">
            Both of you accept the same version and the terms lock. If either of you changes anything, both accept again.
          </p>
          <p className="mt-2 text-muted">
            You: {me.accepted_hash === a.terms_hash ? 'accepted' : 'not yet'} · {otherName}: {other?.accepted_hash === a.terms_hash ? 'accepted' : 'not yet'}
          </p>
          {me.accepted_hash !== a.terms_hash && (
            <Button className="mt-3" fullWidth={false} isLoading={busy === 'accept'} disabled={unsaved || !!busy} onClick={() => run('accept', () => acceptAgreementTerms({ id: a.id, hash: a.terms_hash }))}>
              I accept these terms
            </Button>
          )}
          {unsaved && <p className="mt-2 text-muted">You have changes that are not saved. Save them first, so that you accept what you see.</p>}
        </section>
      )}

      {/* Fee */}
      {a.status === 'terms_locked' && (
        <section className="rounded-xl border border-line bg-white p-4 text-sm">
          <h2 className="font-semibold text-ink">Agreement fee</h2>
          <p className="mt-1 text-body">
            ₹249 each, or one of you pays ₹499. It covers drafting, online signing with Aadhaar OTP and a copy for both of you. Stamp duty is extra and will be shown before you pay once confirmed.
          </p>
          {a.myRole !== 'admin' && (a.myPaidShare ? (
            <p className="mt-2 font-medium text-ink">You have paid. Waiting for {otherName} to pay their share.</p>
          ) : feePending ? (
            <p role="status" className="mt-2 font-medium text-ink">Payment received, confirming with the bank. This usually takes a minute; no need to pay again.</p>
          ) : canPayOnline ? (
            <div className="mt-3 flex flex-wrap gap-2">
              <Button fullWidth={false} isLoading={busy === 'share'} disabled={!!busy} onClick={() => payFee('share', 'agreement_share')}>
                Pay my share, ₹249
              </Button>
              <Button variant="secondary" fullWidth={false} isLoading={busy === 'full'} disabled={!!busy} onClick={() => payFee('full', 'agreement_full')}>
                Pay the whole fee, ₹499
              </Button>
            </div>
          ) : (
            <p className="mt-2 text-muted">Online payment is being set up. Pay the fee by UPI to Relok and write to us from Help with the reference; we will mark it paid.</p>
          ))}
          {a.myRole === 'admin' && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why (e.g. paid by UPI, UTR …)" className={`${inputClasses} max-w-sm`} />
              <Button fullWidth={false} isLoading={busy === 'waive'} disabled={note.trim().length < 3} onClick={() => run('waive', () => waiveAgreementFee({ id: a.id, note }))}>
                Mark fee as paid (admin)
              </Button>
            </div>
          )}
        </section>
      )}

      {/* Send for signing */}
      {a.status === 'ready' && a.myRole !== 'admin' && (
        <section className="rounded-xl border border-line bg-white p-4 text-sm">
          <h2 className="font-semibold text-ink">Send for signing</h2>
          <p className="mt-1 text-body">Relok prepares the agreement and invites both of you to sign online with your Aadhaar OTP.</p>
          {canSign ? (
            <Button className="mt-3" fullWidth={false} isLoading={busy === 'send'} onClick={() => run('send', () => sendAgreementForSigning({ id: a.id }))}>
              Send for signing
            </Button>
          ) : (
            <p className="mt-2 text-muted">Online signing is being set up. We will email you both as soon as you can sign.</p>
          )}
        </section>
      )}

      {/* Signing */}
      {a.status === 'signing' && (
        <section className="rounded-xl border border-line bg-white p-4 text-sm">
          <h2 className="flex items-center gap-2 font-semibold text-ink"><PenLine className="size-4 text-brand" aria-hidden /> Signing</h2>
          <p className="mt-1 text-muted">
            Owner: {a.parties.find((p) => p.role === 'owner')?.signed_at ? 'signed' : 'not yet'} · Tenant: {a.parties.find((p) => p.role === 'tenant')?.signed_at ? 'signed' : 'not yet'}
          </p>
          {me && !me.signed_at && canSign === 'stub' && (
            <>
              <p className="mt-2 rounded-lg bg-warn-soft p-2.5 text-xs text-ink">Test signing: this server uses a stand-in instead of Aadhaar e-sign. It is not a legal signature.</p>
              <Button className="mt-3" fullWidth={false} isLoading={busy === 'sign'} onClick={() => run('sign', () => stubSignAgreement({ id: a.id }))}>Sign now (test)</Button>
            </>
          )}
          {me && !me.signed_at && canSign === 'real' && <p className="mt-2 text-body">Check your email for the signing link from our e-sign partner.</p>}
        </section>
      )}

      {/* Signed */}
      {a.status === 'signed' && (
        <section className="rounded-xl border border-brand/30 bg-brand-soft/40 p-4 text-sm">
          <h2 className="font-semibold text-ink">Signed by both of you{a.signed_at ? ` on ${shortDate(a.signed_at)}` : ''}</h2>
          <p className="mt-1 text-body">You can now share phone numbers in your Relok chat. Next: tenant police registration and the move-in record.</p>
        </section>
      )}
      {a.status === 'signed' && <AfterSigning id={a.id} role={a.myRole} terms={a.terms} otherName={otherName} />}

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Link href={`/agreement-document/${a.id}`} target="_blank" className="inline-flex items-center gap-1.5 text-brand hover:underline">
          <FileText className="size-4" aria-hidden /> {a.status === 'signed' ? 'View the signed agreement' : 'Preview the agreement'}
        </Link>
        {['draft', 'terms_locked', 'ready'].includes(a.status) && a.myRole !== 'admin' && (
          <button type="button" disabled={!!busy} onClick={() => run('cancel', () => cancelAgreement({ id: a.id }))} className="text-muted underline hover:text-danger cursor-pointer">
            Cancel this agreement
          </button>
        )}
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-muted">History</summary>
        <ul className="mt-2 space-y-1 text-body">
          {a.events.map((e, i) => <li key={i}>{shortDate(e.created_at)} · {e.event.replace(/_/g, ' ')}</li>)}
        </ul>
      </details>
    </div>
  );
}

function TermsSummary({ t }: { t: AgreementTerms }) {
  const rows: [string, string][] = [
    ['Monthly rent', rupees(t.rent)],
    ['Security deposit', rupees(t.deposit)],
    ['Maintenance', t.maintenance ? `${rupees(t.maintenance)} a month` : 'Included'],
    ['Period', `${t.months} months, ${shortDate(t.start_date)} to ${shortDate(endDate(t.start_date, t.months))}`],
    ['Rent due', `By the ${t.rent_due_day ?? 5}th of each month`],
    ['Notice', `${t.notice_days ?? 30} days`],
    ['Lock-in', t.lock_in_months ? `${t.lock_in_months} months` : 'None'],
    ['Occupants', String(t.occupants ?? 1)],
  ];
  return (
    <section className="rounded-xl border border-line bg-white text-sm">
      <h2 className="border-b border-line px-4 py-3 font-semibold text-ink">Agreed terms</h2>
      <dl className="divide-y divide-line">
        {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 px-4 py-2.5"><dt className="text-muted">{k}</dt><dd className="text-right text-ink">{v}</dd></div>)}
        {t.furnishing && <div className="px-4 py-2.5"><dt className="text-muted">Furniture and fittings</dt><dd className="mt-1 whitespace-pre-line text-ink">{t.furnishing}</dd></div>}
        {t.extra_clauses && <div className="px-4 py-2.5"><dt className="text-muted">Other terms</dt><dd className="mt-1 whitespace-pre-line text-ink">{t.extra_clauses}</dd></div>}
      </dl>
    </section>
  );
}

function TermsEditor({ a, run, busy, onDirty }: { a: AgreementView; run: Run; busy: string; onDirty: (unsaved: boolean) => void }) {
  const t = a.terms;
  const [f, setF] = useState({
    rent: String(t.rent), deposit: String(t.deposit), maintenance: String(t.maintenance ?? 0), start_date: t.start_date,
    months: String(t.months), notice_days: String(t.notice_days ?? 30), lock_in_months: String(t.lock_in_months ?? 0),
    rent_due_day: String(t.rent_due_day ?? 5), occupants: String(t.occupants ?? 1), furnishing: t.furnishing ?? '',
    extra_clauses: t.extra_clauses ?? '', owner_address: t.owner_address ?? '', tenant_address: t.tenant_address ?? '',
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setF((x) => ({ ...x, [k]: e.target.value }));
    onDirty(true);
  };
  const n = (v: string) => Number(v.replace(/[^\d.]/g, '')) || 0;
  const save = () =>
    run('save', async () => {
      const res = await updateAgreementTerms({ id: a.id, terms: {
      rent: n(f.rent), deposit: n(f.deposit), maintenance: n(f.maintenance), start_date: f.start_date, months: n(f.months),
      notice_days: n(f.notice_days), lock_in_months: n(f.lock_in_months), rent_due_day: n(f.rent_due_day), occupants: n(f.occupants),
      furnishing: f.furnishing || undefined, extra_clauses: f.extra_clauses || undefined,
      owner_address: f.owner_address || undefined, tenant_address: f.tenant_address || undefined,
      } });
      if (res.success) onDirty(false);
      return res;
    });
  const mineAddress = a.myRole === 'owner' ? 'owner_address' : 'tenant_address';

  return (
    <section className="space-y-4 rounded-xl border border-line bg-white p-4">
      <h2 className="text-base font-semibold text-ink">Terms</h2>
      <p className="text-sm text-muted">Filled in from the listing. Either of you can change them until you both accept.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Input label="Monthly rent, ₹" inputMode="numeric" value={f.rent} onChange={set('rent')} />
        <Input label="Deposit, ₹" inputMode="numeric" value={f.deposit} onChange={set('deposit')} />
        <Input label="Maintenance, ₹ a month" inputMode="numeric" value={f.maintenance} onChange={set('maintenance')} />
        <Input label="Starts on" type="date" value={f.start_date} onChange={set('start_date')} />
        <Input label="Months (1 to 11)" inputMode="numeric" value={f.months} onChange={set('months')} />
        <Input label="Rent due by (day)" inputMode="numeric" value={f.rent_due_day} onChange={set('rent_due_day')} />
        <Input label="Notice, days" inputMode="numeric" value={f.notice_days} onChange={set('notice_days')} />
        <Input label="Lock-in, months" inputMode="numeric" value={f.lock_in_months} onChange={set('lock_in_months')} />
        <Input label="People living there" inputMode="numeric" value={f.occupants} onChange={set('occupants')} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Owner&apos;s permanent address{a.myRole === 'owner' ? ' (yours)' : ''}
          <textarea rows={2} maxLength={300} value={f.owner_address} onChange={set('owner_address')} disabled={mineAddress !== 'owner_address'} className={`${inputClasses} h-auto py-2 font-normal`} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Tenant&apos;s permanent address{a.myRole === 'tenant' ? ' (yours)' : ''}
          <textarea rows={2} maxLength={300} value={f.tenant_address} onChange={set('tenant_address')} disabled={mineAddress !== 'tenant_address'} className={`${inputClasses} h-auto py-2 font-normal`} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Furniture and fittings (optional)
          <textarea rows={2} maxLength={1000} value={f.furnishing} onChange={set('furnishing')} placeholder="2 beds, wardrobe, fridge, 3 fans…" className={`${inputClasses} h-auto py-2 font-normal`} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
          Other terms (optional)
          <textarea rows={2} maxLength={2000} value={f.extra_clauses} onChange={set('extra_clauses')} placeholder="No pets, painting charges on leaving…" className={`${inputClasses} h-auto py-2 font-normal`} />
        </label>
      </div>
      <Button variant="secondary" fullWidth={false} isLoading={busy === 'save'} onClick={save}>Save changes</Button>
    </section>
  );
}
