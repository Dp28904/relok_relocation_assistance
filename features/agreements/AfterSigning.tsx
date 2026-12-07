"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Camera, ClipboardCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  confirmHandover, getAfterSigning, renewAgreement, saveHandover, setPoliceStatus, type HandoverView,
} from '@/actions/agreements.actions';
import { useServerData } from '@/hooks/useServerData';
import { uploadHandoverPhoto } from '@/lib/storage/upload';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, inputClasses } from '@/components/ui/Input';
import { shortDate } from '@/lib/format';
import { endDate, type AgreementTerms } from '@/lib/agreements';

const PORTAL = 'https://gujhome.gujarat.gov.in/';

/** After both have signed (migration 039): police registration, move-in / move-out records, renewal. */
export function AfterSigning({ id, role, terms, otherName }: { id: string; role: 'owner' | 'tenant' | 'admin'; terms: AgreementTerms; otherName: string }) {
  const data = useServerData(() => getAfterSigning({ id }), [id]);
  const d = data.data;
  const ends = endDate(terms.start_date, terms.months);
  const daysLeft = Math.round((new Date(`${ends}T00:00:00`).getTime() - Date.now()) / 86_400_000);

  return (
    <div className="space-y-6">
      {/* keys: the forms start from the saved values once they load */}
      <PoliceCard key={`police-${d?.police?.reference ?? ''}`} id={id} role={role} police={d?.police ?? null} onChanged={data.reload} />
      {(['move_in', 'move_out'] as const).map((kind) => (
        <HandoverCard key={`${kind}-${d?.handover.find((h) => h.kind === kind)?.id ?? 'new'}-${d ? 'loaded' : 'loading'}`} id={id} kind={kind} role={role} otherName={otherName} report={d?.handover.find((h) => h.kind === kind) ?? null} onChanged={data.reload} />
      ))}
      {role !== 'admin' && daysLeft <= 60 && <RenewCard id={id} ends={ends} />}
      {data.error && <FormAlert>{data.error}</FormAlert>}
    </div>
  );
}

function PoliceCard({ id, role, police, onChanged }: {
  id: string; role: string; police: { status: string; reference: string | null; submitted_at: string | null } | null; onChanged: () => void;
}) {
  const [ref, setRef] = useState(police?.reference ?? '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const save = async (status: 'submitted' | 'acknowledged') => {
    setBusy(status); setError('');
    const res = await setPoliceStatus({ id, status, reference: ref || undefined });
    setBusy('');
    if (res.success) onChanged(); else setError(res.error);
  };
  const status = police?.status ?? 'todo';
  return (
    <section className="rounded-xl border border-line bg-white p-4 text-sm">
      <div className="flex items-center gap-2">
        <ShieldCheck className="size-4 text-brand" aria-hidden />
        <h2 className="flex-1 font-semibold text-ink">Tenant police registration</h2>
        <Badge tone={status === 'todo' ? 'warn' : 'brand'}>{status === 'todo' ? 'To do' : status === 'submitted' ? 'Submitted' : 'Acknowledged'}</Badge>
      </div>
      {role === 'owner' ? (
        <>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-body">
            <li>Open the Gujarat Police Citizen Portal and choose tenant registration.</li>
            <li>Enter the tenant&apos;s details and the address from the signed agreement (open it above to copy them).</li>
            <li>Upload the tenant&apos;s photo ID and the agreement, then submit.</li>
            <li>Write the application number below. When the police acknowledge it, mark it acknowledged.</li>
          </ol>
          <a href={PORTAL} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block font-medium text-brand hover:underline">Open the Gujarat Police Citizen Portal</a>
          {status !== 'acknowledged' && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={60} placeholder="Application or acknowledgement number" className={`${inputClasses} max-w-xs`} />
              {status === 'todo' && <Button size="sm" fullWidth={false} isLoading={busy === 'submitted'} onClick={() => save('submitted')}>I submitted it</Button>}
              <Button size="sm" variant={status === 'todo' ? 'secondary' : 'primary'} fullWidth={false} isLoading={busy === 'acknowledged'} onClick={() => save('acknowledged')}>Police acknowledged it</Button>
            </div>
          )}
          {police?.reference && <p className="mt-2 text-muted">Reference: <span className="font-mono">{police.reference}</span></p>}
        </>
      ) : (
        <p className="mt-2 text-body">
          {status === 'todo' ? 'The owner registers you with the Gujarat Police. We remind them every week until it is done.' : `The owner recorded it${police?.reference ? ` (reference ${police.reference})` : ''}.`}
        </p>
      )}
      {error && <div className="mt-2"><FormAlert>{error}</FormAlert></div>}
    </section>
  );
}

