import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { Id } from '@/lib/validators/common';
import { endDate, type AgreementTerms } from '@/lib/agreements';
import { rupees } from '@/lib/format';
import { PrintButton } from '@/app/invoice/[id]/PrintButton';

export const metadata = { title: 'Leave and licence agreement · Relok', robots: { index: false } };
export const dynamic = 'force-dynamic';

const longDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * The agreement text (migration 038), printable. Parties and admins only (Row Level Security). The licensed
 * premises' exact address comes from listing_location(), which answers the owner and staff; for the tenant the
 * address is printed once signing starts, through the agreement record.
 *
 * TEMPLATE STATUS: draft wording for review. It must be approved by a lawyer (Gujarat leave-and-licence practice,
 * stamp duty clause) before real agreements are signed. template_version on the agreement records which text applied.
 */
export default async function AgreementDocument({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!Id.safeParse(id).success) notFound();
  const db = await createClient();
  const { data: a } = await db.from('agreements').select('id, status, terms, owner_id, tenant_id, property_id, template_version, signed_at, properties(title, locality, city)').eq('id', id).maybeSingle();
  if (!a) notFound();
  const [{ data: people }, { data: parties }, loc] = await Promise.all([
    db.from('profiles').select('user_id, full_name').in('user_id', [a.owner_id ?? '', a.tenant_id ?? '']),
    db.from('agreement_parties').select('role, signed_at').eq('agreement_id', id),
    a.property_id ? db.rpc('listing_location', { p_property_id: a.property_id }) : Promise.resolve({ data: null }),
  ]);
  const t = a.terms as unknown as AgreementTerms;
  const name = (uid: string | null) => people?.find((p) => p.user_id === uid)?.full_name ?? '________________';
  const prop = (Array.isArray(a.properties) ? a.properties[0] : a.properties) as { title: string; locality: string | null; city: string } | null;
  const premises = (loc?.data as { address: string }[] | null)?.[0]?.address ?? `${prop?.title ?? 'the premises'}, ${[prop?.locality, prop?.city].filter(Boolean).join(', ')}`;
  const signedOn = (role: string) => parties?.find((p) => p.role === role)?.signed_at;
  const draft = a.status !== 'signed';

  return (
    <main className="mx-auto max-w-3xl bg-white px-6 py-10 text-[15px] leading-relaxed text-ink print:px-0 print:py-0">
      {draft && <p className="mb-6 rounded-lg bg-warn-soft p-3 text-sm print:hidden">Preview. Not signed. Wording version {a.template_version}, pending legal review.</p>}
      <h1 className="text-center text-xl font-semibold uppercase tracking-wide">Leave and licence agreement</h1>
      <p className="mt-6">
        This agreement is made on {longDate(t.start_date)} between <strong>{name(a.owner_id)}</strong>, residing at {t.owner_address || '________________'} (the
        &ldquo;Licensor&rdquo;), and <strong>{name(a.tenant_id)}</strong>, residing at {t.tenant_address || '________________'} (the &ldquo;Licensee&rdquo;).
      </p>
      <ol className="mt-6 list-decimal space-y-3 pl-6">
        <li>The Licensor permits the Licensee to use the premises at <strong>{premises}</strong> (the &ldquo;Premises&rdquo;) for residential purposes only, on leave and licence basis. No tenancy or other right is created.</li>
        <li>Period: <strong>{t.months} months</strong>, from {longDate(t.start_date)} to {longDate(endDate(t.start_date, t.months))}.{t.lock_in_months ? ` Neither party may end it in the first ${t.lock_in_months} months, except for breach.` : ''}</li>
        <li>Licence fee: <strong>{rupees(t.rent)} a month</strong>, paid in advance by the {t.rent_due_day ?? 5}th of each month.{t.maintenance ? ` Maintenance of ${rupees(t.maintenance)} a month is paid by the Licensee.` : ' Society maintenance is paid by the Licensor.'}{t.escalation_pct ? ` On renewal the fee increases by ${t.escalation_pct}%.` : ''}</li>
        <li>Security deposit: <strong>{rupees(t.deposit)}</strong>, interest free, refunded when the Licensee hands back the Premises, less any unpaid dues and damage beyond normal wear and tear.</li>
        <li>Either party may end this agreement with <strong>{t.notice_days ?? 30} days&rsquo;</strong> written notice.</li>
        <li>The Premises will be used by at most <strong>{t.occupants ?? 1}</strong> {(t.occupants ?? 1) === 1 ? 'person' : 'people'}. The Licensee will not sublet or part with possession.</li>
        <li>The Licensee pays electricity, water and gas bills for the period of use, unless agreed otherwise below, and keeps the Premises in good condition.</li>
        <li>The Licensor will register the Licensee with the Gujarat Police (tenant registration) as required.</li>
        {t.furnishing && <li>Furniture and fittings provided: {t.furnishing}</li>}
        {t.extra_clauses && <li>Other terms: {t.extra_clauses}</li>}
        <li>This agreement is signed electronically under the Information Technology Act, 2000. Stamp duty as applicable in Gujarat is paid on it.</li>
      </ol>
      <div className="mt-10 grid grid-cols-2 gap-8 text-sm">
        <div><p className="font-medium">Licensor</p><p>{name(a.owner_id)}</p><p className="text-muted">{signedOn('owner') ? `Signed electronically on ${new Date(signedOn('owner')!).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}` : 'Not signed yet'}</p></div>
        <div><p className="font-medium">Licensee</p><p>{name(a.tenant_id)}</p><p className="text-muted">{signedOn('tenant') ? `Signed electronically on ${new Date(signedOn('tenant')!).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}` : 'Not signed yet'}</p></div>
      </div>
      <p className="mt-10 text-xs text-muted">Agreement reference {a.id}. Prepared on Relok.</p>
      <div className="mt-6"><PrintButton /></div>
    </main>
  );
}
