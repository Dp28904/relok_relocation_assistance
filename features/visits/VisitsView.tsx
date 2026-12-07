"use client";

import React, { useState } from 'react';
import Link from 'next/link';
import { CalendarDays, MapPin, Video } from 'lucide-react';
import { cancelVisit, listMyVisits, markVisit, respondVisit } from '@/actions/visits.actions';
import { useServerData } from '@/hooks/useServerData';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, inputClasses } from '@/components/ui/Input';
import { EmptyState, Skeleton } from '@/components/common/EmptyState';
import { VISIT_STATUS_LABEL, visitTime, type MyVisit } from '@/lib/visits';
import { StartAgreementButton } from '@/features/agreements/StartAgreementButton';

const TONE = { requested: 'warn', confirmed: 'brand', declined: 'neutral', cancelled: 'neutral', done: 'neutral', no_show: 'neutral' } as const;

/** Both sides of visits (migration 037): requests for your places first, then the visits you asked for. */
export function VisitsView({ initial, agreementsOn = false }: { initial?: Awaited<ReturnType<typeof listMyVisits>>; agreementsOn?: boolean }) {
  const list = useServerData(() => listMyVisits(), [], initial);
  const visits = list.data ?? [];
  const hosting = visits.filter((v) => v.role === 'host');
  const mine = visits.filter((v) => v.role === 'tenant');

  if (list.isLoading && !list.data) return <Skeleton className="h-40" />;
  if (list.error) return <FormAlert>{list.error}</FormAlert>;
  if (!visits.length) {
    return <EmptyState icon={CalendarDays} title="No visits yet" description="Book a visit from any listing. Requests for your own places appear here too." />;
  }
  return (
    <div className="space-y-8">
      {hosting.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-ink">Visits to your places</h2>
          {hosting.map((v) => <VisitCard key={v.id} v={v} onChanged={list.reload} agreementsOn={agreementsOn} />)}
        </section>
      )}
      {mine.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-ink">Your visits</h2>
          {mine.map((v) => <VisitCard key={v.id} v={v} onChanged={list.reload} agreementsOn={agreementsOn} />)}
        </section>
      )}
    </div>
  );
}

function VisitCard({ v, onChanged, agreementsOn }: { v: MyVisit; onChanged: () => void; agreementsOn: boolean }) {
  const [pick, setPick] = useState(v.proposed_times[0]);
  const [link, setLink] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const past = v.starts_at ? new Date(v.starts_at).getTime() < Date.now() : false;

  const run = async (what: string, fn: () => Promise<{ success: boolean; error?: string }>) => {
    setBusy(what);
    setError('');
    const res = await fn();
    setBusy('');
    if (res.success) onChanged();
    else setError(res.error ?? 'That did not work.');
  };

  return (
    <article className="rounded-xl border border-line bg-white p-4 text-sm">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <Link href={`/rooms/${v.property_id}`} className="font-medium text-ink hover:underline">{v.title}</Link>
          <p className="text-xs text-muted">
            {[v.locality, v.city].filter(Boolean).join(', ')} · {v.role === 'host' ? `${v.other_name} wants to visit` : `Host: ${v.other_name}`}
          </p>
        </div>
        <Badge tone={TONE[v.status]}>{VISIT_STATUS_LABEL[v.status]}</Badge>
      </div>

      <p className="mt-3 flex items-center gap-1.5 text-body">
        {v.kind === 'video' ? <Video className="size-4 text-muted" aria-hidden /> : <MapPin className="size-4 text-muted" aria-hidden />}
        {v.kind === 'video' ? 'Video call' : 'In person'}
        {v.starts_at ? ` · ${visitTime(v.starts_at)}` : ` · suggested: ${v.proposed_times.map(visitTime).join(' or ')}`}
      </p>
      {v.tenant_note && <p className="mt-2 rounded-lg bg-canvas p-2.5 text-body">&ldquo;{v.tenant_note}&rdquo;{v.role === 'host' ? '' : ' (your note)'}</p>}
      {v.host_note && <p className="mt-2 rounded-lg bg-canvas p-2.5 text-body">{v.role === 'host' ? 'Your note: ' : `${v.other_name}: `}{v.host_note}</p>}
      {v.status === 'confirmed' && v.kind === 'video' && v.video_link && (
        <a href={v.video_link} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block font-medium text-brand hover:underline">Join the video call</a>
      )}
      {v.status === 'confirmed' && v.kind === 'in_person' && v.role === 'tenant' && (
        <p className="mt-2 text-xs text-muted">
          The exact address shows on the <Link href={`/rooms/${v.property_id}`} className="text-brand hover:underline">listing</Link> from 3 hours before the visit. Visit before you pay anything.
        </p>
      )}
      {error && <div className="mt-3"><FormAlert>{error}</FormAlert></div>}

      {/* Host: reply to a request */}
      {v.role === 'host' && v.status === 'requested' && (
        <div className="mt-3 space-y-2 border-t border-line pt-3">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-only">Pick a time</legend>
            {v.proposed_times.map((t) => (
              <button key={t} type="button" aria-pressed={pick === t} onClick={() => setPick(t)}
                className={`rounded-full border px-3 py-1.5 transition-colors cursor-pointer ${pick === t ? 'border-brand bg-brand-soft text-ink' : 'border-line text-body hover:bg-canvas'}`}>
                {visitTime(t)}
              </button>
            ))}
          </fieldset>
          {v.kind === 'video' && (
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Video call link (https://meet.google.com/…)" className={inputClasses} />
          )}
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Note for the visitor (optional), e.g. ring bell 2" className={inputClasses} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" fullWidth={false} isLoading={busy === 'confirm'} onClick={() => run('confirm', () => respondVisit({ visitId: v.id, confirm: true, time: pick, note: note || undefined, videoLink: link || undefined }))}>
              Confirm {visitTime(pick)}
            </Button>
            <Button size="sm" variant="secondary" fullWidth={false} isLoading={busy === 'decline'} onClick={() => run('decline', () => respondVisit({ visitId: v.id, confirm: false, note: note || undefined }))}>
              Decline
            </Button>
          </div>
        </div>
      )}

      {/* Either side: cancel an open visit; host: mark a past one; after a visit, start the agreement */}
      <div className="mt-3 flex flex-wrap gap-2">
        {agreementsOn && (v.status === 'confirmed' || v.status === 'done') && (
          <StartAgreementButton propertyId={v.property_id} otherUserId={v.other_user_id} />
        )}
        {(v.status === 'requested' || v.status === 'confirmed') && !(v.role === 'host' && v.status === 'requested') && !past && (
          <Button size="sm" variant="secondary" fullWidth={false} isLoading={busy === 'cancel'} onClick={() => run('cancel', () => cancelVisit({ visitId: v.id }))}>
            Cancel visit
          </Button>
        )}
        {v.role === 'host' && v.status === 'confirmed' && past && (
          <>
            <Button size="sm" fullWidth={false} isLoading={busy === 'done'} onClick={() => run('done', () => markVisit({ visitId: v.id, outcome: 'done' }))}>It happened</Button>
            <Button size="sm" variant="secondary" fullWidth={false} isLoading={busy === 'no_show'} onClick={() => run('no_show', () => markVisit({ visitId: v.id, outcome: 'no_show' }))}>They did not come</Button>
          </>
        )}
      </div>
    </article>
  );
}
