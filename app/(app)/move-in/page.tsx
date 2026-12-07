import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { featureOn } from '@/lib/features';
import { getMoveIn } from '@/actions/movein.actions';
import { MoveInView } from '@/features/movein/MoveInView';

export const metadata = { title: 'Move-in services · Relok' };
export const dynamic = 'force-dynamic';

/** Move-in services (MASTER_PLAN.md step 4.3). Hidden until the 'movein' switch is on. */
export default async function MoveInPage() {
  if (!(await featureOn('movein'))) notFound();
  const initial = await getMoveIn();
  return (
    <PageContainer width="narrow">
      <PageHeader title="Move-in services" description="Movers, furniture on rent, cleaning, airport pickup and more, from vendors Relok works with." />
      <MoveInView initial={initial} />
    </PageContainer>
  );
}
