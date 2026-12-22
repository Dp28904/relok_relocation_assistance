"use client";

import React, { useState } from 'react';
import { Check, Mail, UserPlus } from 'lucide-react';
import { getOrgBilling, getOrgDashboard, inviteOrgMember, removeOrgMember, updateOrgMember, type OrgMember } from '@/actions/business.actions';
import { formatRupees } from '@/lib/billing';
import { parseAmount } from '@/features/post/lib/form';
import { useServerData } from '@/hooks/useServerData';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, selectClasses } from '@/components/ui/Input';
import { rupees, shortDate } from '@/lib/format';
import { AGREEMENT_STATUS_LABEL, type AgreementStatus } from '@/lib/agreements';

/** Where an employee's move is, from what Relok can see (they agreed to share this status when they accepted). */
function stage(m: OrgMember): { label: string; tone: 'neutral' | 'warn' | 'brand' } {
  if (m.status === 'invited') return { label: m.invite_expired ? 'Invite expired' : 'Invited', tone: 'neutral' };
  if (!m.progress) return { label: 'Joined', tone: 'neutral' };
  if (m.progress.moved_in) return { label: 'Moved in', tone: 'brand' };
  if (m.progress.agreement) return { label: AGREEMENT_STATUS_LABEL[m.progress.agreement as AgreementStatus] ?? 'Agreement started', tone: m.progress.agreement === 'signed' ? 'brand' : 'warn' };
  if (m.progress.visits > 0) return { label: `${m.progress.visits} visit${m.progress.visits === 1 ? '' : 's'} booked`, tone: 'warn' };
  return { label: 'Looking', tone: 'neutral' };
}

