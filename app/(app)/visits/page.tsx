import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { featureOn } from '@/lib/features';
import { listMyVisits } from '@/actions/visits.actions';
import { VisitsView } from '@/features/visits/VisitsView';
import { DealTabs } from '@/features/visits/DealTabs';

export const metadata = { title: 'Visits & agreements · Relok' };
export const dynamic = 'force-dynamic';

/** Visits (MASTER_PLAN.md step 3.1). Hidden until the 'visits' switch is on. */
export default async function VisitsPage() {
  if (!(await featureOn('visits'))) notFound();
  const [initial, agreementsOn] = await Promise.all([listMyVisits(), featureOn('agreements')]);
  return (
    <PageContainer width="narrow">
      <PageHeader title="Visits & agreements" description="First visit the place, then sign the rent agreement online. The exact address opens 3 hours before a confirmed in-person visit." />
      <DealTabs active="visits" agreementsOn={agreementsOn} />
      <VisitsView initial={initial} agreementsOn={agreementsOn} />
    </PageContainer>
  );
}
