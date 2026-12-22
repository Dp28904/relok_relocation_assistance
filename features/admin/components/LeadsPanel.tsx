"use client";

import React, { useState } from 'react';
import { Briefcase, Mail, Phone } from 'lucide-react';
import { listRelocationRequests, updateRelocationRequest } from '@/actions/relocation.actions';
import { openCase } from '@/actions/cases.actions';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, inputClasses, selectClasses } from '@/components/ui/Input';
import { EmptyState } from '@/components/common/EmptyState';
import { relativeDay, rupees } from '@/lib/format';
import { LEAD_STATUSES, LEAD_STATUS_LABEL, RELOCATION_SERVICES, type LeadStatus, type RelocationLead } from '@/lib/relocation';
import type { Runner } from '../nav';
import { LoadingBlock, SegTabs, ShowMore, useAdminList } from './kit';

type View = 'open' | LeadStatus | 'all';
const TONE = { new: 'warn', contacted: 'neutral', quoted: 'brand', won: 'brand', lost: 'neutral' } as const;
const SERVICE_LABEL = new Map<string, string>(RELOCATION_SERVICES.map((s) => [s.key, s.label]));

/**
 * Requests from the public /relocate page (migration 031). Call each one back, record what happened,
 * and move it along: New → Contacted → Quoted → Won or Lost. Visible to admins and moderators.
 */
export function LeadsPanel({ run }: { run: Runner }) {
  const [view, setView] = useState<View>('open');
  const list = useAdminList((offset) => listRelocationRequests({ status: view, limit: 30, offset }), [view]);

  return (
    <section className="space-y-4">
      <SegTabs<View>
        label="Lead status"
        value={view}
        onChange={setView}
        items={[
          { id: 'open', label: 'Open' },
          { id: 'new', label: 'New', alert: true },
          { id: 'contacted', label: 'Contacted' },
          { id: 'quoted', label: 'Quoted' },
          { id: 'won', label: 'Won' },
          { id: 'lost', label: 'Lost' },
          { id: 'all', label: 'All' },
        ]}
      />
      {list.error && <FormAlert>{list.error}</FormAlert>}
      {list.isLoading ? (
        <LoadingBlock rows={3} />
      ) : list.items.length === 0 && list.error ? null : list.items.length === 0 ? (
        <EmptyState icon={Briefcase} title="No leads here" description="Requests from relok.co/relocate appear here, and a staff email is sent for each new one." />
      ) : (
        <ul className="space-y-3">
          {list.items.map((lead) => (
            <LeadCard key={lead.id} lead={lead} run={run} onChanged={list.reload} />
          ))}
        </ul>
      )}
      <ShowMore hasMore={list.hasMore} loading={list.loadingMore} onClick={list.showMore} />
    </section>
  );
}

function LeadCard({ lead, run, onChanged }: { lead: RelocationLead; run: Runner; onChanged: () => void }) {
  const [status, setStatus] = useState<LeadStatus>(lead.status);
  const [note, setNote] = useState(lead.staff_note ?? '');
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const dirty = status !== lead.status || note !== (lead.staff_note ?? '');

  const save = async () => {
    setBusy(true);
    setError('');
    const err = await run(() => updateRelocationRequest({ id: lead.id, status, staffNote: note }), onChanged);
    setBusy(false);
    if (err) setError(err);
  };

  const facts = [
    ['Workplace', lead.workplace],
    ['Arriving', lead.arrival_date ?? 'Not given'],
    [lead.requester_kind === 'hr' ? 'People' : 'Family', String(lead.requester_kind === 'hr' ? lead.people : lead.family_size ?? '–')],
    ['Budget', lead.budget_monthly ? `${rupees(lead.budget_monthly)}/mo` : '–'],
    ['Stay', lead.stay_months ? `${lead.stay_months} months` : '–'],
  ];

  return (
    <li className="rounded-xl border border-line bg-white p-4 text-sm">
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink">
            {lead.contact_name}
            {lead.company && <span className="text-muted"> · {lead.company}</span>}
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {lead.requester_kind === 'hr' ? 'HR / admin' : 'Moving themselves'} · {relativeDay(lead.created_at)}
            {lead.source && ` · from ${lead.source}`}
          </p>
        </div>
        <Badge tone={TONE[lead.status]}>{LEAD_STATUS_LABEL[lead.status]}</Badge>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
        <a href={`tel:${lead.phone}`} className="inline-flex items-center gap-1 text-brand hover:underline"><Phone className="size-3.5" aria-hidden /> {lead.phone}</a>
        <a href={`mailto:${lead.email}`} className="inline-flex items-center gap-1 text-brand hover:underline"><Mail className="size-3.5" aria-hidden /> {lead.email}</a>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-muted">{k}</dt>
            <dd className="text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      {lead.services.length > 0 && (
        <p className="mt-3 flex flex-wrap gap-1.5">
          {lead.services.map((s) => <Badge key={s}>{SERVICE_LABEL.get(s) ?? s}</Badge>)}
        </p>
      )}
      {lead.notes && <p className="mt-3 whitespace-pre-line break-words rounded-lg bg-canvas p-3 text-body">{lead.notes}</p>}

      <div className="mt-3 grid gap-2 border-t border-line pt-3 sm:grid-cols-[10rem_1fr_auto] sm:items-start">
        <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as LeadStatus)} className={`${selectClasses} w-full`}>
          {LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STATUS_LABEL[s]}</option>)}
        </select>
        <textarea
          aria-label="Staff note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={1}
          maxLength={1500}
          placeholder="Call notes, quote, next step (staff only)"
          className={`${inputClasses} h-auto py-2`}
        />
        <Button size="sm" fullWidth={false} isLoading={busy} disabled={!dirty} onClick={save}>Save</Button>
      </div>
      <div className="mt-2 flex justify-end">
        <Button size="sm" variant="secondary" fullWidth={false} isLoading={opening} onClick={async () => {
          setOpening(true);
          setError('');
          const res = await openCase({ title: `${lead.contact_name}: move${lead.workplace ? ` to ${lead.workplace}` : ''}`.slice(0, 120), leadId: lead.id })
            .catch(() => ({ success: false as const, error: 'Could not reach the server. Check your connection and try again.' }));
          if (res.success) window.location.href = `/cases/${res.data.id}`;
          else { setOpening(false); setError(res.error); }
        }}>Open a move tracker</Button>
      </div>
      {error && <div className="mt-2"><FormAlert>{error}</FormAlert></div>}
    </li>
  );
}