/** HR's company dashboard (migration 040): invite people, set budgets, follow each move. */
export function OrgDashboardView({ orgId, initial }: { orgId: string; initial: Awaited<ReturnType<typeof getOrgDashboard>> }) {
  const data = useServerData(() => getOrgDashboard({ orgId }), [orgId], initial);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<'employee' | 'hr'>('employee');
  const [budget, setBudget] = useState('');
  const [arrival, setArrival] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const d = data.data;
  if (!d) return <FormAlert>{data.error || 'Not found.'}</FormAlert>;

  const employees = d.members.filter((m) => m.role === 'employee');
  const team = d.members.filter((m) => m.role !== 'employee');
  const counts = {
    total: employees.length,
    moved: employees.filter((m) => m.progress?.moved_in).length,
    signed: employees.filter((m) => m.progress?.agreement === 'signed' && !m.progress.moved_in).length,
    invited: employees.filter((m) => m.status === 'invited').length,
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('invite'); setError(''); setSent('');
    const res = await inviteOrgMember({ orgId, email, role, name: name || undefined, budget: parseAmount(budget) ?? undefined, arrival: arrival || undefined });
    setBusy('');
    if (!res.success) return setError(res.error);
    setSent(`Invite sent to ${res.data.invited}.`);
    setEmail(''); setName(''); setBudget(''); setArrival('');
    data.reload();
  };

  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['People moving', counts.total], ['Moved in', counts.moved], ['Agreement signed', counts.signed], ['Invite pending', counts.invited]].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-line bg-white p-4"><dt className="text-xs text-muted">{k}</dt><dd className="mt-1 text-2xl font-semibold text-ink">{v}</dd></div>
        ))}
      </dl>

      <form onSubmit={invite} className="space-y-3 rounded-xl border border-line bg-white p-4" noValidate>
        <h2 className="flex items-center gap-2 text-base font-semibold text-ink"><UserPlus className="size-4 text-brand" aria-hidden /> Invite someone</h2>
        {error && <FormAlert>{error}</FormAlert>}
        {sent && <FormAlert tone="success">{sent}</FormAlert>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Input label="Work email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <Input label="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            Role
            <select value={role} onChange={(e) => setRole(e.target.value as 'employee' | 'hr')} className={`${selectClasses} w-full font-normal`}>
              <option value="employee">Employee being moved</option>
              <option value="hr">HR / admin colleague</option>
            </select>
          </label>
          {role === 'employee' && (
            <>
              <Input label={`Monthly rent budget, ₹ (default ${d.org.default_budget_monthly ? rupees(d.org.default_budget_monthly) : 'none'})`} inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value)} />
              <Input label="Arriving on (optional)" type="date" value={arrival} onChange={(e) => setArrival(e.target.value)} />
            </>
          )}
        </div>
        <p className="text-xs text-muted">They get an email link. Employees agree that you see their move&apos;s progress (visits booked, agreement stage, moved in). You never see their messages, addresses or payments.</p>
        <Button type="submit" fullWidth={false} isLoading={busy === 'invite'} icon={<Mail className="size-4" aria-hidden />}>Send invite</Button>
      </form>

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-ink">People</h2>
        {employees.length === 0 ? <p className="text-sm text-muted">No one invited yet.</p> : (
          <ul className="divide-y divide-line rounded-xl border border-line bg-white">
            {employees.map((m) => <MemberRow key={m.id} m={m} onChanged={data.reload} busy={busy} setBusy={setBusy} />)}
          </ul>
        )}
      </section>

      <Invoices orgId={orgId} />

      <section className="space-y-2">
        <h2 className="text-base font-semibold text-ink">HR team</h2>
        <ul className="divide-y divide-line rounded-xl border border-line bg-white text-sm">
          {team.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2 px-4 py-3">
              <span className="flex-1 text-ink">{m.name ?? m.email}<span className="block text-xs text-muted">{m.email}</span></span>
              <Badge>{m.role === 'org_admin' ? 'Account owner' : 'HR'}</Badge>
              {m.status === 'invited' && <Badge tone="warn">{m.invite_expired ? 'Invite expired' : 'Invited'}</Badge>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function MemberRow({ m, onChanged, busy, setBusy }: { m: OrgMember; onChanged: () => void; busy: string; setBusy: (s: string) => void }) {
  const [edit, setEdit] = useState(false);
  const [budget, setBudget] = useState(m.budget_monthly ? String(m.budget_monthly) : '');
  const [arrival, setArrival] = useState(m.arrival_date ?? '');
  const [error, setError] = useState('');
  const s = stage(m);
  const run = async (what: string, fn: () => Promise<{ success: boolean; error?: string }>) => {
    setBusy(what + m.id); setError('');
    const res = await fn();
    setBusy('');
    if (res.success) { setEdit(false); onChanged(); } else setError(res.error ?? 'That did not work.');
  };
  return (
    <li className="px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-ink">{m.name ?? m.email}</span>
          <span className="block text-xs text-muted">
            {m.email}{m.budget_monthly ? ` · budget ${rupees(m.budget_monthly)}/mo` : ''}{m.arrival_date ? ` · arriving ${shortDate(m.arrival_date)}` : ''}
          </span>
        </span>
        <Badge tone={s.tone}>{s.tone === 'brand' && <Check className="size-3" aria-hidden />} {s.label}</Badge>
        <button type="button" onClick={() => setEdit((v) => !v)} className="text-xs text-brand hover:underline cursor-pointer">Edit</button>
      </div>
      {edit && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Input label="Budget, ₹ a month" inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value)} />
          <Input label="Arriving on" type="date" value={arrival} onChange={(e) => setArrival(e.target.value)} />
          <Button size="sm" fullWidth={false} isLoading={busy === 'save' + m.id}
            onClick={() => run('save', () => updateOrgMember({ memberId: m.id, budget: parseAmount(budget), arrival: arrival || null }))}>Save</Button>
          <Button size="sm" variant="secondary" fullWidth={false} isLoading={busy === 'remove' + m.id} onClick={() => run('remove', () => removeOrgMember({ memberId: m.id }))}>Remove from account</Button>
        </div>
      )}
      {error && <div className="mt-2"><FormAlert>{error}</FormAlert></div>}
    </li>
  );
}

/** The company's monthly invoices (migration 043). */
function Invoices({ orgId }: { orgId: string }) {
  const billing = useServerData(() => getOrgBilling({ orgId }), [orgId]);
  const inv = (billing.data?.invoices ?? []).filter((i) => i.status !== 'void');
  const open = (billing.data?.charges ?? []).filter((c) => !c.invoice_id);
  if (!inv.length && !open.length) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold text-ink">Invoices</h2>
      <ul className="divide-y divide-line rounded-xl border border-line bg-white text-sm">
        {inv.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
            <span className="flex-1"><span className="block font-mono text-ink">{i.invoice_no}</span><span className="block text-xs text-muted">Up to {shortDate(i.period_end)} · due {shortDate(i.due_date)}</span></span>
            <span className="text-ink">{formatRupees(i.total_paise)}</span>
            <Badge tone={i.status === 'paid' ? 'brand' : 'warn'}>{i.status === 'paid' ? 'Paid' : 'Due'}</Badge>
            <a href={`/company-invoice/${i.id}`} target="_blank" rel="noopener" className="text-brand hover:underline">View</a>
          </li>
        ))}
      </ul>
      {open.length > 0 && <p className="text-xs text-muted">{open.length} item{open.length === 1 ? '' : 's'} ({formatRupees(open.reduce((s, c) => s + c.amount_paise, 0))}) will be on the next invoice.</p>}
    </section>
  );
}
