"use client";

import React, { useState } from 'react';
import { BadgeCheck, Building2, CreditCard, FileUp, IdCard } from 'lucide-react';
import { attachVerificationDocument, getMyVerifications, startDocumentCheck, stubIdentityCheck, type MyVerification } from '@/actions/verification.actions';
import { useServerData } from '@/hooks/useServerData';
import { uploadVerificationFile } from '@/lib/storage/upload';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, selectClasses } from '@/components/ui/Input';

const STATUS = { pending: ['Being checked', 'warn'], approved: ['Verified', 'brand'], rejected: ['Not approved', 'danger'], expired: ['Expired', 'neutral'] } as const;
type DocKind = 'identity' | 'pan' | 'ownership' | 'broker';
const DOCS: Record<DocKind, readonly (readonly [string, string])[]> = {
  identity: [['aadhaar', 'Masked Aadhaar']],
  pan: [['pan', 'PAN card']],
  ownership: [['property_tax', 'Property tax bill'], ['electricity_bill', 'Electricity bill in your name'], ['index_copy', 'Index copy (7/12 or index 2)'], ['sale_deed', 'Sale deed']],
  broker: [['pan', 'PAN card'], ['gst', 'GST certificate'], ['rera', 'RERA agent registration']],
};

export type VerifyData = Awaited<ReturnType<typeof getMyVerifications>>;

/**
 * ID verification, shown inside the profile (migrations 045 and 049): Aadhaar for everyone, PAN for owners and brokers,
 * ownership papers per listing for owners, business papers for brokers. Each ID check goes through DigiLocker when it is
 * connected; otherwise the member uploads the document and Relok staff check it by hand.
 */
export function VerifyView({ initial, isBroker, onChange }: { initial: VerifyData; isBroker: boolean; onChange?: () => void }) {
  const data = useServerData(() => getMyVerifications(), [], initial);
  const d = data.data;
  if (!d) return <FormAlert>{data.error || 'Could not load.'}</FormAlert>;
  const reload = () => { data.reload(); onChange?.(); };
  const latest = (kind: string, propertyId?: string) => d.checks.find((c) => c.kind === kind && (propertyId ? c.property_id === propertyId : true));
  return (
    <div className="space-y-4">
      <IdCheck kind="identity" check={latest('identity')} provider={d.identityProvider} onDone={reload} />
      {d.panRequired && <IdCheck kind="pan" check={latest('pan')} provider={d.identityProvider} onDone={reload} />}
      {d.places.length > 0 && (
        <section className="space-y-3 rounded-xl border border-line bg-white p-4 text-sm">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink"><Building2 className="size-4 text-brand" aria-hidden /> Owner verified</h3>
          <p className="text-muted">Show tenants you really own the place: upload one document per listing. Only Relok staff see it, and it is deleted 90 days after we decide.</p>
          {d.places.map((p) => <DocCheck key={p.id} kind="ownership" title={`${p.title}${p.locality ? `, ${p.locality}` : ''}`} propertyId={p.id} check={latest('ownership', p.id)} onDone={reload} />)}
        </section>
      )}
      {isBroker && (
        <section className="space-y-3 rounded-xl border border-line bg-white p-4 text-sm">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-ink"><BadgeCheck className="size-4 text-brand" aria-hidden /> Broker verified</h3>
          <p className="text-muted">Needed before your listings go live. Upload your PAN, and your GST or RERA registration if you have one.</p>
          <DocCheck kind="broker" title="Business papers" check={latest('broker')} onDone={reload} />
        </section>
      )}
    </div>
  );
}

function StatusBadge({ c }: { c?: MyVerification }) {
  if (!c) return <Badge>Not started</Badge>;
  const [label, tone] = STATUS[c.status];
  return <Badge tone={tone}>{label}</Badge>;
}

const ID_COPY = {
  identity: {
    title: 'Aadhaar card', icon: IdCard,
    about: 'Confirm your name with DigiLocker. Relok keeps only your name and the last 4 digits of your Aadhaar, never the number.',
    manual: 'Upload a masked Aadhaar (download it from DigiLocker or the UIDAI website: only the last 4 digits show). A person at Relok checks it, usually within a working day, and the file is deleted 90 days later.',
    nameLabel: 'Name on Aadhaar', lastLabel: 'Last 4 digits', done: (c?: MyVerification) => `Verified (Aadhaar ending ${c?.masked_id_last4 ?? '••••'}).`,
  },
  pan: {
    title: 'PAN card', icon: CreditCard,
    about: 'Owners and brokers verify their PAN too. Relok keeps only your name and the last 4 characters.',
    manual: 'Upload a photo or PDF of your PAN card. A person at Relok checks it, usually within a working day, and the file is deleted 90 days later.',
    nameLabel: 'Name on PAN', lastLabel: 'Last 4 characters', done: (c?: MyVerification) => `Verified (PAN ending ${c?.masked_id_last4 ?? '••••'}).`,
  },
} as const;

