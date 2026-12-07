import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { Id } from '@/lib/validators/common';
import { LEGAL } from '@/lib/legal';
import { formatRupees } from '@/lib/billing';
import { gstForBuyer } from '@/lib/orders';
import { Logo } from '@/components/layout/Logo';
import { PrintButton } from '@/app/invoice/[id]/PrintButton';

export const metadata = { title: 'Company invoice · Relok', robots: { index: false } };
export const dynamic = 'force-dynamic';

const d = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * A company's monthly invoice (migration 043), printable. HR of the company and staff only (Row Level Security).
 * B2B: the buyer's GSTIN decides CGST + SGST (Gujarat) or IGST (other states). Tax invoice once RELOK_GSTIN is set.
 */
export default async function CompanyInvoice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!Id.safeParse(id).success) notFound();
  const db = await createClient();
  const { data: inv } = await db.from('org_invoices').select('*').eq('id', id).maybeSingle();
  if (!inv) notFound();
  const [{ data: org }, { data: lines }] = await Promise.all([
    db.from('organizations').select('name, gstin, billing_address').eq('id', inv.org_id).maybeSingle(),
    db.from('org_charges').select('description, amount_paise, gst_rate_bp, charge_date').eq('invoice_id', id).order('charge_date'),
  ]);
  const gstin = process.env.RELOK_GSTIN;
  const g = gstForBuyer(inv.gst_paise, org?.gstin);

  return (
    <main className="mx-auto max-w-3xl bg-white px-6 py-10 text-sm text-ink print:px-0 print:py-0">
      <div className="flex items-start justify-between gap-6">
        <div>
          <Logo href="/business" size="h-7" />
          <p className="mt-3 font-medium">{LEGAL.company}</p>
          <p className="text-muted">{LEGAL.address}</p>
          {gstin && <p className="text-muted">GSTIN {gstin}</p>}
        </div>
        <div className="text-right">
          <h1 className="text-xl font-semibold">{gstin ? 'Tax invoice' : 'Invoice'}</h1>
          <p className="mt-1 font-mono">{inv.invoice_no}</p>
          <p className="text-muted">Issued {d(inv.issued_at)}</p>
          <p className="text-muted">Due {d(inv.due_date)}</p>
          {inv.status === 'paid' && <p className="mt-1 font-medium text-brand">Paid{inv.payment_ref ? ` (${inv.payment_ref})` : ''}</p>}
          {inv.status === 'void' && <p className="mt-1 font-medium text-danger">Cancelled</p>}
        </div>
      </div>
      <div className="mt-8">
        <p className="text-xs uppercase tracking-wide text-muted">Billed to</p>
        <p className="mt-1 font-medium">{org?.name}</p>
        {org?.billing_address && <p className="text-muted">{org.billing_address}</p>}
        {org?.gstin && <p className="text-muted">GSTIN {org.gstin}</p>}
        <p className="mt-1 text-muted">Services up to {d(inv.period_end)}</p>
      </div>
      <table className="mt-8 w-full border-collapse">
        <thead><tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted"><th className="py-2 font-medium">Date</th><th className="py-2 font-medium">Description</th><th className="py-2 text-right font-medium">Amount (incl. GST)</th></tr></thead>
        <tbody>
          {(lines ?? []).map((l, i) => (
            <tr key={i} className="border-b border-line"><td className="py-2.5 text-muted">{d(l.charge_date)}</td><td className="py-2.5">{l.description}{l.gst_rate_bp !== 1800 && <span className="text-xs text-muted"> (GST {l.gst_rate_bp / 100}%)</span>}</td><td className="py-2.5 text-right">{formatRupees(l.amount_paise)}</td></tr>
          ))}
          <tr><td /><td className="pt-3 text-muted">Taxable value</td><td className="pt-3 text-right">{formatRupees(inv.subtotal_paise)}</td></tr>
          {g.kind === 'intra' ? (
            <>
              <tr><td /><td className="text-muted">CGST</td><td className="text-right">{formatRupees(g.cgst)}</td></tr>
              <tr><td /><td className="text-muted">SGST</td><td className="text-right">{formatRupees(g.sgst)}</td></tr>
            </>
          ) : <tr><td /><td className="text-muted">IGST</td><td className="text-right">{formatRupees(g.igst)}</td></tr>}
          <tr className="border-t border-line font-semibold"><td /><td className="py-3">Total</td><td className="py-3 text-right">{formatRupees(inv.total_paise)}</td></tr>
        </tbody>
      </table>
      <p className="mt-6 text-xs text-muted">Pay by bank transfer quoting {inv.invoice_no}. Questions: {LEGAL.supportEmail}.</p>
      <div className="mt-6"><PrintButton /></div>
    </main>
  );
}
