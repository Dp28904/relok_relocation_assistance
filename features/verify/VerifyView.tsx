"use client";

import React, { useState } from 'react';
import { BadgeCheck, Building2, FileUp, IdCard } from 'lucide-react';
import { attachVerificationDocument, getMyVerifications, startDocumentCheck, stubIdentityCheck, type MyVerification } from '@/actions/verification.actions';
import { useServerData } from '@/hooks/useServerData';
import { uploadVerificationFile } from '@/lib/storage/upload';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, selectClasses } from '@/components/ui/Input';

const STATUS = { pending: ['Being reviewed', 'warn'], approved: ['Verified', 'brand'], rejected: ['Not approved', 'danger'], expired: ['Expired', 'neutral'] } as const;
const DOCS = { ownership: [['property_tax', 'Property tax bill'], ['electricity_bill', 'Electricity bill in your name'], ['index_copy', 'Index copy (7/12 or index 2)'], ['sale_deed', 'Sale deed']],
               broker: [['pan', 'PAN card'], ['gst', 'GST certificate'], ['rera', 'RERA agent registration']] } as const;

/** Get verified (migration 045): identity for everyone, ownership per listing for owners, business papers for brokers. */
export function VerifyView({ initial, isBroker }: { initial: Awaited<ReturnType<typeof getMyVerifications>>; isBroker: boolean }) {
  const data = useServerData(() => getMyVerifications(), [], initial);
  const d = data.data;
  if (!d) return <FormAlert>{data.error || 'Could not load.'}</FormAlert>;
  const latest = (kind: string, propertyId?: string) => d.checks.find((c) => c.kind === kind && (propertyId ? c.property_id === propertyId : true));
  return (
    <div className="space-y-6">
      <IdentityCard check={latest('identity')} provider={d.identityProvider} onDone={data.reload} />
      {d.places.length > 0 && (
        <section className="space-y-3 rounded-xl border border-line bg-white p-4 text-sm">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink"><Building2 className="size-4 text-brand" aria-hidden /> Owner verified</h2>
          <p className="text-muted">Show tenants you really own the place: upload one document per listing. Only Relok staff see it, and it is deleted 90 days after we decide.</p>
          {d.places.map((p) => <DocCheck key={p.id} kind="ownership" title={`${p.title}${p.locality ? `, ${p.locality}` : ''}`} propertyId={p.id} check={latest('ownership', p.id)} onDone={data.reload} />)}
        </section>
      )}
      {isBroker && (
        <section className="space-y-3 rounded-xl border border-line bg-white p-4 text-sm">
          <h2 className="flex items-center gap-2 text-base font-semibold text-ink"><BadgeCheck className="size-4 text-brand" aria-hidden /> Broker verified</h2>
          <p className="text-muted">Needed before your listings go live. Upload your PAN, and your GST or RERA registration if you have one.</p>
          <DocCheck kind="broker" title="Business papers" check={latest('broker')} onDone={data.reload} />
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

function IdentityCard({ check, provider, onDone }: { check?: MyVerification; provider: 'stub' | null; onDone: () => void }) {
  const [name, setName] = useState('');
  const [last4, setLast4] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const verified = check?.status === 'approved';
  return (
    <section className="space-y-3 rounded-xl border border-line bg-white p-4 text-sm">
      <div className="flex items-center gap-2">
        <IdCard className="size-4 text-brand" aria-hidden />
        <h2 className="flex-1 text-base font-semibold text-ink">ID verified</h2>
        <StatusBadge c={check} />
      </div>
      <p className="text-muted">Confirm your name with DigiLocker. Relok keeps only your name and the last 4 digits of your Aadhaar, never the number or the document.</p>
      {verified && <p className="text-ink">Verified (Aadhaar ending {check?.masked_id_last4 ?? '••••'}). The badge shows on your profile and listings.</p>}
      {check?.status === 'pending' && <p className="text-ink">The name did not match your profile exactly, so a person at Relok is checking it.</p>}
      {!verified && check?.status !== 'pending' && (provider === 'stub' ? (
        <div className="space-y-2">
          <p className="rounded-lg bg-warn-soft p-2.5 text-xs text-ink">Test mode: DigiLocker is not connected on this server. Type the name as on your Aadhaar and its last 4 digits.</p>
          <div className="flex flex-wrap items-end gap-2">
            <Input label="Name on Aadhaar" value={name} onChange={(e) => setName(e.target.value)} />
            <Input label="Last 4 digits" inputMode="numeric" maxLength={4} value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, ''))} />
            <Button fullWidth={false} isLoading={busy} onClick={async () => {
              setBusy(true); setError(''); setMsg('');
              const res = await stubIdentityCheck({ name, last4 });
              setBusy(false);
              if (!res.success) return setError(res.error);
              setMsg(res.data.status === 'approved' ? 'Verified.' : 'Sent for a person to check.');
              onDone();
            }}>Verify (test)</Button>
          </div>
        </div>
      ) : <p className="text-muted">Verification with DigiLocker is being set up. We will let you know when you can verify.</p>)}
      {msg && <FormAlert tone="success">{msg}</FormAlert>}
      {error && <FormAlert>{error}</FormAlert>}
    </section>
  );
}

function DocCheck({ kind, title, propertyId, check, onDone }: { kind: 'ownership' | 'broker'; title: string; propertyId?: string; check?: MyVerification; onDone: () => void }) {
  const [docType, setDocType] = useState<string>(DOCS[kind][0][0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const done = check?.status === 'approved' || check?.status === 'pending';
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setError('');
    const started = await startDocumentCheck({ kind, docType: docType as 'pan', propertyId });
    if (!started.success) { setBusy(false); return setError(started.error); }
    try {
      for (const f of Array.from(files).slice(0, 5)) {
        const path = await uploadVerificationFile(started.data.userId, started.data.id, f);
        const r = await attachVerificationDocument({ verificationId: started.data.id, path });
        if (!r.success) throw new Error(r.error);
      }
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
    onDone();
  };
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1 font-medium text-ink">{title}</span>
        <StatusBadge c={check} />
      </div>
      {check?.status === 'rejected' && check.reason && <p className="mt-1 text-danger">Reason: {check.reason}. Upload a clearer or different document.</p>}
      {check?.status === 'pending' && <p className="mt-1 text-muted">{check.documents} file{check.documents === 1 ? '' : 's'} received. We usually review within a working day.</p>}
      {!done && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <select aria-label="Document" value={docType} onChange={(e) => setDocType(e.target.value)} className={selectClasses}>
            {DOCS[kind].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 hover:bg-canvas">
            <FileUp className="size-4 text-muted" aria-hidden /> {busy ? 'Uploading…' : 'Upload PDF or photo'}
            <input type="file" accept="application/pdf,image/*" multiple className="sr-only" disabled={busy} onChange={(e) => upload(e.target.files)} />
          </label>
        </div>
      )}
      {error && <div className="mt-2"><FormAlert>{error}</FormAlert></div>}
    </div>
  );
}
