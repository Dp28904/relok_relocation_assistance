"use client";

import React, { useState } from 'react';
import { Building2 } from 'lucide-react';
import { createOrganization, listOrganizations } from '@/actions/business.actions';
import { useServerData } from '@/hooks/useServerData';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input } from '@/components/ui/Input';
import { EmptyState } from '@/components/common/EmptyState';
import { shortDate } from '@/lib/format';
import { parseAmount } from '@/features/post/lib/form';
import type { Runner } from '../nav';
import { LoadingBlock } from './kit';
import { CompanyBilling } from './CompanyBilling';

/** Company accounts (migration 040). Admins create them after a sales call; the HR contact gets an invite email. */
export function CompaniesPanel({ run }: { run: Runner }) {
  const list = useServerData(() => listOrganizations(), []);
  const [f, setF] = useState({ name: '', gstin: '', billingAddress: '', budget: '', stayMonths: '', hrEmail: '', hrName: '' });
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const [billing, setBilling] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setDone(''); setBusy(true);
    const err = await run(() => createOrganization({
      name: f.name, gstin: f.gstin, billingAddress: f.billingAddress || undefined,
      budget: parseAmount(f.budget) ?? undefined, stayMonths: f.stayMonths ? Number(f.stayMonths) : undefined,
      hrEmail: f.hrEmail, hrName: f.hrName || undefined,
    }), () => { setDone(`${f.name} created. ${f.hrEmail} has an invite email.`); setF({ name: '', gstin: '', billingAddress: '', budget: '', stayMonths: '', hrEmail: '', hrName: '' }); list.reload(); });
    setBusy(false);
    if (err) setError(err);
  };

  return (
    <section className="space-y-4">
      <form onSubmit={create} className="space-y-3 rounded-xl border border-line bg-white p-4" noValidate>
        <h2 className="text-base font-semibold text-ink">New company account</h2>
        {error && <FormAlert>{error}</FormAlert>}
        {done && <FormAlert tone="success">{done}</FormAlert>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Input label="Company name" value={f.name} onChange={set('name')} required />
          <Input label="GSTIN (optional)" value={f.gstin} onChange={set('gstin')} />
          <Input label="Billing address (optional)" value={f.billingAddress} onChange={set('billingAddress')} />
          <Input label="Default rent budget, ₹ a month" inputMode="numeric" value={f.budget} onChange={set('budget')} />
          <Input label="Usual stay, months" inputMode="numeric" value={f.stayMonths} onChange={set('stayMonths')} />
          <span />
          <Input label="HR contact email" type="email" value={f.hrEmail} onChange={set('hrEmail')} required />
          <Input label="HR contact name" value={f.hrName} onChange={set('hrName')} />
        </div>
        <Button type="submit" fullWidth={false} isLoading={busy}>Create and invite HR</Button>
      </form>

      {list.isLoading && !list.data ? <LoadingBlock rows={2} /> : list.error && !list.data ? <FormAlert>{list.error}</FormAlert> : !list.data?.length ? (
        <EmptyState icon={Building2} title="No company accounts yet" description="Create one after a sales call; leads come in through Leads." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-line text-left text-xs text-muted">
              <th className="px-4 py-2.5 font-medium">Company</th><th className="px-4 py-2.5 font-medium">People moving</th>
              <th className="px-4 py-2.5 font-medium">Active members</th><th className="px-4 py-2.5 font-medium">Invites pending</th><th className="px-4 py-2.5 font-medium">Since</th><th />
            </tr></thead>
            <tbody>
              {list.data.map((o) => (
                <React.Fragment key={o.id}>
                <tr className="border-b border-line last:border-0">
                  <td className="px-4 py-3"><span className="block text-ink">{o.name}</span>{o.gstin && <span className="block font-mono text-xs text-muted">{o.gstin}</span>}</td>
                  <td className="px-4 py-3 text-ink">{o.employees}</td>
                  <td className="px-4 py-3 text-ink">{o.members}</td>
                  <td className="px-4 py-3 text-ink">{o.pending}</td>
                  <td className="px-4 py-3 text-muted">{shortDate(o.created_at)}</td>
                  <td className="px-4 py-3 text-right"><button type="button" className="text-brand hover:underline cursor-pointer" onClick={() => setBilling(billing === o.id ? null : o.id)}>{billing === o.id ? 'Close' : 'Billing'}</button></td>
                </tr>
                {billing === o.id && <tr><td colSpan={6} className="p-0"><CompanyBilling orgId={o.id} run={run} /></td></tr>}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
