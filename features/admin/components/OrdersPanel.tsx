"use client";

import React, { useState } from 'react';
import { CreditCard, ExternalLink, Search } from 'lucide-react';
import { listOrders, markOrderRefunded } from '@/actions/billing.actions';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { FormAlert, inputClasses } from '@/components/ui/Input';
import { EmptyState } from '@/components/common/EmptyState';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { formatRupees } from '@/lib/billing';
import { relativeDay } from '@/lib/format';
import { ORDER_STATUS_LABEL, type AdminOrder } from '@/lib/orders';
import type { Runner } from '../nav';
import { LoadingBlock, ReasonDialog, SegTabs, ShowMore, useAdminList } from './kit';

type View = 'paid' | 'attention' | 'failed' | 'refunded' | 'unpaid' | 'all';
const TONE = { paid: 'brand', refunded: 'neutral', failed: 'danger', created: 'neutral', expired: 'neutral' } as const;

/**
 * Online payments (migrations 032-034). Admins only. "Needs attention" lists payments that went through but could
 * not be applied (listing deleted meanwhile) and webhooks whose amount did not match. To refund: refund in the
 * Razorpay dashboard first, then "Record refund" here with the refund id; that ends what the order granted.
 */
export function OrdersPanel({ run }: { run: Runner }) {
  const [view, setView] = useState<View>('paid');
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim(), 300);
  const [refund, setRefund] = useState<AdminOrder | null>(null);
  const list = useAdminList((offset) => listOrders({ view, search: q || undefined, limit: 30, offset }), [view, q]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SegTabs<View>
          label="Order status"
          value={view}
          onChange={setView}
          items={[
            { id: 'paid', label: 'Paid' },
            { id: 'attention', label: 'Needs attention', alert: true },
            { id: 'failed', label: 'Failed' },
            { id: 'refunded', label: 'Refunded' },
            { id: 'unpaid', label: 'Not paid' },
            { id: 'all', label: 'All' },
          ]}
        />
        <label className="relative ml-auto min-w-60 flex-1 sm:max-w-80">
          <span className="sr-only">Search orders</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Email, invoice or Razorpay id" className={`${inputClasses} pl-9`} />
        </label>
      </div>

      {list.error && <FormAlert>{list.error}</FormAlert>}
      {list.isLoading ? (
        <LoadingBlock rows={3} />
      ) : list.items.length === 0 && list.error ? null : list.items.length === 0 ? (
        <EmptyState icon={CreditCard} title="No orders here" description="Online payments appear here once the Razorpay switch and keys are on." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-2.5 font-medium">Member</th>
                <th className="px-4 py-2.5 font-medium">What</th>
                <th className="px-4 py-2.5 font-medium">Amount</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 font-medium">When</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {list.items.map((o) => (
                <tr key={o.id} className="border-b border-line align-top last:border-0">
                  <td className="px-4 py-3">
                    <span className="block text-ink">{o.user_name ?? '—'}</span>
                    <span className="block text-xs text-muted">{o.user_email ?? 'Account deleted'}</span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="block text-ink">{o.product_name}</span>
                    {o.subject_title && <span className="block text-xs text-muted">{o.subject_title}</span>}
                    {o.invoice_no && <span className="block font-mono text-xs text-muted">{o.invoice_no}</span>}
                    {o.provider_payment_id && <span className="block font-mono text-xs text-faint">{o.provider_payment_id}</span>}
                    {o.failure_reason && <span className="mt-1 block text-xs text-danger">{o.failure_reason}</span>}
                    {o.refund_note && <span className="mt-1 block text-xs text-muted">Refund: {o.refund_note}</span>}
                  </td>
                  <td className="px-4 py-3 text-ink">
                    {formatRupees(o.amount_paise)}
                    <span className="block text-xs text-muted">GST {formatRupees(o.gst_paise)}</span>
                  </td>
                  <td className="px-4 py-3"><Badge tone={TONE[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge></td>
                  <td className="px-4 py-3 text-muted">{relativeDay(o.paid_at ?? o.created_at)}</td>
                  <td className="space-y-1.5 px-4 py-3 text-right">
                    {o.invoice_no && (
                      <a href={`/invoice/${o.id}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-brand hover:underline">
                        Invoice <ExternalLink className="size-3" aria-hidden />
                      </a>
                    )}
                    {o.status === 'paid' && (
                      <Button variant="secondary" size="sm" fullWidth={false} onClick={() => setRefund(o)}>Record refund</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ShowMore hasMore={list.hasMore} loading={list.loadingMore} onClick={list.showMore} />

      {refund && (
        <ReasonDialog
          open
          title={`Record a refund of ${formatRupees(refund.amount_paise)}`}
          description="Refund it in the Razorpay dashboard first. Then record it here with the reason and the Razorpay refund id. What the order paid for stops; a listing that went live keeps running unless you pause it."
          confirmLabel="Record refund"
          danger
          noteLabel="Reason and Razorpay refund id (kept in the admin log)"
          onClose={() => setRefund(null)}
          onConfirm={(note) => run(() => markOrderRefunded({ orderId: refund.id, note }), () => { setRefund(null); list.reload(); })}
        />
      )}
    </section>
  );
}
