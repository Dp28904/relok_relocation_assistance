import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { featureOn } from '@/lib/features';
import { listMyVisits } from '@/actions/visits.actions';
import { VisitsView } from '@/features/visits/VisitsView';

export const metadata = { title: 'Visits · Relok' };
export const dynamic = 'force-dynamic';

/** Visits (MASTER_PLAN.md step 3.1). Hidden until the 'visits' switch is on. */
export default async function VisitsPage() {
  if (!(await featureOn('visits'))) notFound();
  const [initial, agreementsOn] = await Promise.all([listMyVisits(), featureOn('agreements')]);
  return (
    <PageContainer width="narrow">
      <PageHeader title="Visits" description="Visits you booked, and requests to see your places. The exact address opens 3 hours before a confirmed in-person visit." />
      <VisitsView initial={initial} agreementsOn={agreementsOn} />
    </PageContainer>
  );
}
