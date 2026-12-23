import { notFound } from 'next/navigation';
import { PageContainer, PageHeader } from '@/components/layout/PageContainer';
import { featureOn } from '@/lib/features';
import { Id } from '@/lib/validators/common';
import { getAgreement } from '@/actions/agreements.actions';
import { razorpayConfigured } from '@/lib/payments/razorpay';
import { esignProvider } from '@/lib/esign';
import { DealRoom } from '@/features/agreements/DealRoom';

export const metadata = { title: 'Rent agreement' };
export const dynamic = 'force-dynamic';

/** The deal room for one agreement. Parties (and admins) only: anyone else gets a 404 from Row Level Security. */
export default async function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!Id.safeParse(id).success || !(await featureOn('agreements'))) notFound();
  const [initial, payGateway] = await Promise.all([getAgreement({ id }), featureOn('billing_gateway')]);
  if (!initial.success) {
    if (initial.code === 'NOT_FOUND') notFound();
    throw new Error(initial.error); // a passing problem: the error page offers to try again
  }
  const provider = esignProvider();
  return (
    <PageContainer width="narrow">
      <PageHeader title="Rent agreement" description="Leave and licence agreement, signed online. Both of you see the same page." />
      <DealRoom id={id} initial={initial} canPayOnline={payGateway && razorpayConfigured()} canSign={provider ? (provider.name === 'stub' ? 'stub' : 'real') : null} />
    </PageContainer>
  );
}
