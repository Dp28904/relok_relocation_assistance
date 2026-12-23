import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileSignature } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { EmptyState } from '@/components/common/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { FormAlert } from '@/components/ui/Input';
import { featureOn } from '@/lib/features';
import { DealTabs } from '@/features/visits/DealTabs';
import { listMyAgreements } from '@/actions/agreements.actions';
import { AGREEMENT_STATUS_LABEL } from '@/lib/agreements';
import { rupees, shortDate } from '@/lib/format';

export const metadata = { title: 'Visits & agreements' };
export const dynamic = 'force-dynamic';

/** Rent agreements (MASTER_PLAN.md step 3.2). Hidden until the 'agreements' switch is on. */
export default async function AgreementsPage() {
  if (!(await featureOn('agreements'))) notFound();
  const res = await listMyAgreements();
  const list = res.success ? res.data : [];
  return (
    <PageContainer width="narrow">
      <PageHeader title="Visits & agreements" description="Rent agreements made on Relok: agree the terms, pay the fee, sign online with Aadhaar OTP." />
      <DealTabs active="agreements" agreementsOn />
      {!res.success ? (
        <FormAlert>{res.error}</FormAlert>
      ) : list.length === 0 ? (
        <EmptyState icon={FileSignature} title="No agreements yet" description="Start one from a visit, or from a listing you have chatted about." />
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {list.map((a) => (
            <li key={a.id}>
              <Link href={`/agreements/${a.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3.5 text-sm hover:bg-canvas">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-ink">{a.title}</span>
                  <span className="block text-xs text-muted">{a.where} · {a.role === 'owner' ? `Tenant: ${a.other}` : `Owner: ${a.other}`} · {shortDate(a.created_at)}</span>
                </span>
                <span className="text-ink">{rupees(a.rent)}/mo</span>
                <Badge tone={a.status === 'signed' ? 'brand' : a.status === 'cancelled' ? 'neutral' : 'warn'}>{AGREEMENT_STATUS_LABEL[a.status]}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageContainer>
  );
}
