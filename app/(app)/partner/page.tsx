import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { featureOn } from '@/lib/features';
import { getViewer } from '@/lib/viewer';
import { getPartnerHome } from '@/actions/partner.actions';
import { BecomeBroker, PartnerView } from '@/features/partner/PartnerView';

export const metadata = { title: 'Broker partner · Relok' };
export const dynamic = 'force-dynamic';

/** Brokers (MASTER_PLAN.md step 5.2). Hidden until the 'brokers' switch is on. */
export default async function PartnerPage() {
  if (!(await featureOn('brokers'))) notFound();
  const viewer = await getViewer();
  if (viewer?.role !== 'broker') {
    return (<PageContainer width="narrow"><PageHeader title="Relok for brokers" /><BecomeBroker /></PageContainer>);
  }
  const initial = await getPartnerHome();
  return (
    <PageContainer width="narrow">
      <PageHeader title="Broker partner" description="Your listings, each approved by its owner. Your brokerage is shown upfront." />
      <PartnerView initial={initial} />
    </PageContainer>
  );
}
