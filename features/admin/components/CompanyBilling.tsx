"use client";

import React, { useState } from 'react';
import { addOrgCharge, getOrgBilling, issueOrgInvoice, removeOrgCharge, setOrgInvoice } from '@/actions/business.actions';
import { useServerData } from '@/hooks/useServerData';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, Input, selectClasses } from '@/components/ui/Input';
import { formatRupees } from '@/lib/billing';
import { shortDate } from '@/lib/format';
import { todayInIndia } from '@/lib/utils/dates';
import type { Runner } from '../nav';

/** One company's charges and invoices (migration 043). Staff add charges; admins issue, mark paid or cancel invoices. */
export function CompanyBilling({ orgId, run }: { orgId: string; run: Runner }) {
  const b = useServerData(() => getOrgBilling({ orgId }), [orgId]);
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [gst, setGst] = useState('1800');
  const [upTo, setUpTo] = useState(todayInIndia);
  // One reference per invoice: a shared box would show, and save, the same reference on every row.
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const open = (b.data?.charges ?? []).filter((c) => !c.invoice_id);
  const go = async (fn: () => Promise<{ success: boolean; error?: string }>, after?: () => void) => {
    setError(''); setBusy(true);
    const err = await run(fn, () => { after?.(); b.reload(); });
    setBusy(false);
    if (err) setError(err);
  };

  return (
    <div className="space-y-4 border-t border-line bg-canvas/50 p-4 text-sm">
      {error && <FormAlert>{error}</FormAlert>}
      {b.error && !b.data && <FormAlert>{b.error}</FormAlert>}
      <div className="flex flex-wrap items-end gap-2">
        <Input label="Charge" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Relocation package: name" />
        <Input label="Amount incl. GST, ₹" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <label className="flex flex-col gap-1.5 font-medium text-ink">GST
          <select value={gst} onChange={(e) => setGst(e.target.value)} className={`${selectClasses} font-normal`}>
            <option value="1800">18%</option><option value="1200">12%</option><option value="500">5%</option><option value="0">None (at cost)</option>
          </select>
        </label>
        <Button size="sm" fullWidth={false} disabled={busy || desc.trim().length < 3 || !Number(amount)}
          onClick={() => go(() => addOrgCharge({ orgId, description: desc, amountRupees: Number(amount), gstRateBp: Number(gst) as 0 | 500 | 1200 | 1800 }), () => { setDesc(''); setAmount(''); })}>Add charge</Button>
      </div>
      {open.length > 0 && (
        <div>
          <p className="font-medium text-ink">Not invoiced yet</p>
          <ul className="mt-1 space-y-1">
            {open.map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <span className="flex-1 text-body">{shortDate(c.charge_date)} · {c.description}</span>
                <span className="text-ink">{formatRupees(c.amount_paise)}</span>
                <button type="button" disabled={busy} className="text-xs text-muted underline cursor-pointer disabled:opacity-50" onClick={() => go(() => removeOrgCharge({ chargeId: c.id }))}>Remove</button>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            <Input label="Invoice everything up to" type="date" value={upTo} onChange={(e) => setUpTo(e.target.value)} />
            <Button size="sm" fullWidth={false} disabled={busy} onClick={() => go(() => issueOrgInvoice({ orgId, periodEnd: upTo, dueDays: 15 }))}>Issue invoice (admin)</Button>
          </div>
        </div>
      )}
      {(b.data?.invoices ?? []).length > 0 && (
        <ul className="divide-y divide-line rounded-lg border border-line bg-white">
          {b.data!.invoices.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
              <a href={`/company-invoice/${i.id}`} target="_blank" rel="noopener" className="flex-1 font-mono text-brand hover:underline">{i.invoice_no}</a>
              <span className="text-ink">{formatRupees(i.total_paise)}</span>
              <Badge tone={i.status === 'paid' ? 'brand' : i.status === 'void' ? 'neutral' : 'warn'}>{i.status === 'paid' ? `Paid${i.payment_ref ? ` · ${i.payment_ref}` : ''}` : i.status === 'void' ? 'Cancelled' : `Due ${shortDate(i.due_date)}`}</Badge>
              {i.status === 'issued' && (
                <>
                  <input value={refs[i.id] ?? ''} onChange={(e) => setRefs((r) => ({ ...r, [i.id]: e.target.value }))} placeholder="Bank reference" className="h-8 rounded-md border border-line px-2 text-xs" />
                  <Button size="sm" fullWidth={false} disabled={busy || !refs[i.id]?.trim()} onClick={() => go(() => setOrgInvoice({ invoiceId: i.id, status: 'paid', reference: refs[i.id] }))}>Mark paid</Button>
                  <Button size="sm" variant="secondary" fullWidth={false} disabled={busy} onClick={() => go(() => setOrgInvoice({ invoiceId: i.id, status: 'void' }))}>Cancel</Button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