function IdCheck({ kind, check, provider, onDone }: { kind: 'identity' | 'pan'; check?: MyVerification; provider: 'stub' | null; onDone: () => void }) {
  const copy = ID_COPY[kind];
  const [name, setName] = useState('');
  const [last4, setLast4] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const verified = check?.status === 'approved';
  // A manual check whose upload failed (no files yet) offers the upload again.
  const pending = check?.status === 'pending' && (check.documents > 0 || provider === 'stub');
  const Icon = copy.icon;
  return (
    <section className="space-y-3 rounded-xl border border-line bg-white p-4 text-sm">
      <div className="flex items-center gap-2">
        <Icon className="size-4 text-brand" aria-hidden />
        <h3 className="flex-1 text-sm font-semibold text-ink">{copy.title}</h3>
        <StatusBadge c={check} />
      </div>
      {verified ? (
        <p className="text-ink">{copy.done(check)} The badge shows on your profile{kind === 'pan' ? '' : ' and listings'}.</p>
      ) : pending ? (
        <p className="text-ink">{check?.documents ? `${check.documents} file${check.documents === 1 ? '' : 's'} received. ` : 'The name did not match your profile exactly, so '}a person at Relok is checking it.</p>
      ) : provider === 'stub' ? (
        <div className="space-y-2">
          <p className="text-muted">{copy.about}</p>
          <p className="rounded-lg bg-warn-soft p-2.5 text-xs text-ink">Test mode: DigiLocker is not connected on this server. Type the name and the last 4 {kind === 'pan' ? 'characters' : 'digits'}.</p>
          <div className="flex flex-wrap items-end gap-2">
            <Input label={copy.nameLabel} value={name} onChange={(e) => setName(e.target.value)} />
            <Input label={copy.lastLabel} maxLength={4} inputMode={kind === 'pan' ? 'text' : 'numeric'} value={last4}
              onChange={(e) => setLast4(kind === 'pan' ? e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '') : e.target.value.replace(/\D/g, ''))} />
            <Button fullWidth={false} isLoading={busy} onClick={async () => {
              setBusy(true); setError(''); setMsg('');
              const res = await stubIdentityCheck({ kind, name, last4 });
              setBusy(false);
              if (!res.success) return setError(res.error);
              setMsg(res.data.status === 'approved' ? 'Verified.' : 'Sent for a person to check.');
              onDone();
            }}>Verify (test)</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {check?.status === 'rejected' && check.reason && <p className="text-danger">Reason: {check.reason}. Upload a clearer or different document.</p>}
          <p className="text-muted">{copy.manual}</p>
          <UploadButton kind={kind} docType={DOCS[kind][0][0]} onDone={onDone} onError={setError} />
        </div>
      )}
      {msg && <FormAlert tone="success">{msg}</FormAlert>}
      {error && <FormAlert>{error}</FormAlert>}
    </section>
  );
}

function UploadButton({ kind, docType, propertyId, onDone, onError }: { kind: DocKind; docType: string; propertyId?: string; onDone: () => void; onError: (e: string) => void }) {
  const [busy, setBusy] = useState(false);
  const upload = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true); onError('');
    const started = await startDocumentCheck({ kind, docType: docType as 'pan', propertyId }).catch(() => ({ success: false as const, error: 'Could not reach the server. Check your connection and try again.' }));
    if (!started.success) { setBusy(false); return onError(started.error); }
    try {
      for (const f of files.slice(0, 5)) {
        const path = await uploadVerificationFile(started.data.userId, started.data.id, f);
        const r = await attachVerificationDocument({ verificationId: started.data.id, path });
        if (!r.success) throw new Error(r.error);
      }
    } catch (e) { onError((e as Error).message); }
    setBusy(false);
    onDone();
  };
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 hover:bg-canvas">
      <FileUp className="size-4 text-muted" aria-hidden /> {busy ? 'Uploading…' : 'Upload PDF or photo'}
      <input type="file" accept="application/pdf,image/*" multiple className="sr-only" disabled={busy} onChange={(e) => {
        const picked = e.target.files ? Array.from(e.target.files) : [];
        e.target.value = ''; // so the same file can be chosen again after a failed upload
        void upload(picked);
      }} />
    </label>
  );
}

function DocCheck({ kind, title, propertyId, check, onDone }: { kind: 'ownership' | 'broker'; title: string; propertyId?: string; check?: MyVerification; onDone: () => void }) {
  const [docType, setDocType] = useState<string>(DOCS[kind][0][0]);
  const [error, setError] = useState('');
  // A check whose upload failed has no files yet: keep offering the upload, or it would wait for ever.
  const waiting = check?.status === 'pending' && check.documents > 0;
  const done = check?.status === 'approved' || waiting;
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 break-words font-medium text-ink [overflow-wrap:anywhere]">{title}</span>
        <StatusBadge c={check} />
      </div>
      {check?.status === 'rejected' && check.reason && <p className="mt-1 text-danger">Reason: {check.reason}. Upload a clearer or different document.</p>}
      {check && waiting && <p className="mt-1 text-muted">{check.documents} file{check.documents === 1 ? '' : 's'} received. We usually review within a working day.</p>}
      {check?.status === 'pending' && !waiting && <p className="mt-1 text-muted">No file has arrived yet. Choose it again to finish.</p>}
      {!done && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select aria-label="Document" value={docType} onChange={(e) => setDocType(e.target.value)} className={selectClasses}>
            {DOCS[kind].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <UploadButton kind={kind} docType={docType} propertyId={propertyId} onDone={onDone} onError={setError} />
        </div>
      )}
      {error && <div className="mt-2"><FormAlert>{error}</FormAlert></div>}
    </div>
  );
}
