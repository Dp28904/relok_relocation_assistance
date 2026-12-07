import Link from 'next/link';
import { Receipt } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { EmptyState } from '@/components/common/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { listMyOrders } from '@/actions/checkout.actions';
import { formatRupees } from '@/lib/billing';
import { ORDER_STATUS_LABEL } from '@/lib/orders';

export const metadata = { title: 'Payments and invoices · Relok' };
export const dynamic = 'force-dynamic';

const TONE = { paid: 'brand', refunded: 'neutral', failed: 'danger', created: 'neutral', expired: 'neutral' } as const;
const date = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });

/** Everything the member paid Relok online, with a GST invoice for each payment (migration 034). */
export default async function BillingPage() {
  const res = await listMyOrders();
  const orders = res.success ? res.data : [];

  return (
    <PageContainer width="narrow">
      <PageHeader title="Payments and invoices" description="Payments you made to Relok online, with a GST invoice for each. UPI payments sent with a reference are shown on the listing in My places." />
      {!res.success && <p className="text-sm text-danger">{res.error}</p>}
      {res.success && orders.length === 0 ? (
        <EmptyState icon={Receipt} title="No payments yet" description="When you pay for something on Relok, the receipt and GST invoice appear here." />
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {orders.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3.5 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-ink">{o.product_name}</p>
                <p className="truncate text-xs text-muted">
                  {o.subject_title ? `${o.subject_title} · ` : ''}
                  {date(o.paid_at ?? o.created_at)}
                  {o.invoice_no ? ` · ${o.invoice_no}` : ''}
                </p>
              </div>
              <span className="font-medium text-ink">{formatRupees(o.amount_paise)}</span>
              <Badge tone={TONE[o.status]}>{ORDER_STATUS_LABEL[o.status]}</Badge>
              {o.invoice_no && (
                <Link href={`/invoice/${o.id}`} target="_blank" className="text-brand hover:underline">
                  Invoice
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-xs text-muted">
        Questions about a payment? Write to us from <Link href="/help#feedback" className="text-brand hover:underline">Help</Link> with the invoice number.
      </p>
    </PageContainer>
  );
}