function HandoverCard({ id, kind, role, otherName, report, onChanged }: {
  id: string; kind: 'move_in' | 'move_out'; role: string; otherName: string; report: HandoverView | null; onChanged: () => void;
}) {
  const label = kind === 'move_in' ? 'Move-in record' : 'Move-out record';
  const [open, setOpen] = useState(false);
  const [elec, setElec] = useState(report?.readings.electricity?.toString() ?? '');
  const [water, setWater] = useState(report?.readings.water?.toString() ?? '');
  const [gas, setGas] = useState(report?.readings.gas?.toString() ?? '');
  const [notes, setNotes] = useState(report?.notes ?? '');
  const [photos, setPhotos] = useState<string[]>(report?.photos.map((p) => p.path) ?? []);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const num = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(/[^\d.]/g, '')));

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy('upload'); setError('');
    try {
      for (const f of Array.from(files).slice(0, 30 - photos.length)) {
        const path = await uploadHandoverPhoto(id, f);
        setPhotos((all) => [...all, path]);
      }
    } catch (e) { setError((e as Error).message); }
    setBusy('');
  };
  const save = async () => {
    setBusy('save'); setError('');
    const res = await saveHandover({ id, kind, readings: { electricity: num(elec), water: num(water), gas: num(gas) }, notes: notes || undefined, photos });
    setBusy('');
    if (res.success) { setOpen(false); onChanged(); } else setError(res.error);
  };
  const confirm = async () => {
    if (!report) return;
    setBusy('confirm'); setError('');
    const res = await confirmHandover({ reportId: report.id });
    setBusy('');
    if (res.success) onChanged(); else setError(res.error);
  };

  return (
    <section className="rounded-xl border border-line bg-white p-4 text-sm">
      <div className="flex items-center gap-2">
        <ClipboardCheck className="size-4 text-brand" aria-hidden />
        <h2 className="flex-1 font-semibold text-ink">{label}</h2>
        {report && <Badge tone={report.confirmed ? 'brand' : 'warn'}>{report.confirmed ? 'Confirmed by both' : report.writtenByMe ? `Waiting for ${otherName}` : 'Please check and confirm'}</Badge>}
      </div>
      <p className="mt-1 text-muted">
        {kind === 'move_in' ? 'On the day you move in: meter readings, the condition of the place and photos.' : 'When you leave: the same again, to settle the deposit fairly.'}
        {' '}One of you writes it, the other confirms; then it cannot be changed.
      </p>

      {report && !open && (
        <div className="mt-3 space-y-2">
          <p className="text-body">
            {[['Electricity', report.readings.electricity], ['Water', report.readings.water], ['Gas', report.readings.gas]].filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${v}`).join(' · ') || 'No meter readings'}
          </p>
          {report.notes && <p className="whitespace-pre-line rounded-lg bg-canvas p-2.5 text-body">{report.notes}</p>}
          {report.photos.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {report.photos.map((p) => p.url && <a key={p.path} href={p.url} target="_blank" rel="noopener noreferrer"><img src={p.url} alt="" className="size-20 rounded-lg object-cover" /></a>)}
            </div>
          )}
          {report.confirmed && report.confirmed_at && <p className="text-xs text-muted">Confirmed on {shortDate(report.confirmed_at)}.</p>}
          {!report.confirmed && role !== 'admin' && (
            <div className="flex flex-wrap gap-2">
              {!report.writtenByMe && <Button size="sm" fullWidth={false} isLoading={busy === 'confirm'} onClick={confirm}>This is correct: confirm</Button>}
              <Button size="sm" variant="secondary" fullWidth={false} onClick={() => setOpen(true)}>{report.writtenByMe ? 'Edit' : 'Something is wrong: edit it'}</Button>
            </div>
          )}
        </div>
      )}
      {!report && !open && role !== 'admin' && (
        <Button className="mt-3" size="sm" variant="secondary" fullWidth={false} onClick={() => setOpen(true)}>Write the {label.toLowerCase()}</Button>
      )}

      {open && (
        <div className="mt-3 space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Input label="Electricity meter" inputMode="decimal" value={elec} onChange={(e) => setElec(e.target.value)} />
            <Input label="Water meter" inputMode="decimal" value={water} onChange={(e) => setWater(e.target.value)} />
            <Input label="Gas meter" inputMode="decimal" value={gas} onChange={(e) => setGas(e.target.value)} />
          </div>
          <label className="flex flex-col gap-1.5 font-medium text-ink">
            Condition notes
            <textarea rows={3} maxLength={3000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Walls, floors, fittings, keys handed over, anything broken…" className={`${inputClasses} h-auto py-2 font-normal`} />
          </label>
          <div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 hover:bg-canvas">
              <Camera className="size-4 text-muted" aria-hidden /> {busy === 'upload' ? 'Uploading…' : 'Add photos'}
              <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => add(e.target.files)} />
            </label>
            <span className="ml-2 text-muted">{photos.length} photo{photos.length === 1 ? '' : 's'} (private to the two of you)</span>
          </div>
          <div className="flex gap-2">
            <Button size="sm" fullWidth={false} isLoading={busy === 'save'} disabled={busy === 'upload'} onClick={save}>Save record</Button>
            <Button size="sm" variant="secondary" fullWidth={false} onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {error && <div className="mt-2"><FormAlert>{error}</FormAlert></div>}
    </section>
  );
}

function RenewCard({ id, ends }: { id: string; ends: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <section className="rounded-xl border border-line bg-white p-4 text-sm">
      <h2 className="flex items-center gap-2 font-semibold text-ink"><RefreshCw className="size-4 text-brand" aria-hidden /> Renew</h2>
      <p className="mt-1 text-body">This agreement ends on {shortDate(ends)}. Renew it on Relok: the terms carry over (with any yearly increase) and you both sign again.</p>
      <Button className="mt-3" size="sm" fullWidth={false} isLoading={busy} onClick={async () => {
        setBusy(true); setError('');
        const res = await renewAgreement({ id });
        setBusy(false);
        if (res.success) router.push(`/agreements/${res.data.id}`); else setError(res.error);
      }}>Start the renewal</Button>
      {error && <div className="mt-2"><FormAlert>{error}</FormAlert></div>}
    </section>
  );
}
