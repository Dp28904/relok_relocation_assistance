import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { Id } from '@/lib/validators/common';
import { LEGAL } from '@/lib/legal';
import { formatRupees } from '@/lib/billing';
import { gstSplit } from '@/lib/orders';
import { Logo } from '@/components/layout/Logo';
import { PrintButton } from './PrintButton';

export const metadata = { title: 'Invoice · Relok', robots: { index: false } };
export const dynamic = 'force-dynamic';

/**
 * A printable invoice for one paid order (migration 032 numbers it). Signed-in only (proxy); Row Level Security
 * returns the order to its buyer and to admins, so anyone else gets a 404. "Save as PDF" is the browser's own.
 * With RELOK_GSTIN set it is a tax invoice; without it, a receipt.
 */
export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!Id.safeParse(id).success) notFound();
  const db = await createClient();
  const { data: o } = await db
    .from('orders')
    .select('id, user_id, product_code, subject_id, amount_paise, gst_paise, status, invoice_no, paid_at, refunded_at, provider_payment_id, products(name)')
    .eq('id', id)
    .maybeSingle();
  if (!o || !o.invoice_no || !o.paid_at) notFound();

  const [{ data: buyer }, { data: listing }] = await Promise.all([
    db.from('profiles').select('full_name').eq('user_id', o.user_id ?? '').maybeSingle(),
    o.subject_id ? db.from('properties').select('title, locality, city').eq('id', o.subject_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const { data: account } = await db.from('users').select('email').eq('id', o.user_id ?? '').maybeSingle();

  const gstin = process.env.RELOK_GSTIN;
  const product = (Array.isArray(o.products) ? o.products[0] : o.products) as { name: string } | null;
  const g = gstSplit(o.amount_paise, o.gst_paise);
  const when = new Date(o.paid_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });

  return (
    <main className="mx-auto max-w-2xl bg-white px-6 py-10 text-sm text-ink print:px-0 print:py-0">
      <div className="flex items-start justify-between gap-6">
        <div>
          <Logo href="/billing" size="h-7" />
          <p className="mt-3 font-medium">{LEGAL.company}</p>
          <p className="text-muted">{LEGAL.address}</p>
          {gstin && <p className="text-muted">GSTIN {gstin}</p>}
          <p className="text-muted">{LEGAL.supportEmail}</p>
        </div>
        <div className="text-right">
          <h1 className="text-xl font-semibold">{gstin ? 'Tax invoice' : 'Payment receipt'}</h1>
          <p className="mt-1 font-mono">{o.invoice_no}</p>
          <p className="text-muted">{when}</p>
          {o.status === 'refunded' && <p className="mt-1 font-medium text-danger">Refunded</p>}
        </div>
      </div>

      <div className="mt-8">
        <p className="text-xs uppercase tracking-wide text-muted">Billed to</p>
        <p className="mt-1 font-medium">{buyer?.full_name ?? 'Relok member'}</p>
        {account?.email && <p className="text-muted">{account.email}</p>}
      </div>

      <table className="mt-8 w-full border-collapse">
        <thead>
          <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
            <th className="py-2 font-medium">Description</th>
            <th className="py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-line">
            <td className="py-3">
              {product?.name ?? o.product_code}
              {listing && <span className="block text-xs text-muted">{listing.title}{listing.locality ? `, ${listing.locality}` : ''}, {listing.city}</span>}
              {gstin && <span className="block text-xs text-muted">SAC 998599 (other support services)</span>}
            </td>
            <td className="py-3 text-right">{formatRupees(g.taxable)}</td>
          </tr>
          <tr><td className="pt-3 text-muted">CGST 9%</td><td className="pt-3 text-right">{formatRupees(g.cgst)}</td></tr>
          <tr><td className="py-1 text-muted">SGST 9%</td><td className="py-1 text-right">{formatRupees(g.sgst)}</td></tr>
          <tr className="border-t border-line font-semibold"><td className="py-3">Total paid</td><td className="py-3 text-right">{formatRupees(g.total)}</td></tr>
        </tbody>
      </table>

      <p className="mt-6 text-xs text-muted">
        Paid online{o.provider_payment_id ? ` (Razorpay ${o.provider_payment_id})` : ''}. Prices include GST.
        {!gstin && ' This is a payment receipt; a tax invoice is issued once our GST registration is active.'}
      </p>
      <div className="mt-8"><PrintButton /></div>
    </main>
  );
}
