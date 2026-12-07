import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { featureOn } from '@/lib/features';
import { getViewer } from '@/lib/viewer';
import { getPlans } from '@/actions/checkout.actions';
import { razorpayConfigured } from '@/lib/payments/razorpay';
import { PlansView } from '@/features/plans/PlansView';

export const metadata = { title: 'Plans · Relok' };
export const dynamic = 'force-dynamic';

/** Subscription plans (MASTER_PLAN.md step 5.3). Hidden until the 'subscriptions' switch is on. */
export default async function PlansPage() {
  if (!(await featureOn('subscriptions'))) notFound();
  const [viewer, initial, gateway] = await Promise.all([getViewer(), getPlans(), featureOn('billing_gateway')]);
  const audiences = viewer?.role === 'broker' ? ['partner'] : ['owner', 'pg'];
  return (
    <PageContainer>
      <PageHeader title="Plans" description={viewer?.role === 'broker' ? 'More listings for your broker business.' : 'For owners with more than one place, and PGs.'} />
      <PlansView initial={initial} audiences={audiences} canPayOnline={gateway && razorpayConfigured()} />
    </PageContainer>
  );
}
